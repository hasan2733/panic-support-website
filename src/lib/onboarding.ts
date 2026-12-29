/**
 * First-run onboarding (#202): shown once per device, replayable
 * from Settings. Device-local only — no account needed, nothing
 * leaves the device. The flag is registered in dataStores
 * (LOCAL_STORES) so export/wipe cover it like appearance/language.
 */
export const ONBOARDING_SEEN_KEY = 'psw_onboarding_seen_v1';
export const ONBOARDING_COPING_TOOL_KEY = 'psw_onboarding_coping_tool_v1';
/** Settings dispatches this to replay onboarding over the shell. */
export const ONBOARDING_REPLAY_EVENT = 'psw-onboarding-replay';

export type OnboardingCopingTool = 'breathing' | 'grounding' | 'games';

export const ONBOARDING_COPING_TOOLS: readonly OnboardingCopingTool[] = [
  'breathing',
  'grounding',
  'games',
];

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasSeenOnboarding(): boolean {
  try {
    return storage()?.getItem(ONBOARDING_SEEN_KEY) === '1';
  } catch {
    // Storage unavailable (private mode): do not trap the user in
    // an intro that can never be marked seen.
    return true;
  }
}

export function markOnboardingSeen(): void {
  try {
    storage()?.setItem(ONBOARDING_SEEN_KEY, '1');
  } catch {
    /* private mode: onboarding simply may show again next load */
  }
}

/**
 * Existing users must not suddenly get a first-run intro when this
 * ships: any prior device signal (guest choice, language, or
 * appearance already picked) counts as "not new here".
 */
export function isNewToDevice(): boolean {
  if (hasSeenOnboarding()) return false;
  try {
    const store = storage();
    if (!store) return false;
    return (
      store.getItem('psw_guest_mode') === null &&
      store.getItem('psw_language') === null &&
      store.getItem('psw_appearance') === null
    );
  } catch {
    return false;
  }
}

export function readOnboardingCopingTool(): OnboardingCopingTool | null {
  try {
    const value = storage()?.getItem(ONBOARDING_COPING_TOOL_KEY);
    return (ONBOARDING_COPING_TOOLS as readonly string[]).includes(
      value ?? '',
    )
      ? (value as OnboardingCopingTool)
      : null;
  } catch {
    return null;
  }
}

export function writeOnboardingCopingTool(
  tool: OnboardingCopingTool,
): void {
  try {
    storage()?.setItem(ONBOARDING_COPING_TOOL_KEY, tool);
  } catch {
    /* private mode: choice applies for this session only */
  }
}

export function requestOnboardingReplay(): void {
  window.dispatchEvent(new Event(ONBOARDING_REPLAY_EVENT));
}
