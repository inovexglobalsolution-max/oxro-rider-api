// The API contract is the same JSON shape DemoPartnerRepository stores in
// SharedPreferences. Flutter's HttpPartnerRepository decodes it into the
// existing PartnerSnapshot models, so no widget changes are needed.

export function weekStartUtc(input = new Date()) {
  const date = new Date(input);
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - mondayOffset);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString();
}

export function initialBlob(now = new Date()) {
  return {
    signed_in: false,
    seed_at: now.toISOString(),
    duty_onboarding_v2: true,
    alert_mode: 'soundAndVibration',
    booking_ids: [],
    dismissed: [],
    wallet_cash_entries: [],
    wallet_adjustments: [],
    wallet_settlements: [],
    wallet_closed_through: weekStartUtc(now),
    incentive_cancellations: [],
    incentive_rejections: [],
    incentive_sessions: [],
    read_notification_ids: [],
    bank_change_requests: [],
    delivery_support_requests: [],
    cancelled_deliveries: [],
    support_tickets: [],
    safety_incidents: [],
    documents: {},
    completions: [],
    withdrawals: [],
    daily_bonus_credits: [],
  };
}

const array = (value) => (Array.isArray(value) ? value : []);
const flag = (value) => value === true;

export function normalizeBlob(value) {
  const base = initialBlob();
  const blob = value && typeof value === 'object' ? value : {};
  const setup = blob.rider_setup && typeof blob.rider_setup === 'object'
    ? blob.rider_setup
    : {};

  return {
    ...base,
    ...blob,
    signed_in: flag(blob.signed_in),
    night_mode: flag(blob.night_mode),
    notifications_read: flag(blob.notifications_read),
    insurance_submitted: flag(blob.insurance_submitted),
    booking_ids: array(blob.booking_ids),
    dismissed: array(blob.dismissed),
    wallet_cash_entries: array(blob.wallet_cash_entries),
    wallet_adjustments: array(blob.wallet_adjustments),
    wallet_settlements: array(blob.wallet_settlements),
    incentive_cancellations: array(blob.incentive_cancellations),
    incentive_rejections: array(blob.incentive_rejections),
    incentive_sessions: array(blob.incentive_sessions),
    read_notification_ids: array(blob.read_notification_ids),
    bank_change_requests: array(blob.bank_change_requests),
    delivery_support_requests: array(blob.delivery_support_requests),
    cancelled_deliveries: array(blob.cancelled_deliveries),
    support_tickets: array(blob.support_tickets),
    safety_incidents: array(blob.safety_incidents),
    documents: blob.documents && typeof blob.documents === 'object' ? blob.documents : {},
    completions: array(blob.completions),
    withdrawals: array(blob.withdrawals),
    daily_bonus_credits: array(blob.daily_bonus_credits),
    rider_setup: { ...setup },
  };
}
