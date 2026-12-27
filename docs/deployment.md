# Deployment

How the product runs outside a laptop. Written 12 December 2026, before the first deploy. The founder owns the accounts, the secrets and the production deploy.

## The test copy

`render.yaml` is a free test copy, for made-up data only: three free Render services, each running one app and its own API in one container (`config/render-test/`). It has no virus scanner, so uploads stay in quarantine. The rest of this page is about production, whose blueprint is kept in `config/render.production.yaml` until it is needed. To use it, create a Blueprint in Render with that file as the Blueprint Path.

## Where each part runs

| Part | Where | Why |
|---|---|---|
| Website (`apps/website`) | Vercel | Already live. Static pages and one form |
| Staff app, admin portal, student portal | Render, Singapore, public web services (`app.`, `admin.`, `my.`) | Each is nginx serving its built files and forwarding its own `/api` paths to the API |
| API (`apps/api`) | Render, Singapore, private service | A long-running process with in-process job workers. It has no public address: the three apps reach it over Render's private network |
| Virus scanner (clamd) | Render, Singapore, private service with a disk for signatures | Needs about 4 GB of memory and must not be reachable from the internet |
| Database | MongoDB Atlas, AWS Singapore, dedicated cluster | Continuous backup and point-in-time restore need a dedicated cluster |
| Documents | Cloudinary | Browsers upload to it directly with a signed ticket |

`config/render.production.yaml` describes the five Render services. The API's settings are listed there by name; every secret is `sync: false` and typed into the Render dashboard.

Why not Vercel for the apps: Vercel would need a public address for the API, so anyone could call it directly and send a made-up `X-Forwarded-For` to get around the sign-in rate limit. Vercel also replaces that header on traffic it forwards.

## Settings the containers read

- **API**: see `config/render.production.yaml` and `apps/api/src/config/env.ts`. Production refuses to start without `TRUST_PROXY_HOPS`, `JOB_WORKERS`, the three `CLOUDINARY_*` values and `CLAMAV_HOST`/`CLAMAV_PORT`, and refuses the development `COOKIE_SECRET` and `AUTH_ENCRYPTION_KEY`.
- **Apps**: `API_UPSTREAM`, the API's `host:port`. nginx looks the name up again every 10 seconds, so a redeployed API with a new address is found. Without it the container does not start.
- **Not set at first**: `PORTAL_CODE_DELIVERY` (portal sign-in answers "unavailable" until email exists), `WHATSAPP_MODE`, `ANTHROPIC_API_KEY`, `PLATFORM_SELLER_*` and `PLATFORM_INVOICING_APPROVED` (invoicing refused until the accountant signs off the format).

`AUTH_ENCRYPTION_KEY` seals two-factor secrets and sensitive fields. Losing it loses that data. Keep it in the password manager and one offline copy, never only in Render.

## First run

1. Create the database indexes from a laptop whose IP Atlas allows for the moment. Paste the connection string when asked; it is not shown or kept in shell history.

   ```sh
   cd apps/api
   read -rs DATABASE_URL && export DATABASE_URL
   node_modules/.bin/prisma db push --skip-generate
   unset DATABASE_URL
   ```

   Never add `--accept-data-loss` or `--force-reset`.

2. Deploy the API, then the three apps.
3. In the Render shell of `aos-api`, create the platform owner. It asks for the email, name and password:

   ```sh
   node dist/scripts/admin-create-owner.js
   ```

4. Load the plans. The prices are the founder's: write them in a file with the shape of `apps/api/scripts/plans.draft.json` (paste it into `/tmp/plans.json` in the shell), then run the command below. It asks for the platform owner's email and records each plan in the admin audit log.

   ```sh
   node dist/scripts/load-plans.js /tmp/plans.json
   ```

5. Sign in at the admin portal, set up two-factor, create the first consultancy.
6. Remove the laptop's IP from Atlas.

## Checks after a deploy

- `https://app.<domain>/api/health` answers 200; `https://app.<domain>/api/admin/auth/session` answers 404.
- The session cookie is `__Host-`, Secure and HttpOnly.
- **`TRUST_PROXY_HOPS`** (starts at 2: Render's proxy and the app's nginx). Fail sign-in 11 times in a minute from one network, then sign in from a phone on mobile data: if the phone is refused too, the value is too low. While the first network is refused, send a sign-in with a made-up `X-Forwarded-For`: if that is not refused, the value is too high.
- A synthetic PDF upload turns clean within a minute; the EICAR test file is rejected and stays in quarantine.
- Atlas shows continuous backup on.

## Releases

Deploys are by hand (`autoDeployTrigger: off`). CI passes on `main`; schema changes only add, and are pushed before the code; the API is deployed and healthy before the apps. To undo a release, roll the service back to its previous deploy in Render. Because schema changes only add, the old code runs on the new schema.

## Not settled yet

- **Staging.** `config/render.production.yaml` has one environment. Until the first customer, the production stack is tested before anyone is invited. A separate staging environment is added before the first release that has customers on it.
- Whether the Render shell has the service's settings in it: check with `env | cut -d= -f1` before running the scripts.
- Render's outbound addresses for the Atlas access list: read them from the service's Connect menu.
