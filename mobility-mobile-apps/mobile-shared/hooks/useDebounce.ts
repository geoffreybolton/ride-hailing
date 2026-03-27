import { useEffect, useState } from 'react';

/**
 * React hook that returns a debounced version of `value`.
 *
 * The returned value only updates after `delay` milliseconds without changes.
 */
export function useDebounce<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}
