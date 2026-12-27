import { documentTitle } from '@aos/ui';
import { t, type PlainKey } from '@/i18n/t';

/**
 * The route `head` naming a portal page in the browser tab: "Documents · Student portal". The page name comes
 * from the catalog like every other word, and never carries the student's own details: the tab title shows on
 * a shared phone's lock screen and in its history.
 *
 * @param page - The catalog key of the page's name
 * @returns The route head with one title
 */
export function pageHead(page: PlainKey) {
  return documentTitle(t(page), t('app.name'));
}
