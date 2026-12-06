/** The most digits a key keeps. Long enough for a national mobile number. */
const PHONE_KEY_DIGITS = 10;
const NON_DIGITS = /\D/g;

/**
 * The form of a phone number used to match duplicates and to search: digits
 * only, and at most the last ten, so `+977 98...` and `98...` give the same key.
 * Two numbers in different countries with the same last ten digits would
 * collide; within one consultancy that is accepted as unlikely.
 *
 * @param phone - As typed
 * @returns The key, never empty for a number that passed PhoneSchema
 */
export function phoneKey(phone: string): string {
  return phone.replace(NON_DIGITS, '').slice(-PHONE_KEY_DIGITS);
}
