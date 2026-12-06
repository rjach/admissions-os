/**
 * Adds the set values of a filter object to a path as a query string. Only
 * IDs and codes go here: search text and other personal data travel in a
 * request body, never a URL (personal-data.md).
 *
 * @param path - Path under /api, such as `/leads`
 * @param params - Values to add; undefined and null are left out
 * @returns The path with its query string, or the bare path when nothing is set
 */
export function withQuery(
  path: string,
  params: Record<string, string | number | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

/** Puts an ID into a path segment. IDs are hex, but encoding costs nothing and closes a door. */
export function segment(id: string): string {
  return encodeURIComponent(id);
}
