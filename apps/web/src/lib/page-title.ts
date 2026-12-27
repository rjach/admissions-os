import { documentTitle } from '@aos/ui';

/** The staff app's name, last in every browser tab title. */
export const APP_TITLE = 'Admissions OS';

/**
 * The route `head` naming a staff screen in the browser tab: "Settings" becomes "Settings · Admissions OS".
 * Name the screen or record type only, never a record's own value (no student or lead names).
 *
 * @param parts - Screen name first, then any parent screens
 * @returns The route head with one title
 */
export function pageHead(...parts: string[]) {
  return documentTitle(...parts, APP_TITLE);
}
