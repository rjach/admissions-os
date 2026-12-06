# Public website

The marketing site in `apps/website`: the pages in section D of `02-product-map.md`, built from `marketing/`. Built 6 December 2026.

## Decisions

| Decision | Why | Founder can say instead |
|---|---|---|
| Next.js 16.4 (App Router), its own app | Founder, 6 December 2026. Imports nothing from `apps/web`, `apps/admin`, `packages/ui` or `packages/shared`; a lint rule refuses `@aos/*` imports | |
| Plain CSS with design tokens, no Tailwind | Tailwind with Next needs `@tailwindcss/postcss`, a package not on the allowlist. One stylesheet is enough for a marketing site | Approve `@tailwindcss/postcss` |
| Fonts: IBM Plex Sans and Geist Mono from the approved `@fontsource-variable` packages; headings use the system serif stack | No remote fonts, no new package | Approve a display font package |
| Content-Security-Policy with a nonce per request (`src/proxy.ts`), no `unsafe-inline` | `08-security-soc2.md` requires a CSP without `unsafe-inline` for scripts. Next.js puts inline scripts on every page, so a nonce is the only way. The cost: every page is rendered per request instead of served as static HTML | Static pages with `unsafe-inline` scripts, which the security doc forbids |
| No inline style attributes | The CSP refuses them. A lint rule blocks `style=` in the website, except in the Open Graph image renderer, which draws a PNG | |
| Country figures read from `packs/` at build time | Rules are data. Each figure shows its source, checked-on date and confidence; a pack past its review date shows a warning. Licence fees are left out because the pack says not to show them until the gazette text is read | |
| No JSON-LD structured data | The project hook bans `dangerouslySetInnerHTML`, which React needs for a JSON script block | Allow one reviewed component |
| No Nepali pages yet | Nepali text must be written or reviewed by a native speaker | |
| Next.js telemetry off in every script and in the image | No package that phones home (`.claude/rules/dependencies.md`) | |

## Pages

`/`, `/product` and five module pages, `/for/nepal`, `/for/sub-agent-networks`, `/pricing`, `/security`, `/compliance/nepal-2083`, `/tools` and five tools, `/guides` with two guides, `/blog` (empty state), `/customers` (no case studies yet), `/demo`, `/legal` with six drafts and the subprocessor list, `/status` (no uptime shown), `/changelog`, a 404, `robots.txt`, `sitemap.xml` and an Open Graph image per page (`/og/<key>`).

Every indexable page is registered once in `src/content/pages.ts`. Metadata, canonical URLs, the sitemap and Open Graph images all read from it.

Guides and posts are typed content in `src/content/articles.ts`. A rule or figure block renders straight from the pack with its sources, so a pack update changes the article.

## Free tools

All run in the browser and send nothing.

| Tool | Figures from |
|---|---|
| 2083 compliance self-check (20 questions) | `packs/np/agent-rules.json` |
| Australia funds calculator | `au.living.*` and rule `au.family.include`. The exchange rate is entered by the person; we do not supply one |
| Commission at stake | The owner's own numbers only. No leak percentage, because we have no data |
| Genuine Student answer self-review | `au.gs.word_limit`. Counts words and lists review questions; never writes or scores |
| Is my consultancy doing it right? | `packs/np/agent-rules.json` |

The other tools in `marketing/05-free-tools.md` are shown as "Coming soon" with what each is waiting on.

## Demo form

`POST /api/demo` (`src/app/api/demo/route.ts`, core in `src/lib/demo/`):

1. Refuses a cross-site `Origin`, and a body over 16 KB (read with a limit, whatever `Content-Length` says).
2. Rate limit: 5 requests per client address per 10 minutes, in memory, per process. The address is read `WEBSITE_TRUST_PROXY_HOPS` from the right of `X-Forwarded-For`; with 0, all visitors share one limit.
3. Validates with a strict Zod schema. A filled honeypot field looks like success and sends nothing.
4. Sends one plain-text email through Resend's HTTP API with `fetch`. No SDK, no retries, no HTML.
5. Never stores the request. Logs only an event name and, on a failed send, the status code.

Without `RESEND_API_KEY`, `DEMO_REQUEST_TO` and `DEMO_REQUEST_FROM`, the visitor is told the request could not be sent and the log says `demo_request.email_not_configured`. The form works without JavaScript: the route answers with a 303 redirect instead of JSON.

## Run it

| Command | Does |
|---|---|
| `pnpm dev:website` | Development server on port 3000 |
| `pnpm --filter @aos/website build` | Production build (standalone output in `apps/website/dist`) |
| `SITE_URL=http://localhost:3000 pnpm --filter @aos/website start` | The standalone server, with static files copied beside it |
| `docker compose --profile full up --build website` | The image on http://localhost:8082 (read-only, non-root) |

`pnpm check` and `pnpm build` cover the website: lint through `apps/website/eslint.config.js` (the root rules plus the website's own), type check, and unit tests for the form validation, rate limiter, email sender, calculators and pack reading.

## Before launch

- A contact address for security reports and for privacy requests.
- The Resend sending domain, and a data processing agreement that covers demo requests.
- Counsel's review of every legal page; they are marked as drafts until then.
- The production `SITE_URL` and `WEBSITE_TRUST_PROXY_HOPS`.
- Practitioner review of the `np` and `au` packs, so pages stop saying "draft pack".
