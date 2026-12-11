import type {
  DataRequest,
  StaffPortalMessage,
  StaffStudentProfile,
  StudentPortalStatus,
} from '@aos/shared';
import { COUNSELLOR_ID, STUDENT_ID } from './synthetic-records';

/* Synthetic portal records for the staff screens of area 8. Invented values only. */

export const ACCOUNT_ID = '00000000000000000000aa01';
export const DATA_REQUEST_ID = '00000000000000000000ab01';
export const MESSAGE_ID = '00000000000000000000ac01';
export const NOTICE_VERSION = 'synthetic-notice-1';
export const SYNTHETIC_INVITE_URL =
  'https://portal.synthetic.invalid/invite#token=synthetic-org.synthetic-account.synthetic-secret';
export const SYNTHETIC_SIGN_IN_URL = 'https://portal.synthetic.invalid/sign-in/synthetic-org';

export const NOT_INVITED: StudentPortalStatus = {
  studentId: STUDENT_ID,
  account: null,
  signInUrl: null,
  consent: null,
  hasCurrentConsent: false,
  currentNoticeVersion: NOTICE_VERSION,
};

export const ACTIVE_WITH_CONSENT: StudentPortalStatus = {
  ...NOT_INVITED,
  account: {
    id: ACCOUNT_ID,
    status: 'active',
    inviteExpiresAt: null,
    lastSignInAt: '2026-12-05T09:30:00.000Z',
  },
  signInUrl: SYNTHETIC_SIGN_IN_URL,
  consent: {
    id: '00000000000000000000ad01',
    noticeVersion: NOTICE_VERSION,
    servicePurposeAccepted: true,
    crossBorderAccepted: true,
    aiReadingAccepted: false,
    givenBy: 'guardian',
    channel: 'paper',
    acceptedAt: '2026-12-04T08:00:00.000Z',
    withdrawnAt: null,
  },
  hasCurrentConsent: true,
};

export const INVITE_RESULT = {
  studentId: STUDENT_ID,
  accountId: ACCOUNT_ID,
  inviteUrl: SYNTHETIC_INVITE_URL,
  expiresAt: '2099-01-03T10:00:00.000Z',
};

export function dataRequest(overrides: Partial<DataRequest> = {}): DataRequest {
  return {
    id: DATA_REQUEST_ID,
    studentId: STUDENT_ID,
    kind: 'correction',
    details: 'Synthetic request: my school name is spelled wrongly.',
    status: 'open',
    decisionNote: null,
    createdAt: '2026-12-06T10:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
    ...overrides,
  };
}

export function message(overrides: Partial<StaffPortalMessage> = {}): StaffPortalMessage {
  return {
    id: MESSAGE_ID,
    direction: 'from_student',
    body: 'Synthetic question: which documents are still missing?',
    author: null,
    createdAt: '2026-12-06T11:00:00.000Z',
    readAt: null,
    ...overrides,
  };
}

export const STAFF_REPLY = message({
  id: '00000000000000000000ac02',
  direction: 'from_staff',
  body: 'Synthetic reply: the bank statement.',
  author: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  createdAt: '2026-12-06T12:00:00.000Z',
});

export const EMPTY_PROFILE: StaffStudentProfile = {
  studentId: STUDENT_ID,
  sponsors: [],
  education: [],
  work: [],
  tests: [],
  travel: [],
  visaHistory: { isSet: false, count: 0 },
  updatedAt: null,
};

export const FILLED_PROFILE: StaffStudentProfile = {
  ...EMPTY_PROFILE,
  sponsors: [{ name: 'Synthetic Sponsor', relationship: 'Father', phone: '+977 000 000 0009' }],
  education: [
    {
      level: 'Bachelor',
      institution: 'Synthetic College',
      yearCompleted: 2025,
      result: 'Synthetic GPA',
    },
  ],
  visaHistory: { isSet: true, count: 1 },
  updatedAt: '2026-12-05T10:00:00.000Z',
};

export const REVEALED_VISA_HISTORY = {
  studentId: STUDENT_ID,
  visaHistory: [
    {
      country: 'Synthetic Country',
      visaType: 'Synthetic visitor visa',
      year: 2024,
      outcome: 'refused',
      refusalNote: 'Synthetic refusal note.',
    },
  ],
};
