import type { Lead, LeadListItem, Student, StudentListItem, Task } from '@aos/shared';
import { ok } from './fake-api';

/*
  Synthetic records for screen tests. Invented names, numbers that cannot be
  real (personal-data.md, "Test data"), and IDs in the API's 24-hex form.
*/

export const BRANCH_ID = '00000000000000000000b001';
export const OTHER_BRANCH_ID = '00000000000000000000b002';
export const COUNSELLOR_ID = '00000000000000000000c001';
export const OFFICER_ID = '00000000000000000000c002';
export const LEAD_ID = '00000000000000000000a001';
export const STUDENT_ID = '00000000000000000000d001';
export const TASK_ID = '00000000000000000000e001';

export const BRANCHES = {
  items: [
    { id: BRANCH_ID, name: 'Synthetic Town Office', address: null, status: 'open' },
    { id: OTHER_BRANCH_ID, name: 'Synthetic Valley Office', address: null, status: 'open' },
  ],
  nextCursor: null,
};

export const DIRECTORY = {
  items: [
    { id: COUNSELLOR_ID, name: 'Synthetic Counsellor', role: 'counsellor', branchIds: [BRANCH_ID] },
    {
      id: OFFICER_ID,
      name: 'Synthetic Officer',
      role: 'documentation_officer',
      branchIds: [BRANCH_ID],
    },
  ],
  nextCursor: null,
};

/** The lookups most screens make for names: branches and colleagues. */
export const LOOKUPS = {
  'GET /branches?limit=100': ok(BRANCHES),
  'GET /members/directory?limit=100': ok(DIRECTORY),
};

export const LEAD_ROW: LeadListItem = {
  id: LEAD_ID,
  fullName: 'Synthetic Enquirer',
  phone: '+977 000 000 0000',
  stage: 'new',
  source: 'walk_in',
  branchId: BRANCH_ID,
  owner: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  lastContactAt: null,
  nextAction: 'Call back about intakes',
  nextActionDueAt: '2026-12-01T10:00:00.000Z',
  createdAt: '2026-11-30T10:00:00.000Z',
};

export const LEAD: Lead = {
  ...LEAD_ROW,
  email: 'enquirer@synthetic.invalid',
  campaign: null,
  destinationCountry: 'AU',
  preferredIntake: '2027-02',
  levelSought: 'bachelor',
  firstContactAt: null,
  studentId: null,
  updatedAt: '2026-11-30T10:00:00.000Z',
  nextStages: ['contacted', 'qualified', 'lost'],
};

export const STUDENT_ROW: StudentListItem = {
  id: STUDENT_ID,
  fullName: 'Synthetic Student',
  stage: 'documents',
  branchId: BRANCH_ID,
  counsellor: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  intake: '2027-07',
  destinationCountry: 'AU',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

export const STUDENT: Student = {
  ...STUDENT_ROW,
  phone: '+977 000 000 0001',
  email: 'student@synthetic.invalid',
  preferredLanguage: 'en',
  levelSought: 'master',
  documentationOfficer: null,
  leadId: LEAD_ID,
  createdAt: '2026-11-30T10:00:00.000Z',
  sensitive: { dateOfBirth: { isSet: true }, passportNumber: { isSet: false } },
  nextStages: ['onboarding', 'applications', 'withdrawn'],
};

export const TASK: Task = {
  id: TASK_ID,
  title: 'Synthetic task: ask for the transcript',
  dueAt: '2026-12-01T18:00:00.000Z',
  state: 'open',
  assignee: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  createdBy: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  subject: { type: 'student', id: STUDENT_ID },
  completedAt: null,
  createdAt: '2026-11-30T10:00:00.000Z',
};

export const page = (items: unknown[], nextCursor: string | null = null) =>
  ok({ items, nextCursor });

/** The illustration an empty, missing or failed state must show. */
export function illustrationIn(element: Element | null): SVGElement | null {
  return element?.querySelector('svg') ?? null;
}

/** The first of several matches, such as a button shown in the header and in an empty state. */
export function first<Item>(items: Item[]): Item {
  const [item] = items;
  if (item === undefined) throw new Error('Expected at least one match, found none.');
  return item;
}

/* ---------- Documents (area 2) ---------- */

export const ITEM_ID = '00000000000000000000f001';
export const SECOND_ITEM_ID = '00000000000000000000f002';
export const DOCUMENT_ID = '00000000000000000000f101';
export const TEMPLATE_ID = '00000000000000000000f201';
export const AGREEMENT_ID = '00000000000000000000f301';

export const SYNTHETIC_VERSION = {
  id: DOCUMENT_ID,
  version: 1,
  status: 'current',
  rejectionReason: null,
  uploadedBy: { kind: 'member', member: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' } },
  uploadedAt: '2026-12-02T10:00:00.000Z',
  checkedAt: '2026-12-02T10:00:05.000Z',
  bytes: 1000,
  format: 'pdf',
  pages: 2,
  sha256: 'synthetic-sha',
  decision: null,
  decisionReason: null,
  decidedBy: null,
  decidedAt: null,
} as const;

const REASON = {
  ruleId: 'np.synthetic_rule',
  packCode: 'np',
  reasonEn: 'Synthetic reason: every student gives this document.',
  sourceIds: ['N0'],
  retrievedOn: '2026-12-01',
  confidence: 'M',
} as const;

/** One checklist item; override the fields a test cares about. */
export function checklistItem(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    documentType: 'np.synthetic_passport',
    nameEn: 'Synthetic passport',
    withTranslation: false,
    source: 'pack',
    reasons: [REASON],
    status: 'missing',
    statusReason: null,
    inCurrentChecklist: true,
    reviewer: null,
    currentDocument: null,
    openFindingCount: 0,
    ...overrides,
  };
}

/** A built checklist; override the fields a test cares about. */
export function checklistOf(overrides: Record<string, unknown> = {}) {
  return {
    studentId: STUDENT_ID,
    checklist: {
      id: '00000000000000000000f401',
      corridor: 'np-au',
      generation: 1,
      generatedAt: '2026-12-01T10:00:00.000Z',
      generatedBy: { id: OFFICER_ID, name: 'Synthetic Officer' },
      packVersions: [
        {
          code: 'np',
          version: '0.1.0',
          status: 'released',
          nextReview: '2027-03-01',
          isPastReview: false,
        },
      ],
      recordedFacts: [],
      undetermined: [],
      items: [checklistItem()],
      fileApproval: null,
      fileReviewState: 'none',
      ...overrides,
    },
  };
}

export const NO_CHECKLIST = { studentId: STUDENT_ID, checklist: null };

/* ---------- AI reading and findings (area 3) ---------- */

export const EXTRACTION_ID = '00000000000000000000f501';
export const FINDING_ID = '00000000000000000000f601';
export const SECOND_DOCUMENT_ID = '00000000000000000000f102';

/** A reading of the synthetic passport: masked, one field low confidence. */
export function extractionOf(overrides: Record<string, unknown> = {}) {
  return {
    id: EXTRACTION_ID,
    documentId: DOCUMENT_ID,
    documentType: 'np.passport',
    aiProduced: true,
    model: 'synthetic-model',
    promptVersion: 'document-extract.v1',
    requestedBy: { id: OFFICER_ID, name: 'Synthetic Officer' },
    createdAt: '2026-12-03T10:00:00.000Z',
    readability: 'readable',
    qualityNotes: [],
    instructionsFound: false,
    fields: [
      {
        key: 'surname',
        labelEn: 'Surname',
        status: 'read',
        confidence: 'high',
        calendar: null,
        page: 1,
        region: { x: 0.7, y: 0.1, width: 0.2, height: 0.05 },
        needsPerson: false,
      },
      {
        key: 'date_of_birth',
        labelEn: 'Date of birth',
        status: 'read',
        confidence: 'low',
        calendar: 'AD',
        page: 1,
        region: { x: 0.1, y: 0.8, width: 0.2, height: 0.05 },
        needsPerson: true,
      },
    ],
    needsPersonCount: 1,
    ...overrides,
  };
}

/** The file's AI view; override what a test cares about. */
export function fileAiViewOf(overrides: Record<string, unknown> = {}) {
  return {
    studentId: STUDENT_ID,
    aiReading: { available: false, reason: 'not_set_up' },
    documents: [
      {
        documentId: DOCUMENT_ID,
        checklistItemId: ITEM_ID,
        documentType: 'np.passport',
        nameEn: 'Synthetic passport',
        readable: true,
        extraction: extractionOf(),
      },
    ],
    openFindingCount: 1,
    disclaimerEn:
      'Findings help a person review the file. They do not check whether a document is authentic.',
    ...overrides,
  };
}

/** A finding between the passport and a replaced document known only by its type. */
export function findingOf(overrides: Record<string, unknown> = {}) {
  return {
    id: FINDING_ID,
    studentId: STUDENT_ID,
    checkCode: 'field_differs',
    source: 'rule',
    aiProduced: true,
    severity: 'warning',
    fieldKeys: ['surname'],
    documents: [
      { documentId: DOCUMENT_ID, documentType: 'np.passport' },
      { documentId: SECOND_DOCUMENT_ID, documentType: 'np.citizenship' },
    ],
    observationEn: 'The surname differs between Synthetic passport and Citizenship certificate.',
    status: 'open',
    resolutionNote: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: '2026-12-03T10:05:00.000Z',
    ...overrides,
  };
}

/* ---------- Providers and applications (area 4) ---------- */

export const PROVIDER_ID = '00000000000000000000aa01';
export const APPLICATION_ID = '00000000000000000000ab01';

/** A provider that can take applications today; override the fields a test cares about. */
export function providerRowOf(overrides: Record<string, unknown> = {}) {
  return {
    id: PROVIDER_ID,
    name: 'Synthetic Institute of Study',
    destinationCountry: 'AU',
    channel: 'direct',
    aggregatorName: null,
    registration: {
      checkId: '00000000000000000000ac01',
      status: 'registered',
      registrationCode: 'SYNTH-000',
      checkedOn: '2026-12-01',
    },
    agreementStartsOn: '2026-01-01',
    agreementEndsOn: null,
    archived: false,
    gates: [],
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export const REGISTRATION_CHECK = {
  id: '00000000000000000000ac01',
  status: 'registered',
  registrationCode: 'SYNTH-000',
  sourceUrl: 'https://register.synthetic.invalid/provider',
  checkedOn: '2026-12-01',
  note: null,
  recordedBy: { id: COUNSELLOR_ID, name: 'Synthetic Manager' },
  recordedAt: '2026-12-01T10:00:00.000Z',
};

export function providerOf(overrides: Record<string, unknown> = {}) {
  return {
    ...providerRowOf(),
    portalUrl: 'https://portal.synthetic.invalid',
    allocationNote: null,
    currentCheck: REGISTRATION_CHECK,
    createdAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

export const APPLICATION_ROW = {
  id: APPLICATION_ID,
  student: { id: STUDENT_ID, fullName: 'Synthetic Student' },
  provider: { id: PROVIDER_ID, name: 'Synthetic Institute of Study' },
  courseName: 'Synthetic Master of Testing',
  intake: '2027-07',
  stage: 'preparing',
  counsellor: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  stageChangedAt: '2026-12-02T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
};

/** One application as the record screen reads it; override what a test cares about. */
export function applicationOf(overrides: Record<string, unknown> = {}) {
  return {
    ...APPLICATION_ROW,
    destinationCountry: 'AU',
    courseCode: null,
    externalReference: null,
    branchId: BRANCH_ID,
    documentationOfficer: null,
    createdBy: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
    createdAt: '2026-12-02T10:00:00.000Z',
    nextStages: ['submitted', 'withdrawn'],
    providerGates: [],
    noc: null,
    nocDocuments: { checklistGenerated: false, items: [], undetermined: [] },
    visaCaseId: null,
    ...overrides,
  };
}

const PACK_STAGE_NAMES = [
  ['preparing', 'Synthetic preparing', false],
  ['submitted', 'Synthetic submitted', false],
  ['provider_gs_check', 'Provider GS check', false],
  ['conditional_offer', 'Conditional offer', false],
  ['unconditional_offer', 'Unconditional offer', false],
  ['accepted_deposit_paid', 'Accepted and deposit paid', false],
  ['coe_issued', 'CoE issued', false],
  ['deferred', 'Deferred', true],
  ['withdrawn', 'Withdrawn', true],
  ['rejected_by_provider', 'Rejected by provider', true],
  ['offer_lapsed', 'Offer lapsed', true],
] as const;

/**
 * The board's columns. Names for the first two differ from ours, so a test
 * can tell that the screen shows the pack's names.
 */
export function stagesOf(counts: Record<string, number> = {}, nextReview = '2099-01-01') {
  return {
    destinationCountry: 'AU',
    pack: { code: 'au', version: '0.1.0', status: 'released', nextReview },
    stages: PACK_STAGE_NAMES.map(([code, name, sideState]) => ({
      code,
      name,
      sideState,
      count: counts[code] ?? 0,
    })),
  };
}

export const STAGES_PATH = '/applications/stages?destinationCountry=AU';

/* ---------- NOC and visa cases (area 5) ---------- */

export const VISA_CASE_ID = '00000000000000000000ad01';
export const VISA_STAGES_PATH = '/visa-cases/stages?destinationCountry=AU';

const VISA_STAGE_NAMES = [
  ['evidence_gathering', 'Synthetic evidence gathering'],
  ['oshc_arranged', 'Synthetic OSHC arranged'],
  ['health_examination', 'Synthetic health examination'],
  ['biometrics', 'Synthetic biometrics'],
  ['ready_to_lodge', 'Synthetic ready to lodge'],
  ['lodged', 'Synthetic lodged'],
  ['further_information_requested', 'Synthetic further information'],
  ['granted', 'Synthetic granted'],
  ['refused', 'Synthetic refused'],
  ['withdrawn', 'Synthetic withdrawn'],
] as const;

/** The visa board's columns. Every name differs from any built-in text, so a test can tell they came from the pack. */
export function visaStagesOf(counts: Record<string, number> = {}, nextReview = '2099-01-01') {
  return {
    destinationCountry: 'AU',
    pack: { code: 'au', version: '0.2.0', status: 'released', nextReview },
    stages: VISA_STAGE_NAMES.map(([code, name]) => ({ code, name, count: counts[code] ?? 0 })),
  };
}

export const VISA_CASE_ROW = {
  id: VISA_CASE_ID,
  student: { id: STUDENT_ID, fullName: 'Synthetic Student' },
  application: { id: APPLICATION_ID, courseName: 'Synthetic Master of Testing', intake: '2027-07' },
  provider: { id: PROVIDER_ID, name: 'Synthetic Institute of Study' },
  stage: 'evidence_gathering',
  counsellor: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  documentationOfficer: { id: OFFICER_ID, name: 'Synthetic Officer' },
  furtherInformationDueOn: null,
  stageChangedAt: '2026-12-05T10:00:00.000Z',
  updatedAt: '2026-12-05T10:00:00.000Z',
};

/** One visa case as the case page reads it; override what a test cares about. */
export function visaCaseOf(overrides: Record<string, unknown> = {}) {
  return {
    ...VISA_CASE_ROW,
    destinationCountry: 'AU',
    branchId: BRANCH_ID,
    pack: { code: 'au', version: '0.2.0' },
    coe: null,
    oshc: null,
    healthExamination: { isSet: false },
    biometricsOn: null,
    lodgement: null,
    furtherInformation: null,
    grant: null,
    refusal: { isSet: false },
    openedBy: { id: OFFICER_ID, name: 'Synthetic Officer' },
    createdAt: '2026-12-05T10:00:00.000Z',
    nextStages: [
      'oshc_arranged',
      'health_examination',
      'biometrics',
      'ready_to_lodge',
      'withdrawn',
    ],
    lodgeGates: [],
    ...overrides,
  };
}

const SYNTHETIC_FIGURE_SOURCE = {
  sourceIds: ['SYN-1'],
  retrievedOn: '2026-12-01',
  confidence: 'H',
  noteEn: null,
};

/** Invented living-cost figures; a real pack's values never appear in tests. */
export const SYNTHETIC_FIGURES = [
  {
    key: 'student',
    code: 'au.living.student',
    labelEn: 'Synthetic student living costs',
    amountMinor: 2_000_000,
    currency: 'AUD',
    ...SYNTHETIC_FIGURE_SOURCE,
  },
  {
    key: 'partner',
    code: 'au.living.partner',
    labelEn: 'Synthetic partner living costs',
    amountMinor: 700_000,
    currency: 'AUD',
    ...SYNTHETIC_FIGURE_SOURCE,
  },
  {
    key: 'child',
    code: 'au.living.child',
    labelEn: 'Synthetic child living costs',
    amountMinor: 300_000,
    currency: 'AUD',
    ...SYNTHETIC_FIGURE_SOURCE,
  },
];

/** A worksheet read with nothing saved yet; override `saved` to add one. */
export function fundsWorksheetOf(overrides: Record<string, unknown> = {}) {
  return {
    visaCaseId: VISA_CASE_ID,
    current: {
      pack: { code: 'au', version: '0.2.0', status: 'released', nextReview: '2099-01-01' },
      figures: SYNTHETIC_FIGURES,
      familyRule: {
        code: 'au.family.include',
        ruleEn: 'Synthetic rule: family members are counted on the worksheet.',
        behaviourEn: null,
        sourceIds: ['SYN-2'],
        retrievedOn: '2026-12-01',
        confidence: 'M',
        noteEn: null,
      },
    },
    saved: null,
    ...overrides,
  };
}
