# Integrations research

As of 5 December 2026. Confidence tags are explained in `README.md`. Architecture decisions that follow from this are in `docs/05-architecture-and-stack.md`.

## 1. WhatsApp Business Platform

### Pricing `[H]` (I1)

- Per-message pricing since 1 July 2025. Charged on delivery, by template category and the recipient's country code.
- Templates (marketing, utility, authentication) can be sent any time. Free-form "service" messages can be sent only inside a 24-hour window opened by the customer's message.
- Service messages: the first 1,000 per business number each month are free. From 1 October 2026 messages beyond that are charged.
- Free entry point: when a user arrives from a click-to-WhatsApp ad, a window of up to 7 days opens in which messages are free.
- Nepal is a standalone rate-card market. Third-party trackers put Nepal at about USD 0.073 per marketing message and USD 0.0034 per utility or service message `[M]`. Pull the official rate card before pricing anything on it.
- NPR is not a billing currency.
- Recipients must have opted in.

Cost reading: a consultancy handling 300 active students with 40 messages each a month sends about 12,000 service messages, around USD 37 at the reported rate. Marketing blasts are what cost money: 5,000 marketing templates is about USD 365. Pass WhatsApp costs through at cost; do not bundle unlimited messaging.

### Onboarding customers `[H]` (I2)

- We register as a **Tech Provider** and use **Embedded Signup** (v4; v2 and v3 were deprecated 15 October 2026). Customers attach their own payment method to Meta, so we never carry their message bill.
- Needs Meta Business Verification, App Review with advanced access for `whatsapp_business_management` and `whatsapp_business_messaging`, and Access Verification.
- Onboarding limit: 10 new customer accounts per rolling 7 days by default, 200 after verification.
- **Coexistence** lets a customer keep using the WhatsApp Business app on the same number while we connect the Cloud API. Requires app version 2.24.17 or later. Throughput is fixed at 20 messages per second. Group chats do not sync, broadcast lists are disabled, disappearing messages are turned off, and contacts and history must be synced within 24 hours of onboarding.

Coexistence matters more than anything else here. Counsellors live in the WhatsApp Business app on their phones. Asking them to give that up kills adoption. With coexistence they keep the app and every message also lands in the shared inbox.

App Review takes time and can be rejected. Start it in the first week of the build.

### AI rules `[H]` (I1)

- Section 4.7 of the Meta terms prohibits "AI Providers" from using the platform when AI is the "primary (rather than incidental or ancillary) functionality". Meta decides at its discretion. Updated 15 January 2026.
- Service messages "can be powered by a 3rd-party AI solution or people".
- Platform data may not be used to train AI models, other than fine-tuning for the business's own exclusive use.
- Section 4.2 prohibits sending Meta data that is subject to legal safeguarding or distribution limits.

Product position:

- AI inside our inbox is ancillary: suggested replies, summaries, document-request reminders. A human sends. We do not market a "WhatsApp AI chatbot".
- No WhatsApp message content is used to train models. Stated in the DPA.
- **Students should not send passports and bank statements over WhatsApp.** The bot replies with a secure upload link to the student portal. Documents that do arrive on WhatsApp are moved into the vault and the counsellor is prompted to steer the student to the portal.

**Correction, 9 December 2026.** The bullet above describes an earlier plan, not what was built. No bot replies: a named staff member presses the button that sends the upload link, and the send is audited. Files sent in chat are not downloaded or moved into the vault: only the message's type, size and media type are stored, the conversation is flagged, and staff send the upload link or mark the file handled. The original text is kept for the record. See `docs/04-data-model.md` (WhatsApp) and `docs/07-ai-system.md` section 4.

## 2. Dodo Payments

> **Dropped, 10 December 2026.** The founder decided not to approach Dodo: "Skip the Dodo payments, remove it. I don't want to approach. Things should be manual only; we can do it from the admin panel." Consultancies are billed by hand, by NPR invoice and bank transfer, from the admin portal. The research below is kept as it was found; it no longer describes the product.

### Facts `[H]` (I3)

- Merchant of record. Handles VAT, GST and sales tax.
- Nepal is on the merchant-eligible country list; eligibility follows the country that issued the founder's ID.
- Fees: 4% + USD 0.40 base, +1.5% for non-US payments, +0.5% for subscriptions. An international subscription costs about 6% + USD 0.40. Refund USD 1, dispute USD 30.
- Payouts in USD, GBP or EUR. Twice monthly by default. USD SWIFT costs USD 25; payouts under USD 1,000 carry a USD 5 fee. Minimum USD 100 (can be set to USD 50). Dodo can hold a reserve.
- Subscriptions: trials, five proration modes, add-ons (up to 10 per product), seat-based billing, usage meters, customer portal, dunning.
- Webhooks follow the Standard Webhooks spec (`webhook-id`, `webhook-signature`, `webhook-timestamp`), 8 retries. Events include `subscription.active`, `.renewed`, `.past_due`, `.on_hold`, `.plan_changed`, `.cancelled`, `.expired`.
- `@dodopayments/nextjs` provides route handlers for checkout, customer portal and webhooks. Test mode exists.

### The risk `[H]`

Dodo's Merchant Acceptance Policy prohibits:

- "Travel, Immigration & Visa services", including "services that offer handling or facilitating Visa or citizenships".
- "Legal, accounting, medical, and professional services", including "advisory work" and "document preparation".
- "Manual digital services" such as consulting.

"SaaS & AI products" are welcomed. We are B2B software sold to consultancies; we do not sell visa services to students. That should pass, but a reviewer skimming a landing page that says "visa" could reject or freeze the account. Third-party reviews also report held funds and reserves `[L]`.

Actions:

1. **Before building billing**, email compliance@dodopayments.com with a one-page description and the landing page draft. Ask for written confirmation.
2. Describe the product as "workflow and compliance software for education consultancies". Never take money from students through Dodo.
3. Keep a fallback merchant of record identified (Paddle or Lemon Squeezy, subject to their own country rules).
4. Bill Nepali customers locally in NPR (see `nepal-regulation.md` section 6). Dodo is for everyone else.

## 3. File storage

The user suggested Cloudinary. Finding: use it for marketing images only, not for student documents.

| Requirement for student documents | Cloudinary | S3 (private bucket) |
|---|---|---|
| Time-limited access | Signed URLs do not expire by default; expiry needs the premium token feature or `private_download_url` `[H]` (I4) | Presigned URLs with short expiry are standard |
| Encryption with our own keys | Not under our control | SSE-KMS with a customer-managed key |
| Access logging for audit | Limited | CloudTrail data events and server access logs |
| Region choice | Plan-dependent | Any region; one bucket per region later |
| Immutable copies for legal hold | No | Object Lock and versioning |
| Fewer parties holding passports | Adds a media CDN as subprocessor | One infrastructure vendor |

Cloudinary is built to transform and publicly deliver media. Passports and bank statements need the opposite. The user will handle SOC 2 infrastructure and already mentioned S3, so this fits.

## 4. AI

- Claude models through the Anthropic API for document extraction, classification, consistency reasoning and drafting assistance. PDF and image input covers scanned documents.
- Commercial API terms: inputs are not used for training by default `[L]`; confirm in the current terms and record it in the subprocessor list. Ask about zero data retention when volume justifies it.
- Devanagari and handwritten ward-office letters are a known accuracy risk. Build an evaluation set from real, consented documents before promising anything (see `docs/07-ai-system.md`).

## 5. University application portals

The pitch says "agents pre-fill applications on university portals". Research could not retrieve portal terms. What is known `[L]`:

- Australian providers take agent applications through their own portals, through shared platforms such as StudyLink Connect, or through aggregators.
- Agent agreements and portal terms commonly restrict credential sharing and automated access.
- Providers now report on agents and can drop them easily. An agent caught running a bot against a provider portal risks the agreement.

Position:

1. **No server-side bots holding portal passwords.** It is a security liability and likely breaches terms.
2. **Phase 1:** an "application pack": one screen with every field value and document the portal will ask for, in the portal's order, with copy buttons and a zip of correctly named files. This removes most of the retyping with no terms risk.
3. **Phase 3:** a browser extension that fills the visible form in the counsellor's own logged-in session, field by field, with the counsellor reviewing and pressing submit. Build it per provider and only after reading that provider's terms or getting written permission.
4. **Long term:** direct integrations with aggregators and providers that offer APIs.

## 6. Other services

| Need | Choice | Note |
|---|---|---|
| Hosting | Vercel | User's choice. Check the plan's function duration and body size limits; large uploads go straight to S3 by presigned POST |
| Database | Postgres with row-level security | Region near Nepal (Singapore) |
| Background jobs | A durable workflow service (Inngest or equivalent) | Document processing takes longer than a serverless request |
| Email | Transactional provider with a signed DPA | Invites, receipts, reminders |
| SMS | Local Nepali aggregator, later | OTP fallback where WhatsApp fails |
| Rate limiting | Managed Redis | Per tenant and per IP |
| Errors and logs | Error tracker with PII scrubbing on by default | No document contents in logs |
| Facebook and Instagram lead ads | Meta Lead Ads webhook | Most Nepali consultancy leads start on Facebook and TikTok |
| E-signature | Built-in click-to-sign with audit trail | Confirm legal weight in Nepal first |
