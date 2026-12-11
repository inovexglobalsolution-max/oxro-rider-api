import { Router } from 'express';
import { shiftSlots, legacyShiftSlots, demandZones, deliveryZoneCatalog } from './catalog.js';
import { z } from 'zod';
import { getState, putState } from './store.js';
import { initialBlob, normalizeBlob } from './blob.js';
import { codCreate, codStatus } from './cod.js';
import {
  issueToken,
  requireAuth,
  riderIdForPhone,
  sendOtp,
  verifyOtp,
} from './auth.js';

export const api = Router();

const nowIso = () => new Date().toISOString();
const stages = ['toPickup', 'atPickup', 'toCustomer', 'verification'];
const nextStage = (stage) => stages[Math.min(stages.indexOf(stage) + 1, stages.length - 1)];
const conflict = (message) => Object.assign(new Error(message), { status: 409 });

function respond(res, blob, extra = {}) {
  return res.json({ snapshot: blob, ...extra });
}

async function currentState(req) {
  return normalizeBlob(await getState(req.riderId));
}

async function mutate(req, res, change) {
  const draft = structuredClone(await currentState(req));
  const result = change(draft, req.body ?? {});
  if (result === false) throw conflict('The request could not be applied.');
  const next = normalizeBlob(draft);
  await putState(req.riderId, next);
  return respond(res, next);
}

function ensureSetup(draft) {
  draft.rider_setup ??= {};
  return draft.rider_setup;
}

// ---------------------------------------------------------------- auth

api.get('/health', (_req, res) => res.json({ ok: true, service: 'oxro-api' }));

api.post('/auth/otp/send', (req, res) => {
  const { phone } = z.object({ phone: z.string().min(10) }).parse(req.body);
  return res.json({ sent: true, ...sendOtp(phone) });
});

api.post('/auth/otp/verify', async (req, res) => {
  const { phone, otp } = z
    .object({ phone: z.string().min(10), otp: z.string().min(1) })
    .parse(req.body);
  const riderId = verifyOtp(phone, otp);
  const draft = normalizeBlob(await getState(riderId)) ?? initialBlob();
  draft.signed_in = true;
  ensureSetup(draft).phone = phone;
  const next = normalizeBlob(draft);
  await putState(riderId, next);
  return respond(res, next, { token: issueToken(riderId), riderId });
});

api.post('/auth/guest', async (req, res) => {
  const riderId = 'rider-demo-guest';
  const draft = normalizeBlob(await getState(riderId));
  draft.signed_in = true;
  const next = normalizeBlob(draft);
  await putState(riderId, next);
  return respond(res, next, { token: issueToken(riderId), riderId });
});

api.post('/auth/email', async (req, res) => {
  const { email, register } = z
    .object({ email: z.string().email(), register: z.boolean().default(false) })
    .parse(req.body);
  const riderId = `rider-email-${email.toLowerCase()}`;
  const draft = normalizeBlob(await getState(riderId));
  draft.signed_in = true;
  ensureSetup(draft).email = email;
  if (register) ensureSetup(draft).step = 'language';
  const next = normalizeBlob(draft);
  await putState(riderId, next);
  return respond(res, next, { token: issueToken(riderId), riderId });
});

api.use(requireAuth);

// ---------------------------------------------------------------- session / rider

api.get('/rider/session', async (req, res) => respond(res, await currentState(req)));

api.post('/auth/session', async (req, res) => {
  const { signedIn } = z.object({ signedIn: z.boolean() }).parse(req.body);
  if (signedIn) {
    return res.status(400).json({ error: 'Use OTP or a configured sign-in flow to start a session.' });
  }
  return mutate(req, res, (draft) => {
    draft.signed_in = false;
    draft.active = null;
    draft.session = null;
    delete draft.queue_at;
  });
});

api.post('/auth/logout', async (req, res) => {
  const next = normalizeBlob(await currentState(req));
  next.signed_in = false;
  await putState(req.riderId, next);
  return respond(res, next);
});

api.put('/rider/setup', async (req, res) => {
  const { setup } = z.object({ setup: z.record(z.any()) }).parse(req.body);
  return mutate(req, res, (draft) => {
    draft.rider_setup = { ...ensureSetup(draft), ...setup };
    draft.signed_in = true;
  });
});

api.post('/rider/setup/skip', async (req, res) => {
  return mutate(req, res, (draft) => {
    draft.rider_setup = { ...ensureSetup(draft), step: 'done' };
    draft.signed_in = true;
  });
});

api.put('/rider/zones', async (req, res) => {
  const { zoneIds } = z.object({ zoneIds: z.array(z.string()) }).parse(req.body);
  return mutate(req, res, (draft) => {
    ensureSetup(draft).selected_zone_ids = zoneIds;
  });
});

api.patch('/rider/preferences', async (req, res) => {
  const body = z
    .object({
      nightMode: z.boolean().optional(),
      language: z.string().optional(),
      alertMode: z.string().optional(),
    })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    if (body.nightMode !== undefined) draft.night_mode = body.nightMode;
    if (body.language !== undefined) ensureSetup(draft).language = body.language;
    if (body.alertMode !== undefined) draft.alert_mode = body.alertMode;
  });
});

api.patch('/rider/profile', async (req, res) => {
  const body = z
    .object({
      name: z.string().min(1).max(80),
      selfie: z.string(),
      email: z.string().optional(),
      phone: z.string().optional(),
    })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    const setup = ensureSetup(draft);
    setup.name = body.name;
    setup.selfie = body.selfie;
    if (body.email !== undefined) setup.email = body.email;
    if (body.phone !== undefined) setup.phone = body.phone;
  });
});

api.get('/rider/id-card', async (req, res) => {
  const blob = await currentState(req);
  return res.json({ riderId: req.riderId, riderSetup: blob.rider_setup ?? {} });
});

api.put('/rider/emergency-contact', async (req, res) => {
  const { name, phone } = z.object({ name: z.string(), phone: z.string() }).parse(req.body);
  return mutate(req, res, (draft) => {
    draft.emergency_name = name;
    draft.emergency_phone = phone;
  });
});

api.post('/rider/documents/insurance', async (req, res) =>
  mutate(req, res, (draft) => {
    draft.insurance_submitted = true;
  }),
);

api.get('/rider/documents', async (req, res) => {
  const blob = await currentState(req);
  return res.json({ documents: blob.documents ?? {} });
});

api.put('/rider/documents/:key', async (req, res) => {
  const key = z.string().min(1).max(60).parse(req.params.key);
  const body = z.object({
    expiryDate: z.string().nullable().optional(),
    status: z.string().optional(),
  }).parse(req.body ?? {});
  return mutate(req, res, (draft) => {
    draft.documents ??= {};
    draft.documents[key] = { ...(draft.documents[key] ?? {}), ...body, updatedAt: nowIso() };
  });
});

// ---------------------------------------------------------------- shifts / duty

api.get('/shifts/slots', async (req, res) => {
  // Replaced by GET /api/catalog/shift-slots in a later phase. The app still
  // ships the slot catalogue locally, so this endpoint is informational.
  return res.json({ slots: [], source: 'client-catalog' });
});

api.post('/shifts/bookings', async (req, res) => {
  const { day, slotIds } = z
    .object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slotIds: z.array(z.string()) })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    for (const id of slotIds) {
      const bookingId = `${day}/${id}`;
      if (!draft.booking_ids.includes(bookingId)) draft.booking_ids.push(bookingId);
    }
  });
});

api.put('/shifts/bookings/:id', async (req, res) => {
  const { booked } = z.object({ booked: z.boolean() }).parse(req.body);
  return mutate(req, res, (draft) => {
    draft.booking_ids = booked
      ? [...new Set([...draft.booking_ids, req.params.id])]
      : draft.booking_ids.filter((id) => id !== req.params.id);
  });
});

api.post('/duty', async (req, res) => {
  const { online, bookingId } = z
    .object({ online: z.boolean(), bookingId: z.string().optional() })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    if (!online) {
      draft.session = null;
      delete draft.queue_at;
      return;
    }
    const booking = bookingId ?? draft.booking_ids[0];
    if (!booking) throw conflict('Book a shift before going online.');
    const start = nowIso();
    const [day, slot] = booking.split('/');
    draft.session = { booking, start, end: `${day}T23:59:59.000Z`, slot };
    draft.queue_at = start;
    draft.dismissed = [];
  });
});

// ---------------------------------------------------------------- offers

api.get('/offers', async (req, res) => {
  const draft = structuredClone(await currentState(req));
  if (draft.session && !draft.queue_at) draft.queue_at = nowIso();
  if (JSON.stringify(draft) !== JSON.stringify(await currentState(req))) {
    await putState(req.riderId, draft);
  }
  return respond(res, draft);
});

api.post('/offers/refresh', async (req, res) =>
  mutate(req, res, (draft) => {
    draft.queue_at = nowIso();
    draft.queue_round = (draft.queue_round ?? 0) + 1;
    draft.dismissed = [];
  }),
);

api.post('/offers/:id/respond', async (req, res) => {
  const { accept } = z.object({ accept: z.boolean() }).parse(req.body);
  return mutate(req, res, (draft) => {
    if (!draft.session) throw conflict('Go online before accepting an offer.');
    if (!accept) {
      draft.dismissed = [...new Set([...draft.dismissed, req.params.id])];
      return;
    }
    if (draft.active) throw conflict('An order is already active.');
    draft.active = {
      order_id: req.params.id,
      stage: 'toPickup',
      verified: false,
      chat: {},
    };
  });
});

// ---------------------------------------------------------------- delivery

function activeOrThrow(draft, orderId) {
  if (!draft.active || draft.active.order_id !== orderId) {
    throw conflict('This delivery is not active.');
  }
  return draft.active;
}

api.get('/deliveries/:id', async (req, res) =>
  respond(res, await currentState(req)),
);

api.post('/deliveries/:id/advance', async (req, res) => {
  const { expectedStage } = z.object({ expectedStage: z.string() }).parse(req.body);
  return mutate(req, res, (draft) => {
    const delivery = activeOrThrow(draft, req.params.id);
    if (!stages.includes(expectedStage) || delivery.stage !== expectedStage) {
      throw conflict('The delivery stage changed. Refresh and try again.');
    }
    delivery.stage = nextStage(delivery.stage);
    if (delivery.stage === 'atPickup') delivery.restaurant_arrived_at = nowIso();
    if (delivery.stage === 'verification') delivery.picked_up_at = nowIso();
  });
});

api.post('/deliveries/:id/arrival', async (req, res) =>
  mutate(req, res, (draft) => {
    const delivery = activeOrThrow(draft, req.params.id);
    delivery.arrival_verified_at = nowIso();
  }),
);

api.post('/deliveries/:id/verify', async (req, res) => {
  z.object({ pin: z.string().min(1) }).parse(req.body);
  return mutate(req, res, (draft) => {
    activeOrThrow(draft, req.params.id).verified = true;
  });
});

api.post('/deliveries/:id/payment', async (req, res) => {
  const { mode, collectedAmount } = z
    .object({ mode: z.enum(['prepaid', 'cash', 'upi']), collectedAmount: z.number().int().optional() })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    const delivery = activeOrThrow(draft, req.params.id);
    if (!delivery.verified && mode !== 'prepaid') {
      throw conflict('Verify the delivery PIN before collecting payment.');
    }
    delivery.payment = mode;
    if (mode === 'cash') {
      draft.wallet_cash_entries.push({
        reference: req.params.id,
        kind: 'collected',
        amount: collectedAmount ?? 0,
        at: nowIso(),
      });
    }
  });
});

api.post('/deliveries/:id/complete', async (req, res) =>
  mutate(req, res, (draft) => {
    const delivery = activeOrThrow(draft, req.params.id);
    draft.completions.push({
      order_id: delivery.order_id,
      at: nowIso(),
      payment: delivery.payment ?? 'cash',
    });
    draft.active = null;
  }),
);

api.get('/deliveries/:id/messages', async (req, res) =>
  respond(res, await currentState(req)),
);

api.post('/deliveries/:id/messages', async (req, res) => {
  const { recipient, text } = z
    .object({ recipient: z.enum(['restaurant', 'customer']), text: z.string().min(1) })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    const delivery = activeOrThrow(draft, req.params.id);
    delivery.chat ??= {};
    delivery.chat[recipient] = [
      ...(delivery.chat[recipient] ?? []),
      { text, from_rider: true },
    ];
  });
});

api.post('/deliveries/:id/support-requests', async (req, res) => {
  const body = z
    .object({
      stage: z.string(),
      issue: z.string(),
      note: z.string().default(''),
      waitMinutes: z.number().int().optional(),
    })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    activeOrThrow(draft, req.params.id);
    draft.delivery_support_requests.push({
      id: `SUP-${Date.now()}`,
      order_id: req.params.id,
      stage: body.stage,
      issue: body.issue,
      note: body.note,
      ...(body.waitMinutes === undefined ? {} : { wait_minutes: body.waitMinutes }),
    });
  });
});

api.post('/deliveries/:id/customer-unavailable', async (req, res) =>
  mutate(req, res, (draft) => {
    const delivery = activeOrThrow(draft, req.params.id);
    delivery.customer_wait_started_at = nowIso();
  }),
);

api.post('/deliveries/:id/customer-wait/resolve', async (req, res) =>
  mutate(req, res, (draft) => {
    activeOrThrow(draft, req.params.id).customer_wait_started_at = null;
  }),
);

api.post('/deliveries/:id/cancel-or-return', async (req, res) => {
  const { reason, note } = z
    .object({ reason: z.string(), note: z.string().default('') })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    const delivery = activeOrThrow(draft, req.params.id);
    draft.cancelled_deliveries.unshift({
      order_id: delivery.order_id,
      restaurant: 'Restaurant',
      reason: note ? `${reason} - ${note}` : reason,
      at: nowIso(),
      returned: false,
    });
    draft.active = null;
  });
});

api.post('/deliveries/:id/return/confirm', async (req, res) =>
  mutate(req, res, (draft) => {
    const row = draft.cancelled_deliveries.find((item) => item.order_id === req.params.id);
    if (row) row.returned = true;
  }),
);

// ---------------------------------------------------------------- money

api.get('/wallet', async (req, res) => respond(res, await currentState(req)));
api.get('/earnings/summary', async (req, res) => respond(res, await currentState(req)));
api.get('/earnings/history', async (req, res) => respond(res, await currentState(req)));
api.get('/incentives/progress', async (req, res) => respond(res, await currentState(req)));

api.post('/incentives/claim', async (req, res) =>
  mutate(req, res, (draft) => {
    draft.bonus_claimed_at ??= nowIso();
  }),
);

api.post('/wallet/cod-deposits', async (req, res) => {
  return res.status(410).json({
    error: 'Manual COD deposit is disabled. Use verified Razorpay deposit flow.',
  });
});

api.post('/wallet/close-cycle', async (req, res) =>
  res.status(501).json({ error: 'Settlement close is server-managed and not available in this build.' }),
);
api.patch('/wallet/settlements/:id', async (req, res) =>
  res.status(501).json({ error: 'Settlement status cannot be changed from the client.' }),
);

api.post('/rider/bank-change-requests', async (req, res) => {
  const { account, reason } = z
    .object({
      account: z.object({
        bank: z.string(),
        last_four: z.string(),
        ifsc: z.string(),
        upi: z.string(),
        holder: z.string(),
      }),
      reason: z.string().default(''),
    })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    draft.bank_change_requests.unshift({
      id: `BANK-${Date.now()}`,
      account,
      reason,
      created_at: nowIso(),
      status: 'pending',
      review_note: '',
    });
  });
});

api.delete('/rider/bank-change-requests/:id', async (req, res) =>
  mutate(req, res, (draft) => {
    const row = draft.bank_change_requests.find((item) => item.id === req.params.id);
    if (row) row.status = 'withdrawn';
  }),
);

// ---------------------------------------------------------------- notifications / support

api.get('/notifications', async (req, res) => respond(res, await currentState(req)));

api.post('/notifications/read', async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string()) }).parse(req.body);
  return mutate(req, res, (draft) => {
    draft.read_notification_ids = [...new Set([...draft.read_notification_ids, ...ids])];
  });
});

api.get('/support/tickets', async (req, res) => respond(res, await currentState(req)));

api.post('/support/tickets', async (req, res) => {
  const body = z
    .object({
      category: z.string(),
      subject: z.string(),
      message: z.string(),
      orderId: z.string().default(''),
      requestedPhone: z.string().default(''),
    })
    .parse(req.body);
  return mutate(req, res, (draft) => {
    draft.support_tickets ??= [];
    draft.support_tickets.unshift({
      id: `TKT-${Date.now()}`,
      category: body.category,
      subject: body.subject,
      message: body.message,
      orderId: body.orderId,
      requestedPhone: body.requestedPhone,
      createdAt: nowIso(),
      status: 'open',
    });
  });
});

api.delete('/support/tickets/:id', async (req, res) =>
  mutate(req, res, (draft) => {
    draft.support_tickets = (draft.support_tickets ?? []).filter(
      (ticket) => ticket.id !== req.params.id,
    );
  }),
);

api.post('/safety/incidents', async (req, res) => {
  z.object({ landmark: z.string(), note: z.string().default('') }).parse(req.body);
  return mutate(req, res, (draft) => {
    draft.safety_incidents ??= [];
    draft.safety_incidents.unshift({ at: nowIso(), ...req.body });
  });
});

// ---------------------------------------------------------------- COD / payments (Node/Express)

api.post('/payments/cod/status', async (req, res) => {
  const result = await codStatus(req.riderId);
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json(result.body);
});

api.post('/payments/cod/create', async (req, res) => {
  const { amount_paise } = z.object({ amount_paise: z.number().int().positive() }).parse(req.body);
  const result = await codCreate(req.riderId, amount_paise);
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json(result.body);
});

// Legacy compatibility
api.post('/payments/cod/orders', async (req, res) => {
  const { amount_paise } = z.object({ amount_paise: z.number().int().positive() }).parse(req.body);
  const result = await codCreate(req.riderId, amount_paise);
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json(result.body);
});

api.get('/catalog/shift-slots', (_req, res) =>
  res.json({ slots: shiftSlots, legacySlots: legacyShiftSlots, source: 'server' }),
);

api.get('/catalog/delivery-zones', (_req, res) =>
  res.json({ catalog: deliveryZoneCatalog, source: 'server' }),
);

api.get('/catalog/demand-zones', (_req, res) =>
  res.json({ zones: demandZones, source: 'server' }),
);

api.get('/geo/districts', (_req, res) =>
  res.json({ districts: Object.keys(deliveryZoneCatalog), source: 'server' }),
);

