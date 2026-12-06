/**
 * For data a screen would like ready but does not wait for, such as names
 * beside IDs. A failure here is ignored: the screen's own query asks again
 * and shows its error state if it fails there too.
 */
export function ignorePrefetchFailure(): void {
  // Nothing to do: see above.
}
