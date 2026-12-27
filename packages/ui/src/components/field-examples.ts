/**
 * Placeholders that recur across forms, so the same field reads the same everywhere (ui-craft, Controls). Each is
 * an example of the expected form, in a shape no real person, phone or document can have.
 */
export const FIELD_EXAMPLES = {
  email: 'name@example.com',
  phone: '+977 98XXXXXXXX',
  oneTimeCode: '123456',
  amount: '25,000',
  personName: 'First and last name',
  nameAsOnPassport: 'As on the passport',
  passportNumber: 'Letters and digits, as printed',
} as const;
