import type { TemplateKind } from '@aos/shared';

/**
 * Default templates an organisation can install and then edit. Each is a
 * starting point, not a statement of what the law requires: the consultancy
 * edits it and has its lawyer approve it (`research/templates-and-forms.md`).
 *
 * The agreement follows the default design in that research file, section 3,
 * and the contents the 2083 regulations are reported to require [M]
 * (`docs/country-packs/np-nepal.md`, "Agreement contents"). No Nepal-specific
 * template was found [L]. Square-bracketed lines are for the consultancy to
 * fill in before use; we supply no refund percentages.
 *
 * English only. The research asks for Nepali first: a Nepali version must be
 * written or reviewed by a native speaker before it is offered.
 */

export interface DefaultTemplate {
  /** Stable key, so installing twice adds nothing. */
  key: string;
  kind: TemplateKind;
  name: string;
  language: 'en';
  body: string;
}

const AGREEMENT_BODY = `STUDENT SERVICE AGREEMENT

This is a default template. Edit it for your consultancy and have your lawyer approve it before use.

1. Parties
Consultancy: {{organisation.legal_name}}, licence number {{organisation.licence_number}}, office {{branch.name}}, {{branch.address}}.
Student: {{student.full_name}}, phone {{student.phone}}.
[If the student is under the age your lawyer advises, add the parent or sponsor who signs with the student.]

2. Services included
{{agreement.services}}

3. Services not included, and outcomes
Services not listed above are not included. The consultancy does not promise any visa decision or admission outcome. Visa and admission decisions are made by the government and the institution.

4. Institutions
{{agreement.institutions}}

5. Fees
{{agreement.fees}}
Each fee is taken from the consultancy's published fee schedule and includes VAT where it applies. Costs charged by third parties (application fees, visa charges, health cover, tests) are paid by the student directly and are listed separately.

6. Payment
Fees are paid only by bank transfer or a digital payment channel into the consultancy's account. A receipt is issued for every payment. No cash is accepted.

7. Refunds
[Refund table: for each stage, the amount refunded if the student withdraws. Filled in by the consultancy.]

8. The student's duties
The student gives true and complete documents and information. If they do not, the consultancy may stop work under this agreement.

9. Documents and personal data
The consultancy collects the documents and information needed for the services above, sends them only to the institutions and authorities the student applies to, keeps them for the period its retention policy states, and gives the student a copy or deletes them on request where the law allows.

10. Complaints
[The consultancy's grievance contact and the steps it follows.]

11. Signatures
Signed for the consultancy: ______________________
Signed by the student: ______________________
Date (AD): {{today.ad}}
Date (BS): ______________________
`;

const RECEIPT_BODY = `RECEIPT

{{organisation.legal_name}}, licence number {{organisation.licence_number}}
Office: {{branch.name}}, {{branch.address}}
Date (AD): {{today.ad}}

Received from: {{student.full_name}}
[Amount, purpose, payment channel and bank reference. Fees are received by bank or digital channel only.]
`;

const LETTER_BODY = `{{organisation.legal_name}}
{{branch.name}}, {{branch.address}}
Date (AD): {{today.ad}}

Dear {{student.full_name}},

[Letter text.]

Yours sincerely,
{{organisation.trading_name}}
`;

const DOCUMENT_REMINDER_BODY = `Hello {{student.full_name}}, this is {{organisation.trading_name}}. Some documents on your checklist are still needed. Please upload them through the link your counsellor sends, or visit us at {{branch.name}}.`;

export const DEFAULT_TEMPLATES: readonly DefaultTemplate[] = [
  {
    key: 'default.agreement.np.v1',
    kind: 'agreement',
    name: 'Student service agreement (default)',
    language: 'en',
    body: AGREEMENT_BODY,
  },
  {
    key: 'default.receipt.v1',
    kind: 'receipt',
    name: 'Receipt (default)',
    language: 'en',
    body: RECEIPT_BODY,
  },
  {
    key: 'default.letter.v1',
    kind: 'letter',
    name: 'Letter (default)',
    language: 'en',
    body: LETTER_BODY,
  },
  {
    key: 'default.message.document_reminder.v1',
    kind: 'message',
    name: 'Document reminder (default)',
    language: 'en',
    body: DOCUMENT_REMINDER_BODY,
  },
];
