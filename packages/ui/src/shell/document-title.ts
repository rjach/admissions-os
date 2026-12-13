/** Separates the parts of a browser tab title, most specific first: "Documents · Student · Admissions OS". */
const TITLE_SEPARATOR = ' · ';

/**
 * The `head` a route returns so the browser tab names the screen. Each part is a screen or record type, never a
 * record's own value: a page title reaches browser history, tab sync and screenshots, so it must not carry a
 * student's name or any other personal data (personal-data.md).
 *
 * @param parts - Screen name first, then any parent screens, then the app name
 * @returns The route head with one title
 */
export function documentTitle(...parts: string[]): { meta: { title: string }[] } {
  return { meta: [{ title: parts.join(TITLE_SEPARATOR) }] };
}
