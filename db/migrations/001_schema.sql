-- OXRO delivery partner backend schema.
-- rider_state is the compatibility bridge used by the first HTTP adapter:
-- it stores the same JSON blob the Flutter demo repository used, so the
-- existing PartnerSnapshot models keep working while domains are ported.
-- The normalized tables below are the target model for later phases.

create extension if not exists pgcrypto;

create table if not exists rider_state (
  rider_id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists riders (
  id uuid primary key default gen_random_uuid(),
  phone text unique,
  email text unique,
  full_name text,
  language text not null default 'en',
  district text,
  vehicle text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists rider_zones (
  rider_id uuid references riders(id) on delete cascade,
  zone_id text not null,
  primary key (rider_id, zone_id)
);

create table if not exists rider_documents (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid references riders(id) on delete cascade,
  doc_type text not null,
  storage_path text not null,
  status text not null default 'pending',
  expires_on date,
  created_at timestamptz not null default now()
);

create table if not exists shift_slots (
  id text primary key,
  label text not null,
  starts_at_local time not null,
  minutes int not null,
  capacity int not null,
  surge_paise int not null default 0
);

create table if not exists shift_bookings (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid references riders(id) on delete cascade,
  slot_id text references shift_slots(id),
  day date not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (rider_id, slot_id, day)
);

create table if not exists duty_sessions (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid references riders(id) on delete cascade,
  booking_id uuid references shift_bookings(id),
  started_at timestamptz not null,
  ended_at timestamptz,
  unique (rider_id, started_at)
);

create table if not exists orders (
  id text primary key,
  restaurant text not null,
  rider_id uuid references riders(id),
  status text not null,
  total_paise int not null,
  rider_pay_paise int not null,
  prepaid boolean not null default false,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists offers (
  id uuid primary key default gen_random_uuid(),
  order_id text references orders(id) on delete cascade,
  rider_id uuid references riders(id) on delete cascade,
  opens_at timestamptz not null,
  expires_at timestamptz not null,
  response text,
  responded_at timestamptz
);

create table if not exists deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id text references orders(id),
  rider_id uuid references riders(id),
  stage text not null default 'toPickup',
  verified boolean not null default false,
  payment_mode text,
  collected_paise int,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists delivery_events (
  id bigserial primary key,
  delivery_id uuid references deliveries(id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists delivery_messages (
  id bigserial primary key,
  delivery_id uuid references deliveries(id) on delete cascade,
  recipient text not null,
  from_rider boolean not null,
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists support_requests (
  id text primary key,
  rider_id uuid references riders(id) on delete cascade,
  order_id text,
  stage text,
  issue text not null,
  note text not null default '',
  wait_minutes int,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists wallet_entries (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid references riders(id) on delete cascade,
  kind text not null,
  amount_paise int not null,
  reference text not null,
  created_at timestamptz not null default now(),
  unique (rider_id, reference)
);

create table if not exists weekly_settlements (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid references riders(id) on delete cascade,
  cutoff timestamptz not null,
  earnings_paise int not null default 0,
  cash_owed_paise int not null default 0,
  adjustments_owed_paise int not null default 0,
  destination text not null,
  status text not null default 'pending',
  paid_at timestamptz,
  unique (rider_id, cutoff)
);

create table if not exists bank_change_requests (
  id text primary key,
  rider_id uuid references riders(id) on delete cascade,
  account jsonb not null,
  reason text not null default '',
  status text not null default 'pending',
  reviewed_at timestamptz,
  review_note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id text primary key,
  rider_id uuid references riders(id) on delete cascade,
  category text not null,
  title text not null,
  body text not null,
  destination jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists notification_reads (
  notification_id text references notifications(id) on delete cascade,
  rider_id uuid references riders(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, rider_id)
);

create table if not exists device_tokens (
  rider_id uuid references riders(id) on delete cascade,
  token text not null,
  platform text not null,
  updated_at timestamptz not null default now(),
  primary key (rider_id, token)
);

create table if not exists audit_logs (
  id bigserial primary key,
  rider_id text,
  action text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_deliveries_rider on deliveries(rider_id, created_at desc);
create index if not exists idx_notifications_rider on notifications(rider_id, created_at desc);
create index if not exists idx_events_delivery on delivery_events(delivery_id, created_at);
