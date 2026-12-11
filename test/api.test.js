import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';

let server;
let base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function call(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test('health is public', async () => {
  const result = await call('/health');
  assert.equal(result.status, 200);
  assert.equal(result.data.ok, true);
});

test('session requires a token', async () => {
  const result = await call('/rider/session');
  assert.equal(result.status, 401);
});

test('otp login, duty, offer accept and delivery advance', async () => {
  const phone = '9876543210';
  const sent = await call('/auth/otp/send', {
    method: 'POST',
    body: { phone },
  });
  assert.equal(sent.status, 200);
  assert.match(sent.data.devOtp, /^\d{4}$/);

  const verified = await call('/auth/otp/verify', {
    method: 'POST',
    body: { phone, otp: sent.data.devOtp },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.data.snapshot.signed_in, true);
  const token = verified.data.token;
  assert.ok(token);

  const day = new Date().toISOString().slice(0, 10);
  const booked = await call('/shifts/bookings', {
    method: 'POST',
    token,
    body: { day, slotIds: ['lunch-v2'] },
  });
  assert.equal(booked.data.snapshot.booking_ids.length, 1);

  const online = await call('/duty', {
    method: 'POST',
    token,
    body: { online: true, bookingId: `${day}/lunch-v2` },
  });
  assert.ok(online.data.snapshot.session);

  const accepted = await call('/offers/ZMT-4821/respond', {
    method: 'POST',
    token,
    body: { accept: true },
  });
  assert.equal(accepted.data.snapshot.active.order_id, 'ZMT-4821');
  assert.equal(accepted.data.snapshot.active.stage, 'toPickup');

  const advanced = await call('/deliveries/ZMT-4821/advance', {
    method: 'POST',
    token,
    body: { expectedStage: 'toPickup' },
  });
  assert.equal(advanced.data.snapshot.active.stage, 'atPickup');

  const completed = await call('/deliveries/ZMT-4821/complete', {
    method: 'POST',
    token,
  });
  assert.equal(completed.data.snapshot.active, null);
  assert.equal(completed.data.snapshot.completions.length, 1);
});
