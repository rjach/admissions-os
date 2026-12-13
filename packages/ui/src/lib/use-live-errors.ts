import { useState } from 'react';

/** Nothing to show: no message, `false`, or an object whose values are all empty. */
function isEmpty(value: unknown): boolean {
  if (!value) return true;
  if (typeof value !== 'object') return false;
  return Object.values(value).every(isEmpty);
}

function sameValues(left: readonly unknown[], right: readonly unknown[]): boolean {
  return (
    left.length === right.length && left.every((value, index) => Object.is(value, right[index]))
  );
}

interface Shown<T> {
  attempted: boolean;
  /** Errors set by hand (a server refusal, a check the validator cannot repeat), kept until a value changes. */
  pinned: T | null;
  pinnedFor: readonly unknown[];
}

/**
 * A form's field errors that follow what the person types (founder, 13 December 2026).
 * Nothing shows before the first submit. From then on the errors are worked out
 * again on every render, so a message disappears the moment its field is fixed
 * and comes back if the field is emptied. Use it in place of `useState` for errors:
 * the setter is called where the form used to set them.
 *
 * @param empty - What "no errors" looks like for this form, such as `{}` or `undefined`
 * @param validate - The form's checks on its current values; called during render
 * @param values - Every value the form edits. Errors set by hand are dropped when one changes
 * @returns The errors to show, and the setter: pass the result of a check to show it,
 *   `empty` to hide everything again
 */
export function useLiveErrors<T>(
  empty: T,
  validate: () => T,
  values: readonly unknown[],
): [T, (next: T) => void] {
  const [shown, setShown] = useState<Shown<T>>({ attempted: false, pinned: null, pinnedFor: [] });
  const live = shown.attempted ? validate() : empty;
  const pinned = shown.pinned !== null && sameValues(shown.pinnedFor, values) ? shown.pinned : null;
  const errors = pinned === null ? live : merge(pinned, live);

  function set(next: T) {
    if (isEmpty(next)) {
      setShown({ attempted: false, pinned: null, pinnedFor: [] });
      return;
    }
    setShown({ attempted: true, pinned: next, pinnedFor: values });
  }

  return [errors, set];
}

/** The live checks win; a hand-set message fills only what they leave empty. */
function merge<T>(pinned: T, live: T): T {
  if (typeof pinned !== 'object' || pinned === null || typeof live !== 'object' || live === null) {
    return isEmpty(live) ? pinned : live;
  }
  const merged: Record<string, unknown> = { ...(pinned as Record<string, unknown>) };
  for (const [key, value] of Object.entries(live)) {
    if (!isEmpty(value)) merged[key] = value;
  }
  return merged as T;
}
