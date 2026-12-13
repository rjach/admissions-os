# Product map: modules and pages

Three surfaces: the **staff app** (consultancy employees), the **student portal** (students and sponsors), and the **public site** (marketing, tools, blog). A fourth, the **sub-agent portal**, is a restricted view of the staff app.

Route names are proposals. `R1`, `R2`, `R3` mark the release each page belongs to (see `10-roadmap.md`).

## A. Staff app (`app.` subdomain)

### Home
| Page | Purpose | Release |
|---|---|---|
| `/today` | My tasks, unread chats, files waiting on me, deadlines this week | R1 |
| `/dashboard` | Owner and manager view: pipeline, file quality, compliance status, commission position | R1 basic, R2 full |

### Leads and inbox
| Page | Purpose | Release |
|---|---|---|
| `/inbox` | Shared WhatsApp inbox: assignment, internal notes, templates, suggested replies, secure upload link button | R1 |
| `/leads` | Lead list and board by stage; source, owner, last contact, next action | R1 |
| `/leads/new` | Walk-in and phone enquiry form | R1 |
| `/leads/import` | CSV and Facebook lead ad import | R2 |
| `/settings/lead-routing` | Round-robin, by branch, by destination | R2 |

### Students
| Page | Purpose | Release |
|---|---|---|
| `/students` | Search and filter by stage, intake, counsellor, branch, destination | R1 |
| `/students/[id]` | One student. Tabs: Overview, Profile, Documents, Applications, Visa, Money, Messages, Timeline | R1 |
| `/students/[id]/documents` | Checklist, uploads, AI findings, approvals | R1 |
| `/students/[id]/gs` | Genuine Student workspace: interview notes, student's answers, evidence links, coach findings | R2 |
| `/students/[id]/agreement` | Service agreement: generate, send, signed copy | R1 |

### Documents
| Page | Purpose | Release |
|---|---|---|
| `/review` | Queue of documents and files awaiting human review, with AI findings | R1 |
| `/review/[fileId]` | Side-by-side: document image, extracted fields, cross-document mismatches, approve or return | R1 |
| `/templates` | Agreement, receipt, letter and message templates | R1 |

### Courses and partners
| Page | Purpose | Release |
|---|---|---|
| `/providers` | Institutions: CRICOS code, accreditation evidence, agreement status, channel (direct or via aggregator) | R1 |
| `/providers/[id]` | Agreement document, commission terms, intakes, contacts, portal link, allocation note | R1 |
| `/courses` | Courses with fees, entry requirements, intakes | R2 |
| `/shortlist/[studentId]` | Match a student to courses they qualify for and can afford | R2 |

### Applications
| Page | Purpose | Release |
|---|---|---|
| `/applications` | Board by stage: Preparing, Submitted, Provider GS check, Conditional offer, Unconditional offer, Accepted, CoE issued, Deferred, Withdrawn | R1 |
| `/applications/[id]` | Timeline, provider requests, deadlines, documents sent | R1 |
| `/applications/[id]/pack` | Application pack: every field and file the portal needs, in order, with copy buttons and a named zip | R1 |

### Visa
| Page | Purpose | Release |
|---|---|---|
| `/visa` | Board: Evidence gathering, NOC, OSHC, Medical, Biometrics, Ready to lodge, Lodged, Request for information, Granted, Refused | R1 |
| `/visa/[id]` | Checklist from the country pack, funds calculation worksheet, key dates, outcome and refusal reasons | R1 |

### Money
| Page | Purpose | Release |
|---|---|---|
| `/fees` | Student fee schedule, invoices, receipts, payment channel, refunds | R1 |
| `/commissions` | Expected, claimable, claimed, received, overdue, disputed, by provider and intake | R2 |
| `/commissions/claims/[id]` | Claim builder: students, tuition base, rate, GST, provider's invoice format | R2 |
| `/commissions/reconcile` | Match bank credits to claim lines; flag short payments and unclaimed students | R2 |
| `/sub-agents` | Sub-agent register, splits, statements, payouts | R2 |

### Compliance hub
| Page | Purpose | Release |
|---|---|---|
| `/compliance` | Status board: licence and deposit per office, agreement coverage, receipt coverage, counsellor qualifications, open grievances, report due dates | R1 |
| `/compliance/licences` | Licence, deposit, premises documents, renewal reminders | R1 |
| `/compliance/staff` | Counsellor register: degree, training certificate, role | R1 |
| `/compliance/reports` | Quarterly and annual report builder with export | R1 |
| `/compliance/grievances` | Complaint register: received, owner, steps, resolution | R1 |
| `/compliance/conflicts` | Conflict-of-interest and inducement declarations (Australia) | R2 |
| `/compliance/audit` | Audit log viewer with export | R1 |

### After arrival
| Page | Purpose | Release |
|---|---|---|
| `/alumni` | Students abroad: visa expiry, course end, check-in schedule, continuing commission instalments | R2 |

### Tools
| Page | Purpose | Release |
|---|---|---|
| `/tools` | Grid of small tools with Available and Coming soon cards. Full list and triage in `13-tools-hub.md` | R1 |
| `/tools/quick-links`, `/tools/student-visa`, `/tools/visa-charge`, `/tools/english`, `/tools/quote`, `/tools/date-converter`, `/tools/noc`, `/tools/renewals` | The first set: pack lookups, calculators, and renewal countdown | R1 |

### Admin and settings
| Page | Purpose | Release |
|---|---|---|
| `/settings/organisation` | Legal name, licence number, logo, fee schedule publication | R1 |
| `/settings/branches` | Offices | R1 |
| `/settings/team` | Invite, roles, deactivate, reassign students | R1 |
| `/settings/roles` | Role permissions | R1 fixed roles, R2 custom |
| `/settings/whatsapp` | Connect number through Embedded Signup; templates | R1 |
| `/settings/security` | Two-factor enforcement (always on, shown, not a setting), session length, allowed domains, export and deletion requests | R1 |
| `/settings/billing` | Plan, seats, invoices | R1 |
| `/settings/data` | Export everything; retention settings (read only in R1: the schedule from `04-data-model.md`) | R1 |

### Roles

| Role | Sees |
|---|---|
| Owner | Everything, billing, security settings |
| Branch manager | Own branch, approvals, reports |
| Counsellor | Own students, branch providers and courses |
| Documentation officer | Assigned files, review queue |
| Finance | Fees, commissions, sub-agent payouts; student identity only as needed |
| Compliance officer | Compliance hub, audit log, read-only elsewhere |
| Sub-agent | Own submitted students and statements only |
| Auditor (time-limited) | Read-only compliance hub |
| Front desk | Walk-in and phone enquiries for own branch; own tasks |

Record scope as built for leads and students (6 December 2026, `packages/shared/src/permissions.ts` and the services): the owner sees every lead and student; a branch manager those of their branches; a counsellor the leads they own and the students they counsel; a documentation officer the files assigned to them; front desk the leads of their branches and no students; finance no leads or students yet (fees arrive in area 6). A record outside a person's scope answers "not found". Compliance officer, sub-agent and auditor are not roles yet.

## B. Student portal (`my.` subdomain, mobile first)

| Page | Purpose | Release |
|---|---|---|
| `/invite/[token]` | Accept invite; verify by one-time code; set language | R1 |
| `/consent` | Plain-language consent: what is collected, why, who receives it, where it is stored, how long, how to withdraw. Separate tick for transfer abroad | R1 |
| `/home` | What to do next, progress, messages from the counsellor | R1 |
| `/profile` | Identity, contact, family and sponsors, education, work, tests, travel and visa history | R1 |
| `/documents` | Checklist with status per item; camera upload with edge and blur check; reasons when something is returned | R1 |
| `/sponsor-list` | Printable list in Nepali of what to get from the bank and ward office | R1 |
| `/agreement` | Read and sign the service agreement; download the signed copy | R1 |
| `/payments` | Fee schedule, invoices and receipts; bank details to pay into. No card payments through us | R1 |
| `/applications` | Status per application and visa stage | R1 |
| `/gs` | Guided questions the student answers in their own words | R2 |
| `/help` | Message the counsellor; raise a complaint | R1 |
| `/privacy` | See my data, download it, request correction or deletion | R1 |

Rules for the portal: nothing to install from a store, though a student may add it to the phone's home screen from the browser (see below); works at 360px on slow 3G; uploads resume; pages under 150KB of JavaScript where possible; Nepali and English; session expires after short idle time because phones are shared.

**Add to home screen (both apps, R1).** The staff app and the portal can be added to a phone's home screen and open full screen, like an app. On a phone, a card offers it a few seconds after a signed-in page opens, until it has been closed three times; on Android it opens the browser's own install dialog, on an iPhone it says where Add to Home Screen is in Share. A service worker keeps only the app's own files, never an answer from the API, so offline the app opens and says to check the connection. The founder asked for this on 13 December 2026. The admin portal and the public site are not included.

## C. Sub-agent portal

`/submit` (new student and documents), `/my-students` (status), `/statements` (commission owed and paid). Release R2.

## D. Public site

| Page | Purpose |
|---|---|
| `/` | Landing page (`marketing/06-landing-page.md`) |
| `/product/*` | One page per module: inbox, document checks, compliance, commissions, student portal |
| `/for/nepal`, `/for/sub-agent-networks` | Segment pages |
| `/pricing` | Plans, with NPR and USD |
| `/security` | Controls, subprocessors, data location, how to report a vulnerability |
| `/compliance/nepal-2083` | The rules explained and how the product maps to each |
| `/tools/*` | Free tools (`marketing/05-free-tools.md`) |
| `/blog`, `/guides` | SEO content |
| `/customers` | Case studies |
| `/demo` | Book a demo; Kathmandu in-person option |
| `/legal/*` | Terms, privacy policy, DPA, subprocessors, acceptable use, AI use statement |
| `/status` | Uptime |
| `/changelog` | What shipped |

## E. Internal back office

The platform admin portal (`admin.` subdomain), specified in `12-platform-admin.md`. We run every tenant from here: create and suspend consultancies, change plans and prices by hand, record rupee payments, set feature flags, edit country packs and read AI evaluations. It controls accounts and never opens student data; that needs a customer-approved, time-limited, audited support session.
