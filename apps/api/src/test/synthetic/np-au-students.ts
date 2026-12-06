import { type StudentFacts } from '@aos/shared/packs';

/**
 * Three invented Nepal to Australia students and the checklist the draft
 * packs must produce for each. The expected lists are written out by hand
 * from the pack files, so a change to a rule shows up here as a diff a
 * reviewer can read.
 */

export interface ExpectedItem {
  documentType: string;
  withTranslation: boolean;
  ruleIds: string[];
}

export interface ExpectedUndetermined {
  ruleId: string;
  missingFacts: string[];
}

export interface SyntheticStudent {
  description: string;
  facts: StudentFacts;
  expectedItems: ExpectedItem[];
  expectedUndetermined: ExpectedUndetermined[];
}

const CITIZENSHIP: ExpectedItem = {
  documentType: 'np.citizenship',
  withTranslation: true,
  ruleIds: ['np-noc-citizenship', 'np-au-citizenship'],
};
const SEE: ExpectedItem = {
  documentType: 'np.see',
  withTranslation: false,
  ruleIds: ['np-noc-see'],
};
const PLUS2: ExpectedItem = {
  documentType: 'np.plus2',
  withTranslation: false,
  ruleIds: ['np-noc-plus2'],
};
const NOC: ExpectedItem = {
  documentType: 'np.noc',
  withTranslation: false,
  ruleIds: ['np-noc-certificate'],
};
const OSHC: ExpectedItem = {
  documentType: 'au.oshc_policy',
  withTranslation: false,
  ruleIds: ['au-oshc'],
};
const PASSPORT: ExpectedItem = {
  documentType: 'np.passport',
  withTranslation: false,
  ruleIds: ['np-au-passport'],
};
const ENGLISH_TEST: ExpectedItem = {
  documentType: 'np.english_test',
  withTranslation: false,
  ruleIds: ['np-au-english-test'],
};
const LOAN_DOCUMENTS: ExpectedItem[] = [
  { documentType: 'np.loan_sanction', withTranslation: false, ruleIds: ['np-au-loan-sanction'] },
  { documentType: 'np.loan_deed', withTranslation: true, ruleIds: ['np-au-loan-deed'] },
  {
    documentType: 'np.mortgage_deed',
    withTranslation: true,
    ruleIds: ['np-au-loan-mortgage-deed'],
  },
  {
    documentType: 'np.property_valuation',
    withTranslation: false,
    ruleIds: ['np-au-loan-property-valuation'],
  },
];
const SAVINGS_DOCUMENTS: ExpectedItem[] = [
  {
    documentType: 'np.bank_balance_cert',
    withTranslation: false,
    ruleIds: ['np-au-savings-balance'],
  },
  {
    documentType: 'np.bank_statement',
    withTranslation: false,
    ruleIds: ['np-au-savings-statement'],
  },
];

export const NP_AU_STUDENTS: SyntheticStudent[] = [
  {
    description: 'a single student funding study from their own savings',
    facts: {
      'funding.route': 'savings',
      'sponsors.count': 0,
      'sponsors.income_sources': [],
      marital_status: 'single',
      'dependants.count': 0,
      'age.years': 21,
      'study_gap.months': 0,
      'employment.has_history': false,
      'visa_history.prior_refusal': false,
      'provider.type': 'university',
      'education.bachelor_completed': false,
      'education.foreign_or_non_neb_qualification': false,
      'offer.received': false,
    },
    expectedItems: [CITIZENSHIP, SEE, PLUS2, OSHC, PASSPORT, ENGLISH_TEST, ...SAVINGS_DOCUMENTS],
    expectedUndetermined: [],
  },
  {
    description: 'a loan-funded student with both parents as sponsors and an offer in hand',
    facts: {
      'funding.route': 'loan',
      'sponsors.count': 2,
      'sponsors.income_sources': ['salary', 'agriculture'],
      marital_status: 'single',
      'dependants.count': 0,
      'age.years': 19,
      'study_gap.months': 0,
      'employment.has_history': false,
      'visa_history.prior_refusal': false,
      'provider.type': 'university',
      'education.bachelor_completed': false,
      'education.foreign_or_non_neb_qualification': false,
      'offer.received': true,
    },
    expectedItems: [
      CITIZENSHIP,
      SEE,
      PLUS2,
      NOC,
      OSHC,
      PASSPORT,
      ENGLISH_TEST,
      ...LOAN_DOCUMENTS,
      {
        documentType: 'np.relationship_cert',
        withTranslation: false,
        ruleIds: ['np-au-sponsor-relationship'],
      },
      {
        documentType: 'np.income_verification',
        withTranslation: false,
        ruleIds: ['np-au-sponsor-income-verification'],
      },
      {
        documentType: 'np.sponsor_letter',
        withTranslation: false,
        ruleIds: ['np-au-sponsor-letter'],
      },
      { documentType: 'np.salary_cert', withTranslation: false, ruleIds: ['np-au-income-salary'] },
      {
        documentType: 'np.agri_income',
        withTranslation: false,
        ruleIds: ['np-au-income-agriculture'],
      },
    ],
    expectedUndetermined: [],
  },
  {
    description:
      'a married graduate on mixed funding with a 30-month working gap, a prior refusal and sponsor details not yet collected',
    facts: {
      'funding.route': 'mixed',
      marital_status: 'married',
      'dependants.count': 0,
      'age.years': 27,
      'study_gap.months': 30,
      'employment.has_history': true,
      'visa_history.prior_refusal': true,
      'provider.type': 'university',
      'education.bachelor_completed': true,
      'education.foreign_or_non_neb_qualification': false,
      'offer.received': true,
    },
    expectedItems: [
      CITIZENSHIP,
      SEE,
      PLUS2,
      { documentType: 'np.bachelor', withTranslation: false, ruleIds: ['np-noc-bachelor'] },
      NOC,
      OSHC,
      PASSPORT,
      ENGLISH_TEST,
      ...LOAN_DOCUMENTS,
      ...SAVINGS_DOCUMENTS,
      { documentType: 'np.marriage_cert', withTranslation: false, ruleIds: ['np-au-marriage'] },
      {
        documentType: 'np.work_experience',
        withTranslation: false,
        ruleIds: ['np-au-study-gap-work'],
      },
    ],
    // No pack rule uses a prior refusal: the research records no document requirement for it.
    expectedUndetermined: [
      { ruleId: 'np-au-sponsor-relationship', missingFacts: ['sponsors.count'] },
      { ruleId: 'np-au-sponsor-income-verification', missingFacts: ['sponsors.count'] },
      { ruleId: 'np-au-sponsor-letter', missingFacts: ['sponsors.count'] },
      { ruleId: 'np-au-income-salary', missingFacts: ['sponsors.income_sources'] },
      { ruleId: 'np-au-income-business-registration', missingFacts: ['sponsors.income_sources'] },
      { ruleId: 'np-au-income-business-tax', missingFacts: ['sponsors.income_sources'] },
      { ruleId: 'np-au-income-rental', missingFacts: ['sponsors.income_sources'] },
      { ruleId: 'np-au-income-pension', missingFacts: ['sponsors.income_sources'] },
      { ruleId: 'np-au-income-agriculture', missingFacts: ['sponsors.income_sources'] },
    ],
  },
];
