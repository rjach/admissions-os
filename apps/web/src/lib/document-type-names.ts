/*
  The names of the country packs' document types, for places where the API
  sends only a code: a requirement still undecided (it has no checklist item
  yet) and a finding that names a replaced document. The names are copied
  from each pack's `document-types.json`; document-type-names.test.ts fails when
  a pack adds or renames a type, so the two cannot drift apart.
*/

export const DOCUMENT_TYPE_NAMES: Readonly<Record<string, string>> = {
  'np.citizenship': 'Citizenship certificate',
  'np.passport': 'Passport',
  'np.birth_certificate': 'Birth registration',
  'np.see': 'SEE or SLC marksheet and certificate',
  'np.plus2': '+2 transcript, certificate and character certificate',
  'np.bachelor': "Bachelor's transcript, provisional or degree certificate",
  'np.equivalence': 'Equivalence certificate',
  'np.english_test': 'English test report (IELTS, PTE or other accepted test)',
  'np.relationship_cert': 'Relationship verification',
  'np.income_verification': 'Annual income verification',
  'np.tax_clearance': 'Tax clearance',
  'np.name_verification': 'Same-person or name variation verification',
  'np.dob_verification': 'Date of birth verification',
  'np.bank_balance_cert': 'Bank balance certificate',
  'np.bank_statement': 'Bank statement',
  'np.loan_sanction': 'Education loan sanction letter',
  'np.loan_deed': 'Loan deed',
  'np.mortgage_deed': 'Mortgage deed',
  'np.property_valuation': 'Property valuation report',
  'np.land_ownership': 'Land ownership certificate (Lalpurja)',
  'np.salary_cert': 'Salary certificate',
  'np.business_reg': 'Business registration',
  'np.rental_agreement': 'Rental agreement',
  'np.pension': 'Pension income letter',
  'np.agri_income': 'Agricultural income letter',
  'np.ca_report': "Chartered accountant's income and net worth summary",
  'np.police_report': 'Police clearance',
  'np.translation': 'Notarised translation',
  'np.noc': 'No Objection Certificate',
  'au.oshc_policy': 'Overseas Student Health Cover (OSHC) policy',
};

/** Said when neither the API nor the packs name a document. Never the internal code. */
const UNNAMED_DOCUMENT = 'A document from the checklist';

/**
 * The name a person reads for a document type.
 *
 * @param documentType - A pack code such as `np.passport`
 * @param nameFromApi - The name the API sent, which may be the bare code when it had none
 * @returns The API's name when it is a real name, else the pack's, else a neutral phrase
 */
export function documentTypeName(documentType: string, nameFromApi?: string): string {
  if (nameFromApi && nameFromApi !== documentType) return nameFromApi;
  return DOCUMENT_TYPE_NAMES[documentType] ?? UNNAMED_DOCUMENT;
}
