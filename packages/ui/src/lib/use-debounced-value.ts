import { useEffect, useState } from 'react';

const DEFAULT_DELAY_MS = 250;

/**
 * The value, once it has stopped changing for a moment. For search boxes, so
 * a request goes out when the person pauses, not on every key.
 */
export function useDebouncedValue<Value>(value: Value, delayMs = DEFAULT_DELAY_MS): Value {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
