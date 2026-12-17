import { useEffect, useState } from 'react';

const MINUTE = 60_000;

// The current time in ms, refreshed every minute, so components can show
// live times ("done by 3:40 PM") without reading the clock during render.
export function useNow(intervalMs = MINUTE): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
