/**
 * Counts words the way a reader would: runs of characters separated by whitespace.
 * Works for Nepali in Devanagari, where words are also separated by spaces.
 *
 * @param text - the answer as typed; it never leaves the browser
 * @returns the number of words
 */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  return trimmed.split(/\s+/u).length;
}
