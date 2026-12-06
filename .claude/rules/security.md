# Security rules

Source: `docs/08-security-soc2.md`. These apply to every line of application code. They are the code-level controls for SOC 2 (Security, Confidentiality, Availability).

## Every server entry point

Routes are declared with `tenantRoute` or `publicRoute` from `apps/api/src/platform/http/route.ts`. There is no other way to add one: never call `app.get`, `app.post` or `app.route` directly. The wrapper runs, in order:

1. Authenticate (resolve the session).
2. Authorise with `can(role, action)` from `@aos/shared`. Deny by default.
3. Validate body, query and params with Zod schemas.
4. Run the handler inside the tenant context.
5. For anything that changes data: run inside a transaction and write the audit event in it.
6. Parse the result through the output schema.

A route that changes data without an `audit` description fails at start-up. Never use `publicRoute` for anything that reads or writes tenant data.

## Authorisation

- The check that counts is on the server, on every request. Hiding a button is not access control.
- Record-level checks happen in the service: an ID from the client is a claim, not proof. Load the record through the tenant client and check scope before acting.
- New action: add a row to `PERMISSIONS` in `packages/shared/src/permissions.ts` and a test case, in the same change.

## Input and output

- All external input is hostile: bodies, query strings, headers, webhook payloads, file contents, WhatsApp messages, model output.
- Input objects use `z.strictObject`, so unknown keys are rejected.
- Output schemas list exactly what the client may see. Never return a database row directly.
- No query built from strings. No raw database commands.
- Never render user or model text as HTML.
- Never fetch a URL supplied by a user.
- Redirects go only to same-origin paths.
- Errors are thrown as `AppError` with a code. The client receives the code, a safe message and the request ID. Never a stack trace, a query or an internal name.

## Secrets and configuration

- Configuration is read once, in `config/env.ts`. `process.env` is not used anywhere else (ESLint blocks it).
- Nothing secret reaches the web app. A value in `apps/web` is public by definition.
- Never log, return or store a secret in clear.
- Tokens we issue (invites, one-time codes) are random from `node:crypto`, stored hashed, single-use where possible, and expire.
- Env files are never written or read by agents. Add the name to `.env.example`.

## Sessions and authentication

- Staff two-factor is mandatory. No bypass, no "remember this device forever", no support back door.
- The session is an HttpOnly, Secure, SameSite cookie. No tokens in URLs, JavaScript or browser storage.
- Revoke sessions on deactivation, role change and credential change.
- Rate limit and lock out on login, one-time codes and invite acceptance.
- No custom cryptography or password scheme.
- Sessions are resolved only by `createSessionResolver` in `platform/auth/session.ts`: a live session, two-factor done, and an active membership in the session's organisation, checked on every request. Never add a development shortcut that trusts a header.

## Files

Student documents are stored on Cloudinary, behind the `DocumentStorage` interface in `platform/storage`. Only that folder imports the `cloudinary` package.

- The browser uploads directly with a signed ticket. Files never pass through the API's memory.
- Every document is delivery type `authenticated`. Never upload a document as a public asset.
- Downloads use `createDownloadUrl` only, with a lifetime of at most 300 seconds. Cloudinary's ordinary signed delivery URLs do not expire: never generate one for a document, never store or email a document URL.
- Never apply a transformation to a document, and never use Cloudinary's AI or moderation add-ons on one.
- Storage keys start with `org/{orgId}/` and contain only IDs.
- A file is unusable until `checkUpload` has passed it: real type from its first bytes, size, page count and a ClamAV scan. Uploads land in `quarantine` and only a clean file is released to `documents`. Never decide a file's type from its name or the browser's content type.
- The upload check fails closed. An error or an unfinished scan leaves the file in quarantine. Never release a file whose scan did not return clean.
- Download links are only for `org/{orgId}/documents/{id}` keys. `remove` only deletes `org/{orgId}/quarantine/{id}` keys; released documents are deleted by the retention service only.
- clamd's limits and alerts live in `config/clamav/clamd.conf`. Keep its size limits in step with `upload-check.ts`, and never turn off `AlertExceedsMax` or `AlertEncrypted`: without them clamd calls unscannable content clean.

## Webhooks

- Verify the signature before parsing. Check the timestamp tolerance. Store the event ID and ignore repeats.
- Respond fast; do the work afterwards.

## Browser

- Content Security Policy without inline scripts; `frame-ancestors 'none'`. Set in `apps/web/nginx-security-headers.conf`. Adding a host to it needs a reason in the same change.
- No third-party scripts, fonts or analytics in the web app.

## When unsure

Run the `threat-model` skill and ask the `security-reviewer` agent. Choosing the safer option and noting the trade-off is always acceptable. Shipping a guess is not.
