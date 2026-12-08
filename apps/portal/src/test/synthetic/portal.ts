import type {
  ConsentNotice,
  PortalAgreement,
  PortalApplications,
  PortalChecklist,
  PortalHome,
  PortalMe,
  PortalMessage,
  PortalPayments,
  PortalPrivacy,
  PortalPrivacyExport,
  PortalProfile,
  PortalSponsorList,
} from '@aos/shared';

/** Invented records for portal tests. No real person, consultancy, number or address. */

export const ORG_ID = 'a0000000000000000000000a';
export const ACCOUNT_ID = 'b0000000000000000000000b';
export const STUDENT_ID = 'c0000000000000000000000c';
export const INVITE_TOKEN = `${ORG_ID}.${ACCOUNT_ID}.synthetic-secret`;
export const NOTICE_VERSION = 'synthetic-notice-2';
export const SIGN_IN_ORIGIN = 'https://portal.synthetic.invalid';

export const syntheticMe: PortalMe = {
  firstName: 'Synthetic',
  preferredLanguage: 'en',
  organisationName: 'Synthetic Consultancy',
  signInUrl: `${SIGN_IN_ORIGIN}/sign-in/${ORG_ID}`,
  stage: 'documents',
  consent: {
    current: true,
    noticeVersion: NOTICE_VERSION,
    aiReadingAccepted: false,
    currentNoticeVersion: NOTICE_VERSION,
  },
};

export const meWithoutConsent: PortalMe = {
  ...syntheticMe,
  stage: 'onboarding',
  consent: { ...syntheticMe.consent, current: false, noticeVersion: null },
};

export const meWithOldConsent: PortalMe = {
  ...syntheticMe,
  consent: { ...syntheticMe.consent, noticeVersion: 'synthetic-notice-1' },
};

export const syntheticNotice: ConsentNotice = {
  version: NOTICE_VERSION,
  language: 'en',
  title: 'Synthetic notice title',
  sections: [
    { heading: 'Synthetic heading one', paragraphs: ['Synthetic paragraph one.'] },
    { heading: 'Synthetic heading two', paragraphs: ['Synthetic paragraph two.'] },
  ],
};

export const staffMessage: PortalMessage = {
  id: 'd0000000000000000000000d',
  direction: 'from_staff',
  body: 'Synthetic reply from the counsellor.',
  authorName: 'Synthetic Counsellor',
  createdAt: '2026-12-01T09:00:00.000Z',
  readAt: null,
};

export const studentMessage: PortalMessage = {
  id: 'd0000000000000000000000e',
  direction: 'from_student',
  body: 'Synthetic question from the student.',
  authorName: null,
  createdAt: '2026-11-30T09:00:00.000Z',
  readAt: '2026-11-30T10:00:00.000Z',
};

export const syntheticHome: PortalHome = {
  stage: { current: 'documents', step: 2, of: 7 },
  counsellorName: 'Synthetic Counsellor',
  nextSteps: [
    { kind: 'upload_documents', count: 3 },
    { kind: 'sign_agreement', count: 1 },
  ],
  latestMessages: [staffMessage],
};

export const emptyHome: PortalHome = {
  stage: { current: 'withdrawn', step: null, of: 7 },
  counsellorName: null,
  nextSteps: [],
  latestMessages: [],
};

export const syntheticProfile: PortalProfile = {
  studentId: STUDENT_ID,
  contact: {
    fullName: 'Synthetic Student',
    phone: '+977-0000000000',
    email: 'student@synthetic.invalid',
    preferredLanguage: 'en',
    dateOfBirth: { isSet: true },
    passportNumber: { isSet: false },
  },
  sponsors: [{ name: 'Synthetic Sponsor', relationship: 'Parent', phone: '+977-0000000001' }],
  education: [
    { level: 'Bachelor', institution: 'Synthetic College', yearCompleted: 2024, result: '3.2 GPA' },
  ],
  work: [{ employer: 'Synthetic Employer', role: 'Assistant', from: '2024-03', to: null }],
  tests: [{ testName: 'Synthetic English Test', takenOn: '2026-10-01', score: '7.0' }],
  travel: [{ country: 'Synthetic Country', purpose: 'Holiday', year: 2023 }],
  visaHistory: [
    {
      country: 'Synthetic Country',
      visaType: 'Visitor',
      year: 2023,
      outcome: 'refused',
      refusalNote: 'Synthetic refusal note.',
    },
  ],
  updatedAt: '2026-12-01T09:00:00.000Z',
};

export const syntheticChecklist: PortalChecklist = {
  items: [
    {
      id: 'e0000000000000000000000e',
      name: 'Synthetic passport copy',
      why: ['Synthetic reason from the pack.'],
      status: 'missing',
      returnReason: null,
      uploadAllowed: true,
    },
    {
      id: 'e0000000000000000000000f',
      name: 'Synthetic bank letter',
      why: [],
      status: 'returned',
      returnReason: 'The synthetic page is cut off at the bottom.',
      uploadAllowed: true,
    },
    {
      id: 'e00000000000000000000010',
      name: 'Synthetic marksheet',
      why: [],
      status: 'approved',
      returnReason: null,
      uploadAllowed: false,
    },
  ],
};

export const syntheticSponsorList: PortalSponsorList = {
  language: 'en',
  groups: [
    {
      issuer: 'bank',
      items: [
        {
          id: 'f00000000000000000000001',
          name: 'Synthetic balance certificate',
          issuedBy: 'Synthetic bank',
        },
      ],
    },
    {
      issuer: 'ward_office',
      items: [
        {
          id: 'f00000000000000000000002',
          name: 'Synthetic relationship letter',
          issuedBy: 'Synthetic ward office',
        },
      ],
    },
  ],
};

const agreementBase = {
  id: 'f00000000000000000000003',
  text: 'Synthetic agreement clause one.\nSynthetic agreement clause two.',
  version: 2,
  sentAt: '2026-12-01T09:00:00.000Z',
};

export const sentAgreement: PortalAgreement = {
  agreement: { ...agreementBase, status: 'sent', signedAt: null, signedName: null },
};

export const signedAgreement: PortalAgreement = {
  agreement: {
    ...agreementBase,
    status: 'signed',
    signedAt: '2026-12-02T09:00:00.000Z',
    signedName: 'Synthetic Student',
  },
};

export const syntheticPayments: PortalPayments = {
  currency: 'NPR',
  invoices: [
    {
      id: 'f00000000000000000000004',
      number: 'SYN-INV-0001',
      issuedAt: '2026-11-01T09:00:00.000Z',
      lines: [
        {
          name: 'Synthetic service fee',
          amountMinor: 1_000_000,
          vatMinor: 130_000,
          totalMinor: 1_130_000,
        },
      ],
      subtotalMinor: 1_000_000,
      vatMinor: 130_000,
      totalMinor: 1_130_000,
      receivedMinor: 500_000,
      outstandingMinor: 630_000,
      paymentStatus: 'part_paid',
    },
  ],
  receipts: [
    {
      id: 'f00000000000000000000005',
      number: 'SYN-REC-0001',
      invoiceNumber: 'SYN-INV-0001',
      paidOn: '2026-11-05',
      amountMinor: 500_000,
      channel: 'bank_transfer',
      reference: 'SYN-REF-0001',
      state: 'live',
    },
  ],
  schedule: [
    {
      id: 'f00000000000000000000006',
      name: 'Synthetic service fee',
      description: 'Synthetic description.',
      amountMinor: 1_000_000,
      vatApplies: true,
    },
  ],
  paymentInstructions: 'Synthetic bank account 000-SYNTHETIC.',
  truncated: false,
};

export const emptyPayments: PortalPayments = {
  currency: 'NPR',
  invoices: [],
  receipts: [],
  schedule: [],
  paymentInstructions: null,
  truncated: false,
};

export const syntheticApplications: PortalApplications = {
  items: [
    {
      id: 'f00000000000000000000007',
      providerName: 'Synthetic Institute',
      courseName: 'Synthetic Diploma',
      intake: '2027-02',
      stage: 'conditional_offer',
      visaStage: null,
    },
    {
      id: 'f00000000000000000000008',
      providerName: 'Synthetic University',
      courseName: 'Synthetic Bachelor',
      intake: '2027-07',
      stage: 'coe_issued',
      visaStage: 'lodged',
    },
  ],
};

export const syntheticPrivacy: PortalPrivacy = {
  held: {
    contact: true,
    profile: true,
    checklistItems: 3,
    documents: 2,
    agreements: 1,
    invoices: 1,
    receipts: 1,
    applications: 2,
    messages: 4,
    whatsappConversations: 1,
    whatsappMessages: 6,
    dataRequests: 1,
  },
  consent: {
    id: 'f00000000000000000000009',
    noticeVersion: NOTICE_VERSION,
    servicePurposeAccepted: true,
    crossBorderAccepted: true,
    aiReadingAccepted: false,
    givenBy: 'student',
    channel: 'portal',
    acceptedAt: '2026-11-20T09:00:00.000Z',
    withdrawnAt: null,
  },
  openRequests: [
    {
      id: 'f0000000000000000000000a',
      kind: 'correction',
      details: 'Synthetic correction details.',
      status: 'open',
      decisionNote: null,
      createdAt: '2026-11-25T09:00:00.000Z',
      decidedAt: null,
    },
  ],
  decidedRequests: [
    {
      id: 'f0000000000000000000000b',
      kind: 'deletion',
      status: 'declined',
      decisionNote: 'Synthetic note: these records are kept by law for now.',
      decidedAt: '2026-11-27T09:00:00.000Z',
    },
  ],
};

export const syntheticExport: PortalPrivacyExport = {
  studentId: STUDENT_ID,
  exportedAt: '2026-12-08T09:00:00.000Z',
  organisationName: 'Synthetic Consultancy',
  contact: syntheticProfile.contact,
  profile: null,
  consents: [],
  checklist: [],
  agreements: [],
  invoices: [],
  receipts: [],
  applications: [],
  messages: [],
  whatsappMessages: [],
  dataRequests: [],
  truncated: false,
};

export const page = <T>(items: T[], nextCursor: string | null = null) => ({ items, nextCursor });
