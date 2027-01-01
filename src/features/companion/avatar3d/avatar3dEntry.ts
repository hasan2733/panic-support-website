/**
 * avatar3dEntry — pure 3D-entry state logic shared by Avatar3D and
 * the coordinator's UI chip/status line.
 *
 * The live defect this fixes: 3D was default-off behind a buried
 * toggle, silent low-data/offline gates flipped the label to "on"
 * while the picture never changed, a 2.5 MB model download showed no
 * loading state, and a first-load failure latched with the reason
 * hidden inside Controls. Every entry outcome is now a named status
 * with EN/BN text the chip can show in place, plus a retry path.
 */
import type { CompanionLang } from '../companionTypes';

export type Avatar3DStatus =
  | 'off' // user has not opted into 3D (picture mode)
  | 'loading' // model downloading / parsing / first frame pending
  | 'ready' // 3D rendering
  | 'error' // load/render failed; retry offered, picture shown
  | 'blocked-low-data' // opted in, but Low data gate keeps picture
  | 'blocked-offline'; // opted in, but offline gate keeps picture

export interface Avatar3DGateInput {
  /** User opted into 3D (pref on / enable3D / explicit modelUrl). */
  enabled: boolean;
  lowData?: boolean;
  offline?: boolean;
}

/**
 * Gate decision before any load attempt. Low data wins over offline
 * in the message because it is the gate the user can lift in-app.
 */
export function avatar3dGate(
  input: Avatar3DGateInput,
): 'off' | 'blocked-low-data' | 'blocked-offline' | 'load' {
  if (!input.enabled) return 'off';
  if (input.lowData) return 'blocked-low-data';
  if (input.offline) return 'blocked-offline';
  return 'load';
}

/** Short status text for the stage chip / Controls status line. */
export function avatar3dStatusText(
  status: Avatar3DStatus,
  language: CompanionLang,
  loadFraction?: number | null,
): string {
  const bn = language === 'bn';
  switch (status) {
    case 'loading': {
      const pct =
        loadFraction != null && Number.isFinite(loadFraction)
          ? ` ${Math.round(Math.min(1, Math.max(0, loadFraction)) * 100)}%`
          : '';
      return bn ? `3D লোড হচ্ছে…${pct}` : `Loading 3D…${pct}`;
    }
    case 'ready':
      return bn ? '3D চালু' : '3D on';
    case 'error':
      return bn
        ? '3D চলেনি — ছবি দেখানো হচ্ছে'
        : '3D could not start — showing the picture';
    case 'blocked-low-data':
      return bn
        ? '3D বন্ধ — কম ডেটা চালু আছে, তাই ছবি'
        : '3D paused — Low data is on, showing the picture';
    case 'blocked-offline':
      return bn
        ? '3D বন্ধ — অফলাইন, তাই ছবি'
        : '3D paused — offline, showing the picture';
    default:
      return bn ? 'ছবি (2.5D)' : 'Picture (2.5D)';
  }
}

/** Retry button label (error state). */
export function avatar3dRetryLabel(language: CompanionLang): string {
  return language === 'bn' ? 'আবার চেষ্টা করুন' : 'Try 3D again';
}

/**
 * Automatic retry policy: exactly one silent retry after a short
 * pause. The reproduced first-load failure (Joya first switch stayed
 * 2D, manual off→on worked) is a transient race/cache miss, so one
 * automatic retry heals it without the user hunting for a toggle;
 * a second failure is real and waits for the user's retry tap
 * (no download loop on metered data).
 */
export const AVATAR3D_AUTO_RETRY_DELAY_MS = 900;
export function shouldAutoRetry3D(failuresSoFar: number): boolean {
  return failuresSoFar < 1;
}

/** Model fetch must not hang forever on a stalled connection. */
export const AVATAR3D_LOAD_TIMEOUT_MS = 20_000;
