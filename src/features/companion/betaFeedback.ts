/**
 * Beta feedback invite timing (beta-entry TIMING-RULES). Pure guard:
 * never in crisis/medical/guide, never same session as crisis,
 * >=2 sessions, >=24h since first open, max 1/7 days, max 3 total,
 * never-ask-again permanent. No chat/journal/audio collected.
 */
export interface BetaInviteState {
  sessions: number;
  firstOpenAt: number;
  invitesShown: number;
  lastInviteAt: number | null;
  neverAsk: boolean;
}
export function mayShowBetaInvite(
  state: BetaInviteState,
  ctx: {
    now: number;
    crisisThisSession: boolean;
    crisisWithin24h: boolean;
    guideActive: boolean;
    speaking: boolean;
    listening: boolean;
    keyboardOpen: boolean;
  },
): boolean {
  if (state.neverAsk) return false;
  if (ctx.crisisThisSession || ctx.crisisWithin24h || ctx.guideActive)
    return false;
  if (ctx.speaking || ctx.listening || ctx.keyboardOpen) return false;
  if (state.sessions < 2) return false;
  if (ctx.now - state.firstOpenAt < 24 * 3600_000) return false;
  if (state.invitesShown >= 3) return false;
  if (
    state.lastInviteAt !== null &&
    ctx.now - state.lastInviteAt < 7 * 24 * 3600_000
  )
    return false;
  return true;
}
export const BETA_FEEDBACK_COPY = {
  en: {
    title: 'How was that?',
    body: 'Your feedback helps improve Joya and Joy. It takes about a minute, and nothing you typed or said is collected.',
    give: 'Give feedback',
    later: 'Later',
    never: 'Never ask again',
  },
  bn: {
    title: 'কেমন লাগল আপনার?',
    body: 'আপনার মতামত জয়া ও জয়কে আরও ভালো করতে সাহায্য করবে। সময় লাগবে প্রায় এক মিনিট, আর আপনি যা লিখেছেন বা বলেছেন তার কিছুই সংগ্রহ করা হয় না।',
    give: 'মতামত দিন',
    later: 'পরে',
    never: 'আর কখনো জিজ্ঞেস করবেন না',
  },
} as const;
