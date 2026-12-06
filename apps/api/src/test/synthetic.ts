/**
 * Synthetic personal data for tests. Each value is invented and in an
 * obviously invalid format, so a match in a log can only come from a test.
 */
export const SYNTHETIC = {
  passportNumber: 'SYNTHETIC-PASSPORT-000',
  citizenshipNumber: 'SYNTHETIC-CITIZENSHIP-000',
  studentName: 'Synthetic Student Zero',
  email: 'nobody@synthetic.invalid',
  phone: 'SYNTHETIC-PHONE-000',
} as const;

/**
 * Finds synthetic personal data in captured output.
 *
 * @param text - Log lines or an error report, joined
 * @returns The first synthetic value found, or undefined when the text is clean
 */
export function findSyntheticData(text: string): string | undefined {
  return Object.values(SYNTHETIC).find((value) => text.includes(value));
}
