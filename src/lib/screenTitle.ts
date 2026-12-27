/**
 * Browser tab titles per screen (#185). The dashboard keeps the base title
 * from index.html; every other screen is shown as `<Screen> · Panic Support`.
 */
import type { StringKey } from '../i18n/LanguageContext';
import type { MoreView, TabId } from '../types';

export const TITLE_SUFFIX = 'Panic Support';

const TAB_KEYS: Record<TabId, StringKey | null> = {
  home: null,
  journal: 'nav.notes',
  practice: 'nav.practice',
  learn: 'nav.learn',
  chat: 'nav.chat',
  more: 'nav.more',
};

const MORE_KEYS: Record<Exclude<MoreView, null>, StringKey> = {
  checkin: 'nav.checkin',
  routine: 'nav.routine',
  episodes: 'nav.episodes',
  faith: 'nav.faith',
  settings: 'nav.settings',
  'emergency-map': 'nav.hospitals',
  'calm-plan': 'nav.calmPlan',
};

export interface ScreenState {
  about: boolean;
  panic: boolean;
  tab: TabId;
  moreView: MoreView;
}

/** i18n key of the screen that is showing, or null for the dashboard. */
export function screenTitleKey({ about, panic, tab, moreView }: ScreenState): StringKey | null {
  if (about) return 'title.about';
  if (panic) return 'title.panic';
  if (moreView) return MORE_KEYS[moreView];
  return TAB_KEYS[tab];
}

/** The full tab title: the base title for the dashboard, otherwise `<name> · Panic Support`. */
export function formatDocumentTitle(screenName: string | null, baseTitle: string): string {
  return screenName ? `${screenName} · ${TITLE_SUFFIX}` : baseTitle;
}
