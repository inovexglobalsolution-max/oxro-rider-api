# OXRO API (Node.js + Express)

Backend for the OXRO delivery partner Flutter app.

## Run

```powershell
cd backend
npm install
copy .env.example .env
npm run dev
```

Health check: `http://localhost:3000/api/health`

With no `DATABASE_URL`, rider state is kept in memory (fine for local testing).
Set `DATABASE_URL` to persist it in Postgres; the `rider_state` table is created
automatically. The full normalized schema is in `db/migrations/001_schema.sql`.

## Live Supabase persistence

From the repo root:

```powershell
SETUP_LIVE.bat
```

Paste the Supabase **session pooler** connection string when prompted
(Settings -> Database -> Connection string -> Session pooler, port 5432).
The script saves it to `backend/.env`, adds the SSL parameters needed by
Node/Postgres, then opens a connection and creates the `rider_state` table.
Nothing is stored in the repo.

Then start the backend and the app together:

```powershell
RUN_LIVE.bat
```

`RUN_LIVE.bat` opens the API in its own window and runs Flutter with
`OXRO_API_BASE_URL=http://10.0.2.2:3000/api`. For a physical device, set
`OXRO_API_BASE_URL=http://<your-LAN-IP>:3000/api` and add that IP to
`android/app/src/main/res/xml/network_security_config.xml`.

Verify persistence after testing a flow in the app:

```sql
select rider_id, updated_at, jsonb_object_keys(data) from rider_state;
```

The app writes one `PartnerSnapshot` JSON blob per rider through the API;
the 22 normalized Supabase tables in `supabase/migrations/` are not used by
this bridge. OTP codes are printed to the API console (`OTP_DEV_MODE=true`).

## Client configuration

The Flutter app switches from the offline demo to this server when
`OXRO_API_BASE_URL` is provided at build time:

```powershell
set OXRO_API_BASE_URL=http://10.0.2.2:3000/api
RUN_APP.bat
```

`10.0.2.2` is the Android emulator's host. The app's network security config
allows cleartext HTTP only to `10.0.2.2`, `localhost` and `127.0.0.1`; all
other traffic must use HTTPS. For a physical device, either serve the API over
HTTPS or add your LAN IP to
`android/app/src/main/res/xml/network_security_config.xml` for local testing.
Never put secrets in `--dart-define` values - they are compiled into the APK.

## API shape

Every mutation responds with:

```json
{ "snapshot": { ...the PartnerSnapshot JSON blob... } }
```

`lib/data/server_snapshot.dart` turns that blob into the same Dart models the
demo repository produces, so no screen widget changed. Auth endpoints also
return `token` and `riderId`.

Main route groups:

- `/api/auth/*` - OTP request/verify, session, guest/email preview, logout
- `/api/rider/*` - session, setup, profile, preferences, zones, documents, bank change, emergency contact
- `/api/shifts/*`, `/api/duty` - slot bookings and duty sessions
- `/api/offers/*` - offer queue, refresh, accept/decline
- `/api/deliveries/*` - stages, arrival, chat, PIN, payment, completion, exceptions, support
- `/api/wallet/*`, `/api/incentives/*` - ledger, COD deposits, claims
- `/api/payments/cod/*` - Razorpay COD deposit status/create (Node/Express)
- `/api/notifications/*`, `/api/support/*`, `/api/safety/*` - inbox, tickets, incidents

## COD (Razorpay)

Set these in `backend/.env` to enable real COD deposit checkout:

- `OXRO_PAYMENT_ENABLED=true`
- `OXRO_PAYMENT_MODE=test` or `live`
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`

The server verifies payments directly with Razorpay before crediting. Keep
service credentials in `.env` only.

## Status

P1/P2 vertical slice is functional: auth, session hydration and all 36
`PartnerRepository` methods are wired through Express. Outstanding work:
real SMS OTP, dispatch/order generation, server-authoritative money rules,
push notifications, object storage, and moving catalogs from the client bundle
to `/api/catalog/*`.

