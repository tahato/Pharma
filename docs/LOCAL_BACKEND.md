# Local backend plan (PostgreSQL on a Windows PC)

Status (2026-11-24): **database (phase 2), Node API (phase 3) and app (phase 4) built and tested**; Windows services, network/phones, backups and device test still to do. Written 2026-11-22. Replaces Supabase cloud with a server in the pharmacy.

## Decisions (made by the owner)
| Topic | Decision |
|---|---|
| Server language | **Node.js** (Fastify), JavaScript like the app |
| Architecture | **Node API + PostgREST**: PostgREST serves the data calls, Node does sign-in, photos and team management |
| Host | A **Windows PC** that stays on during opening hours. No Docker |
| Network | **Pharmacy Wi-Fi only**, plain **HTTP**, never exposed to the internet |
| Existing data | **Start fresh** (register the owner again on the local server) |

## Architecture
```
phone app ──HTTP──> Node API (port 3000, the only open port, private network only)
                      ├─ /auth/*        register, login, refresh, logout
                      ├─ /admin/users/* create employee, reset password, (de)activate  (owner only)
                      ├─ /files/*       product photos (stored on disk)
                      └─ /rest/v1/*     forwarded to PostgREST (127.0.0.1:3001)
PostgREST ──> PostgreSQL 17 (127.0.0.1:5432)   same schema, functions, RLS, tests
```
- All three run as **Windows services** (PostgreSQL installer service; PostgREST and Node through NSSM) and start at boot, without anyone logged in.
- Business rules stay in the tested PostgreSQL functions. Node only authenticates and forwards.
- Tokens: HS256 JWT signed by Node, verified by PostgREST with the same secret. Claims: `sub` (user id), `role: authenticated`, `exp`. Short-lived access token + rotating refresh token (stored hashed).
- **Instant deactivation**: PostgREST `db-pre-request` calls a function that rejects inactive users on every request (today a deactivated user can keep working for up to an hour).
- Anonymous requests use the `anon` role, which has no grants (refused, as today).

## What changes
### Database
- New `supabase/local/00_compat.sql`, run BEFORE the migrations, so `initial_schema` applies **unchanged** (and still works on Supabase):
  - roles `anon`, `authenticated`, `authenticator` (PostgREST login role), `pharma_api` (Node login role);
  - schema `extensions` with `pg_trgm`;
  - schema `auth` with table `users` (id, email, encrypted_password, raw_user_meta_data, banned_until, created_at) and `auth.uid()` reading `request.jwt.claims ->> 'sub'`;
  - minimal `storage` schema (`buckets`, `objects`) so the photo policies in the schema file still apply (photos themselves live on disk).
- Table for refresh tokens, and the pre-request check function.
- `handle_new_user` keeps working: Node inserts the `auth.users` row (username in `raw_user_meta_data`), the trigger creates the profile, the first account becomes the owner.
- Schema changes keep going through `supabase/migrations`, applied with `npx supabase db push --db-url <local url>` (no Docker needed; to verify on the first run).
- PostgREST needs `NOTIFY pgrst, 'reload schema'` after changing the schema.

### Node API (new `server/` folder)
- Fastify + `pg`, input validation, login rate limit, argon2 password hashing.
- `POST /auth/register|login|refresh|logout`; `POST /admin/users` (create), `/admin/users/:id/password`, `/admin/users/:id/active` (all check `is_owner()` with the caller's token).
- `POST /files/product-images` (authenticated), `GET /files/product-images/:name` (public, like the bucket today), delete on photo replace. Files in `C:\PharmaData\uploads`.
- `GET /health`.
- The username rules (`lib/username.js`) are shared with the app instead of copied.

### App
- `lib/supabase.js` becomes a small adapter on `@supabase/postgrest-js` (same `.from()` / `.rpc()` API), so the `services/*` data code keeps working. Storage and team calls go to the new endpoints. The file is renamed (for example `lib/backend.js`) and the imports updated.
- `lib/auth.jsx` calls `/auth/*` and keeps the session in local storage.
- **Server address** is a setting stored on the phone (first-run screen and in Réglages), so a changed IP does not need an app rebuild. `.env` only holds a default.
- Android: allow plain HTTP (`usesCleartextTraffic`, needs a native rebuild). iPhone, if any: an App Transport Security exception for the local network.
- Photos: `productImageUrl` points to `/files/product-images/...`.

## Windows host setup
- Install PostgreSQL 17, Node LTS, PostgREST (Windows binary), NSSM.
- Postgres listens on `localhost` only; strong passwords; separate login roles (admin, `authenticator`, `pharma_api`).
- Fixed address for the PC (DHCP reservation on the router, or a static IP). Windows firewall: allow inbound TCP 3000 on the **Private** profile and local subnet only.
- Power plan: never sleep. Windows Update: set active hours so it never restarts during opening hours. A **UPS** is strongly advised.
- Scripts in `scripts/windows/`: `install-services.ps1`, `backup.ps1`, `restore.ps1`, `update.ps1`.

## Backups (decided before real data)
- Task Scheduler, nightly: `pg_dump -Fc` plus a copy of `C:\PharmaData\uploads` to an **external drive**, keep 30 days.
- Monthly copy to a second location (encrypted USB, kept outside the pharmacy).
- **One real restore test** on another machine before going live, then every few months.

## Testing
- `scripts/run-sql-tests.mjs` runs every `supabase/tests/*.sql` against the local database and expects `TESTS_PASSED` (or `npx supabase db query --db-url <url> -f ...`). All 13 files must pass.
- Node API tests (register, login, refresh, first-owner, owner-only admin, deactivation is instant, photo upload limits, staff cannot do owner actions).
- Jest for the app adapter; then the full `docs/DEVICE_TEST.md` against the local server.

## Phases
| # | Phase | Size | Done when |
|---|---|---|---|
| 1 | Set up the PC: Postgres, PostgREST, Node, NSSM services, firewall, power | S | services restart by themselves after a reboot |
| 2 | Database: compat layer + `initial_schema`, refresh-token table, pre-request check | S | **DONE**: 14 SQL files, 302 checks (`cd server && npm run db:test`) |
| 3 | Node API: auth, admin, files, proxy, tests | L | **DONE**: 40 API tests (`npm test`), PostgREST check, end-to-end check (`npm run e2e` on `pharma_test`) |
| 4 | App: adapter, auth, server-address setting, photos, team screen, Jest | M | **DONE**: lint, tsc clean; 134 Jest tests; the app code signs in, sells, uploads photos and manages the team against the real local server (`jest integration`). Not yet tried on a phone |
| 5 | Network and Android HTTP, phones on the pharmacy Wi-Fi | S | every phone reaches the server |
| 6 | Backups and a restore test | S | a restore on another machine works |
| 7 | Device test against the local server | M | `DEVICE_TEST.md` fully ticked |
| 8 | Cutover: register the owner, share the app; keep or delete the cloud project | S | pharmacy runs on the local server |

## Risks
- **Auth rewrite is the riskiest part** (hashing, refresh, rate limit, first-owner race): covered by API tests and the first-account rule staying in the database trigger.
- **The PC is a single point of failure**: nobody sells while it is off. Mitigate with UPS, backups and a written "server is down" procedure.
- **Plain HTTP**: passwords cross the Wi-Fi unencrypted (the Wi-Fi itself is WPA2/WPA3 encrypted). Acceptable only if the Wi-Fi is used by staff only: use a strong passphrase, no guest access, and change it when someone leaves. HTTPS with a local certificate can be added later without changing the architecture.
- **Photos on disk** must be included in every backup.
- **Windows Update restarts** can interrupt service: active hours and a quick check each morning.

## Before we start (needed from the owner)
1. Administrator access on the PC, and its Windows version.
2. OK to install PostgreSQL 17, Node.js LTS, PostgREST and NSSM there.
3. An external drive for backups, and a UPS if possible.
4. Access to the router (to reserve a fixed address for the PC) and the Wi-Fi name.
5. Phone types: Android only, or iPhone too.
