import crypto from 'node:crypto';
import { env } from './config/env.js';
import { getPool } from './store.js';

const memory = { accounts: new Map(), deposits: [] };

const jsonFetch = async (url, init = {}) => {
  const response = await fetch(url, init);
  if (!response.ok) throw Object.assign(new Error('Payment provider request failed'), { status: 503 });
  return response.status === 204 ? null : await response.json();
};

const gateway = (path, body) => jsonFetch(`https://api.razorpay.com/v1${path}`, {
  method: body ? 'POST' : 'GET',
  headers: {
    Authorization: `Basic ${Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64')}`,
    'Content-Type': 'application/json',
  },
  body: body ? JSON.stringify(body) : undefined,
});

const paymentEnabled = () =>
  env.paymentEnabled &&
  ((env.paymentMode === 'live' && env.razorpayKeyId.startsWith('rzp_live_')) ||
   (env.paymentMode === 'test' && env.razorpayKeyId.startsWith('rzp_test_'))) &&
  !!env.razorpayKeySecret;

const pool = () => getPool();

export async function ensureCodStore() {
  const db = pool();
  if (!db) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS oxro_cod_accounts (
      rider_id text PRIMARY KEY,
      outstanding_paise bigint NOT NULL CHECK (outstanding_paise >= 0),
      enabled boolean NOT NULL DEFAULT false
    );
    CREATE TABLE IF NOT EXISTS oxro_cod_deposits (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      rider_id text NOT NULL REFERENCES oxro_cod_accounts(rider_id),
      amount_paise bigint NOT NULL CHECK (amount_paise > 0),
      gateway_order_id text UNIQUE,
      gateway_payment_id text UNIQUE,
      state text NOT NULL DEFAULT 'creating' CHECK (state IN ('creating','pending','credited','review')),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS oxro_cod_one_open
      ON oxro_cod_deposits(rider_id) WHERE state IN ('creating','pending','review');
  `);
}

async function getAccount(riderId) {
  const db = pool();
  if (db) {
    const r = await db.query('SELECT outstanding_paise, enabled FROM oxro_cod_accounts WHERE rider_id=$1', [riderId]);
    return r.rows[0] ?? null;
  }
  return memory.accounts.get(riderId) ?? null;
}

async function getPending(riderId) {
  const db = pool();
  if (db) {
    const r = await db.query(
      `SELECT id, amount_paise, gateway_order_id, state FROM oxro_cod_deposits
       WHERE rider_id=$1 AND state IN ('creating','pending','review') ORDER BY created_at DESC LIMIT 1`,
      [riderId],
    );
    return r.rows[0] ?? null;
  }
  return [...memory.deposits].reverse().find((d) => d.rider_id === riderId && ['creating', 'pending', 'review'].includes(d.state)) ?? null;
}

async function getLastCredit(riderId) {
  const db = pool();
  if (db) {
    const r = await db.query(
      `SELECT gateway_payment_id, amount_paise FROM oxro_cod_deposits
       WHERE rider_id=$1 AND state='credited' ORDER BY created_at DESC LIMIT 1`,
      [riderId],
    );
    return r.rows[0] ?? null;
  }
  return [...memory.deposits].reverse().find((d) => d.rider_id === riderId && d.state === 'credited') ?? null;
}

async function creditDeposit(riderId, deposit, paymentId) {
  const db = pool();
  if (db) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const a = (await client.query('SELECT outstanding_paise, enabled FROM oxro_cod_accounts WHERE rider_id=$1 FOR UPDATE', [riderId])).rows[0];
      const d = (await client.query('SELECT * FROM oxro_cod_deposits WHERE id=$1 AND rider_id=$2 FOR UPDATE', [deposit.id, riderId])).rows[0];
      if (!a || !d) throw new Error('Missing account');
      if (d.gateway_order_id !== deposit.gateway_order_id || Number(d.amount_paise) !== Number(deposit.amount_paise)) throw new Error('Mismatch');
      if (d.state === 'credited' && d.gateway_payment_id === paymentId) { await client.query('COMMIT'); return 'credited'; }
      if (d.state !== 'pending') { await client.query('COMMIT'); return d.state; }
      if (!a.enabled || Number(a.outstanding_paise) < Number(d.amount_paise)) {
        await client.query(`UPDATE oxro_cod_deposits SET state='review', gateway_payment_id=$2 WHERE id=$1`, [d.id, paymentId]);
        await client.query('COMMIT'); return 'review';
      }
      await client.query(`UPDATE oxro_cod_deposits SET state='credited', gateway_payment_id=$2 WHERE id=$1`, [d.id, paymentId]);
      await client.query(`UPDATE oxro_cod_accounts SET outstanding_paise=outstanding_paise-$2 WHERE rider_id=$1`, [riderId, d.amount_paise]);
      await client.query('COMMIT'); return 'credited';
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  const a = memory.accounts.get(riderId);
  const d = memory.deposits.find((x) => x.id === deposit.id && x.rider_id === riderId);
  if (!a || !d) throw new Error('Missing account');
  if (d.gateway_order_id !== deposit.gateway_order_id || d.amount_paise !== deposit.amount_paise) throw new Error('Mismatch');
  if (d.state === 'credited' && d.gateway_payment_id === paymentId) return 'credited';
  if (d.state !== 'pending') return d.state;
  if (!a.enabled || a.outstanding_paise < d.amount_paise) { d.state = 'review'; d.gateway_payment_id = paymentId; return 'review'; }
  d.state = 'credited'; d.gateway_payment_id = paymentId; a.outstanding_paise -= d.amount_paise; return 'credited';
}

async function reserveDeposit(riderId, amountPaise) {
  const db = pool();
  if (db) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const a = (await client.query('SELECT outstanding_paise, enabled FROM oxro_cod_accounts WHERE rider_id=$1 FOR UPDATE', [riderId])).rows[0];
      if (!a || !a.enabled || amountPaise < 100 || amountPaise > Number(a.outstanding_paise)) throw Object.assign(new Error('Invalid deposit'), { status: 400 });
      const id = (await client.query(`INSERT INTO oxro_cod_deposits(rider_id, amount_paise) VALUES($1,$2) RETURNING id`, [riderId, amountPaise])).rows[0].id;
      await client.query('COMMIT'); return id;
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  const a = memory.accounts.get(riderId);
  if (!a || !a.enabled || amountPaise < 100 || amountPaise > a.outstanding_paise) throw Object.assign(new Error('Invalid deposit'), { status: 400 });
  if (memory.deposits.some((d) => d.rider_id === riderId && ['creating', 'pending', 'review'].includes(d.state))) {
    throw Object.assign(new Error('Existing deposit must be reconciled first'), { status: 409 });
  }
  const id = crypto.randomUUID();
  memory.deposits.push({ id, rider_id: riderId, amount_paise: amountPaise, gateway_order_id: null, gateway_payment_id: null, state: 'creating', created_at: new Date().toISOString() });
  return id;
}

async function attachOrder(id, riderId, orderId) {
  const db = pool();
  if (db) {
    await db.query(`UPDATE oxro_cod_deposits SET gateway_order_id=$2, state='pending' WHERE id=$1 AND rider_id=$3 AND state='creating'`, [id, orderId, riderId]);
    return;
  }
  const d = memory.deposits.find((x) => x.id === id && x.rider_id === riderId && x.state === 'creating');
  if (d) { d.gateway_order_id = orderId; d.state = 'pending'; }
}

async function reconcile(riderId, deposit) {
  if (!deposit || deposit.state !== 'pending' || !/^order_[A-Za-z0-9]+$/.test(deposit.gateway_order_id || '')) return;
  const order = await gateway(`/orders/${deposit.gateway_order_id}`);
  if (order.status !== 'paid' || order.currency !== 'INR' || order.amount !== Number(deposit.amount_paise) || order.amount_paid !== Number(deposit.amount_paise)) return;
  const payments = await gateway(`/orders/${deposit.gateway_order_id}/payments`);
  const p = (payments.items || []).find((x) => x.status === 'captured' && x.captured === true && x.order_id === deposit.gateway_order_id && x.amount === Number(deposit.amount_paise) && x.currency === 'INR' && (x.amount_refunded ?? 0) === 0);
  if (!p || !/^pay_[A-Za-z0-9]+$/.test(p.id)) return;
  await creditDeposit(riderId, deposit, p.id);
}

export async function codStatus(riderId) {
  if (!paymentEnabled()) return { error: 'Payment setup disabled', status: 503 };
  const account = await getAccount(riderId);
  if (!account?.enabled) return { error: 'Rider payment account not enabled', status: 403 };
  let pendingDeposit = await getPending(riderId);
  if (pendingDeposit) {
    try { await reconcile(riderId, pendingDeposit); } catch { /* keep pending; status can be refreshed */ }
    pendingDeposit = await getPending(riderId);
  }
  const latest = await getLastCredit(riderId);
  const freshAccount = await getAccount(riderId);
  return {
    body: {
      balance_paise: Number(freshAccount?.outstanding_paise ?? 0),
      pending: pendingDeposit ?? null,
      last_credit: latest ?? null,
      mode: env.paymentMode,
    },
  };
}

export async function codCreate(riderId, amountPaise) {
  if (!paymentEnabled()) return { error: 'Payment setup disabled', status: 503 };
  const account = await getAccount(riderId);
  if (!account?.enabled) return { error: 'Rider payment account not enabled', status: 403 };
  const pendingDeposit = await getPending(riderId);
  if (pendingDeposit) return { error: 'Existing deposit must be reconciled first', status: 409 };
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > Number(account.outstanding_paise)) {
    return { error: 'Invalid amount', status: 400 };
  }
  const id = await reserveDeposit(riderId, amountPaise);
  const receipt = `cod_${String(id).replaceAll('-', '')}`;
  const order = await gateway('/orders', { amount: amountPaise, currency: 'INR', receipt, partial_payment: false });
  if (!/^order_[A-Za-z0-9]+$/.test(order.id || '') || order.amount !== amountPaise || order.currency !== 'INR') {
    throw new Error('Order mismatch');
  }
  await attachOrder(id, riderId, order.id);
  return { body: { key: env.razorpayKeyId, order_id: order.id, amount_paise: amountPaise, currency: 'INR', mode: env.paymentMode } };
}
