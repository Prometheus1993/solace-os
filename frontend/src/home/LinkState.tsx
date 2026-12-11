import { DeskFallback } from './DeskFallback.tsx';

/** Home while there is no dashboard yet: the same box as the desk's loading placeholder, so the swap is invisible. */
export function LinkState({ offline, usingVps }: { offline: boolean; usingVps?: boolean }) {
  return offline
    ? <DeskFallback><p>{usingVps
      ? 'Solace VPS unreachable. Connect Tailscale. This page retries every 30 seconds.'
      : 'Server offline. Start it with npm run server. This page retries every 30 seconds.'}</p></DeskFallback>
    : <DeskFallback />;
}
