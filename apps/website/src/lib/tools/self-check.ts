/**
 * The 2083 compliance self-check. Each question asks about one duty in the Nepal pack's
 * agent rules (packs/np/agent-rules.json). The rule text, its sources and confidence come
 * from the pack; only the question wording lives here.
 */

export type SelfCheckAnswer = 'yes' | 'no' | 'unsure';

export interface SelfCheckQuestion {
  id: string;
  /** The Nepal pack rule this question checks. */
  ruleCode: string;
  group: string;
  text: string;
}

export const SELF_CHECK_QUESTIONS: readonly SelfCheckQuestion[] = [
  {
    id: 'licence-current',
    ruleCode: 'np.licence',
    group: 'Licence and deposit',
    text: 'Does every office, including each branch, hold a current licence from the Ministry of Education?',
  },
  {
    id: 'licence-renewal',
    ruleCode: 'np.licence',
    group: 'Licence and deposit',
    text: 'Do you know the expiry date of each licence, and when renewal must start?',
  },
  {
    id: 'deposit',
    ruleCode: 'np.deposit',
    group: 'Licence and deposit',
    text: 'Is the security deposit in place for the main office and for each branch?',
  },
  {
    id: 'counsellor-degree',
    ruleCode: 'np.counsellor',
    group: 'Counsellors',
    text: 'Do you hold a copy of each counsellor’s bachelor’s degree?',
  },
  {
    id: 'counsellor-training',
    ruleCode: 'np.counsellor',
    group: 'Counsellors',
    text: 'Do you hold each counsellor’s counselling training certificate?',
  },
  {
    id: 'agreement-before-service',
    ruleCode: 'np.agreement',
    group: 'Student agreement',
    text: 'Is a written agreement signed with every student before any service starts?',
  },
  {
    id: 'agreement-contents',
    ruleCode: 'np.agreement',
    group: 'Student agreement',
    text: 'Does your agreement state the fee, your registration details, admission conditions, institution details, scholarships, all costs and the refund policy?',
  },
  {
    id: 'agreement-findable',
    ruleCode: 'np.agreement',
    group: 'Student agreement',
    text: 'Could you show every agreement signed this fiscal year within an hour?',
  },
  {
    id: 'fees-no-cash',
    ruleCode: 'np.fee-channel',
    group: 'Fees and receipts',
    text: 'Are all student fees received by bank or digital channel, with no cash?',
  },
  {
    id: 'fees-receipts',
    ruleCode: 'np.fee-channel',
    group: 'Fees and receipts',
    text: 'Does every payment get a receipt and a VAT invoice?',
  },
  {
    id: 'fees-published',
    ruleCode: 'np.fee-publication',
    group: 'Fees and receipts',
    text: 'Is your fee schedule published on your website?',
  },
  {
    id: 'fees-same',
    ruleCode: 'np.fee-publication',
    group: 'Fees and receipts',
    text: 'Does every student pay the same fee for the same service?',
  },
  {
    id: 'providers-accredited',
    ruleCode: 'np.provider-check',
    group: 'Institutions',
    text: 'Is every institution you send students to accredited and authorised to enrol international students, with the evidence on file?',
  },
  {
    id: 'providers-agreements',
    ruleCode: 'np.provider-check',
    group: 'Institutions',
    text: 'Could you show your agreement with each institution if the ministry asked?',
  },
  {
    id: 'noc-before-payment',
    ruleCode: 'np.noc-before-payment',
    group: 'NOC and payments abroad',
    text: 'Are payments to foreign institutions made by bank, and only after the NOC is issued?',
  },
  {
    id: 'quarterly-report',
    ruleCode: 'np.quarterly-report',
    group: 'Reporting',
    text: 'Could you produce this quarter’s report: students sent abroad, fees paid to institutions, and income received or outstanding?',
  },
  {
    id: 'annual-report',
    ruleCode: 'np.annual-report',
    group: 'Reporting',
    text: 'Is your annual work report, with audited accounts, filed on time after the fiscal year ends?',
  },
  {
    id: 'grievance',
    ruleCode: 'np.grievance',
    group: 'Grievances',
    text: 'Can a student abroad raise a grievance with you, and do you record each one and how it was resolved?',
  },
  {
    id: 'retention-receipts',
    ruleCode: 'np.retention',
    group: 'Records',
    text: 'Do you keep fee receipts for the required period?',
  },
  {
    id: 'retention-students',
    ruleCode: 'np.retention',
    group: 'Records',
    text: 'Do you keep each student’s records for as long as they are abroad?',
  },
];

export interface SelfCheckGap {
  ruleCode: string;
  questions: { question: SelfCheckQuestion; answer: SelfCheckAnswer }[];
}

export interface SelfCheckResult {
  answered: number;
  total: number;
  /** Rules with at least one answer other than "yes", in question order. */
  gaps: SelfCheckGap[];
}

/**
 * @param answers - answers by question ID; unanswered questions are left out of the gaps
 * @param questions - the question set (the default set unless a test passes its own)
 * @returns how many are answered and the rules with a "no" or "not sure"
 */
export function selfCheckResult(
  answers: Readonly<Record<string, SelfCheckAnswer | undefined>>,
  questions: readonly SelfCheckQuestion[] = SELF_CHECK_QUESTIONS,
): SelfCheckResult {
  const gapsByRule = new Map<string, SelfCheckGap>();
  let answered = 0;
  for (const question of questions) {
    const answer = answers[question.id];
    if (!answer) continue;
    answered += 1;
    if (answer === 'yes') continue;
    const gap = gapsByRule.get(question.ruleCode) ?? { ruleCode: question.ruleCode, questions: [] };
    gap.questions.push({ question, answer });
    gapsByRule.set(question.ruleCode, gap);
  }
  return { answered, total: questions.length, gaps: [...gapsByRule.values()] };
}
