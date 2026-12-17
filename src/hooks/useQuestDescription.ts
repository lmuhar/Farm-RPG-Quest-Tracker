import { useEffect, useState } from 'react';
import { createDescriptionLoader } from '../questDescriptions';

// One loader for the whole app: the descriptions chunk is requested the first
// time any quest card is expanded and reused after that.
const loader = createDescriptionLoader(() => import('virtual:quest-descriptions').then((m) => m.default));

// The quest's description once loaded: undefined while loading, '' if it has
// none or the descriptions couldn't load. Nothing loads until `enabled`.
export function useQuestDescription(id: string, enabled: boolean): string | undefined {
  const [ready, setReady] = useState(() => loader.isLoaded());
  useEffect(() => {
    if (!enabled || ready) return;
    let live = true;
    loader.load().then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [enabled, ready]);
  return ready ? (loader.get(id) ?? '') : undefined;
}
