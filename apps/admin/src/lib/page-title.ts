import { documentTitle } from '@aos/ui';

/** The admin portal's name, last in every browser tab title, so it is never mistaken for a consultancy's app. */
const ADMIN_TITLE = ['Admin', 'Admissions OS'];

/**
 * The route `head` naming an admin screen in the browser tab: "Tenants" becomes "Tenants · Admin · Admissions OS".
 * Name the screen or record type only, never a record's own value.
 *
 * @param parts - Screen name first, then any parent screens
 * @returns The route head with one title
 */
export function pageHead(...parts: string[]) {
  return documentTitle(...parts, ...ADMIN_TITLE);
}
