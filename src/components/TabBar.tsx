/**
 * Responsive navigation: a collapsible vertical sidebar on desktop and a
 * compact bottom bar with a secondary-screen menu on small screens.
 */
import { useCallback, useEffect, useId, useRef, type ComponentType } from 'react';
import type { MoreView, TabId } from '../types';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';
import { EmergencyQuickActions } from './EmergencyQuickActions';
import {
  IconBook,
  IconCalendarCheck,
  IconChart,
  IconChat,
  IconHospitalPin,
  IconHands,
  IconHeart,
  IconHelp,
  IconHome,
  IconJournal,
  IconLeaf,
  IconMore,
  IconPanelLeft,
  IconPill,
  IconSliders,
  IconUsers,
} from './icons';

type NavEntry =
  | { tab: TabId; labelKey: StringKey; Icon: ComponentType<{ className?: string }> }
  | {
      view: Exclude<MoreView, null>;
      labelKey: StringKey;
      Icon: ComponentType<{ className?: string }>;
    };

const TABS: { id: TabId; labelKey: StringKey; Icon: ComponentType<{ className?: string }> }[] = [
  { id: 'home', labelKey: 'nav.home', Icon: IconHome },
  { id: 'journal', labelKey: 'nav.notes', Icon: IconJournal },
  { id: 'practice', labelKey: 'nav.practice', Icon: IconLeaf },
  { id: 'learn', labelKey: 'nav.learn', Icon: IconBook },
  { id: 'chat', labelKey: 'nav.chat', Icon: IconChat },
  { id: 'more', labelKey: 'nav.more', Icon: IconMore },
];

const DESKTOP_ENTRIES: NavEntry[] = [
  { tab: 'home', labelKey: 'nav.home', Icon: IconHome },
  { tab: 'journal', labelKey: 'nav.notes', Icon: IconJournal },
  { tab: 'practice', labelKey: 'nav.practice', Icon: IconLeaf },
  { tab: 'learn', labelKey: 'nav.learn', Icon: IconBook },
  { tab: 'chat', labelKey: 'nav.chat', Icon: IconChat },
  { view: 'checkin', labelKey: 'nav.checkin', Icon: IconCalendarCheck },
  { view: 'routine', labelKey: 'nav.routine', Icon: IconPill },
  { view: 'calm-plan', labelKey: 'nav.calmPlan', Icon: IconHeart },
  { view: 'episodes', labelKey: 'nav.episodes', Icon: IconChart },
  { view: 'faith', labelKey: 'nav.faith', Icon: IconHands },
  { view: 'emergency-map', labelKey: 'nav.hospitals', Icon: IconHospitalPin },
  { view: 'settings', labelKey: 'nav.settings', Icon: IconSliders },
];

const MORE_ITEMS: {
  view: Exclude<MoreView, null>;
  labelKey: StringKey;
  Icon: ComponentType<{ className?: string }>;
}[] = [
  { view: 'checkin', labelKey: 'nav.checkin', Icon: IconCalendarCheck },
  { view: 'routine', labelKey: 'nav.routine', Icon: IconPill },
  { view: 'calm-plan', labelKey: 'nav.calmPlan', Icon: IconHeart },
  { view: 'episodes', labelKey: 'nav.episodes', Icon: IconChart },
  { view: 'faith', labelKey: 'nav.faith', Icon: IconHands },
  { view: 'emergency-map', labelKey: 'nav.hospitals', Icon: IconHospitalPin },
  { view: 'settings', labelKey: 'nav.settings', Icon: IconSliders },
];

export default function TabBar({
  tab,
  moreView,
  onTab,
  moreOpen,
  onMoreOpen,
  onMoreSelect,
  navExpanded,
  onNavToggle,
  onPanic,
  onEmergency,
  onCommunity,
  emergencyUid = null,
  emergencySenderName,
  emergencySenderEmail,
  emergencyGetIdToken,
  guest = false,
  compact = false,
}: {
  tab: TabId;
  moreView: MoreView;
  onTab: (t: TabId) => void;
  moreOpen: boolean;
  onMoreOpen: (open: boolean) => void;
  onMoreSelect: (v: Exclude<MoreView, null>) => void;
  navExpanded: boolean;
  onNavToggle: () => void;
  onPanic?: () => void;
  onEmergency?: () => void;
  /** Opens the Community screen (visible in sidebar + More menu). */
  onCommunity?: () => void;
  emergencyUid?: string | null;
  emergencySenderName?: string;
  emergencySenderEmail?: string;
  emergencyGetIdToken?: () => Promise<string | null>;
  /** Guest mode: account-only entries say so in their accessible name. */
  guest?: boolean;
  /** Slimmer phone bar (chat shell) + hidden when the keyboard shrinks
      the viewport, so messages/composer keep the room. */
  compact?: boolean;
}) {
  const { t, tr } = useLanguage();
  const morePanelId = useId();
  // Screens that save to an account; guests see a sign-in prompt there.
  const signInOnly = (entry: NavEntry) =>
    guest &&
    (('tab' in entry && entry.tab === 'journal') ||
      ('view' in entry && entry.view === 'episodes'));
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const moreItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const morePanelRef = useRef<HTMLElement>(null);

  const dismissMore = useCallback(() => {
    onMoreOpen(false);
    moreTrigger.current?.focus();
  }, [onMoreOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const activeIndex = MORE_ITEMS.findIndex((item) => item.view === moreView);
    moreItemRefs.current[activeIndex >= 0 ? activeIndex : 0]?.focus();
    // Only on open: re-running when moreView changes would steal focus
    // back into the menu after a selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moreOpen]);

  const selectMore = useCallback(
    (view: Exclude<MoreView, null>) => {
      onMoreSelect(view);
      moreTrigger.current?.focus();
    },
    [onMoreSelect],
  );

  // The More sheet covers the page with a backdrop, so keep Tab inside
  // it while it is open (Escape / backdrop tap / selecting closes it and
  // returns focus to the trigger).
  useEffect(() => {
    if (!moreOpen) return;
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const panel = morePanelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onTab, true);
    return () => document.removeEventListener('keydown', onTab, true);
  }, [moreOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        dismissMore();
      }
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, [moreOpen, dismissMore]);

  const desktopButton = (entry: NavEntry) => {
    const active = 'tab' in entry ? tab === entry.tab && moreView === null : moreView === entry.view;
    return (
      <button
        key={'tab' in entry ? entry.tab : entry.view}
        onClick={() => 'tab' in entry ? onTab(entry.tab) : onMoreSelect(entry.view)}
        aria-current={active ? 'page' : undefined}
        aria-label={
          signInOnly(entry)
            ? tr(`${t(entry.labelKey)} — sign in to use`, `${t(entry.labelKey)} — ব্যবহার করতে সাইন ইন করুন`)
            : undefined
        }
        title={
          signInOnly(entry)
            ? tr(`${t(entry.labelKey)} — sign in to use`, `${t(entry.labelKey)} — ব্যবহার করতে সাইন ইন করুন`)
            : t(entry.labelKey)
        }
        className={`flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 text-left text-sm font-semibold transition-colors ${
          active
            ? 'bg-glow-500/25 text-mist-50 shadow-sm'
            : 'text-mist-300 hover:bg-night-850 hover:text-mist-50'
        } ${navExpanded ? '' : 'justify-center px-0'}`}
      >
        <entry.Icon className="h-5 w-5 shrink-0" />
        {navExpanded ? <span>{t(entry.labelKey)}</span> : <span className="sr-only">{t(entry.labelKey)}</span>}
      </button>
    );
  };

  return (
    <>
        <div
          hidden={!moreOpen}
          className="fixed inset-0 z-40 bg-mist-50/25 backdrop-blur-[2px] lg:hidden"
          onClick={dismissMore}
        >
          <nav
            ref={morePanelRef}
            id={morePanelId}
            aria-label={tr('More navigation', 'আরও নেভিগেশন')}
            className={`absolute inset-x-3 card-surface rounded-card p-2 ${compact ? 'bottom-[calc(4.1rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(5.5rem+env(safe-area-inset-bottom))]'}`}
            onClick={(event) => event.stopPropagation()}
          >
            {MORE_ITEMS.map((item, index) => {
              const itemActive = moreView === item.view;
              return (
                <button
                  key={item.view}
                  ref={(el) => { moreItemRefs.current[index] = el; }}
                  type="button"
                  onClick={() => selectMore(item.view)}
                  aria-current={itemActive ? 'page' : undefined}
                  aria-label={
                    guest && item.view === 'episodes'
                      ? tr(`${t(item.labelKey)} — sign in to use`, `${t(item.labelKey)} — ব্যবহার করতে সাইন ইন করুন`)
                      : undefined
                  }
                  className={`flex min-h-12 w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-start text-mist-50 ${
                    itemActive ? 'bg-glow-500/20' : 'hover:bg-night-850'
                  }`}
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-glow-400/30 bg-glow-500/20 text-glow-300">
                    <item.Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="block font-medium">{t(item.labelKey)}</span>
                </button>
              );
            })}
            {onCommunity && (
              <button
                type="button"
                onClick={() => { onMoreOpen(false); onCommunity(); }}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-start text-mist-50 hover:bg-night-850"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-glow-400/30 bg-glow-500/20 text-glow-300">
                  <IconUsers className="h-[18px] w-[18px]" />
                </span>
                <span className="block font-medium">{t('nav.community')}</span>
              </button>
            )}
            {onEmergency && (
              <div className="mt-1">
                <EmergencyQuickActions
                  uid={emergencyUid}
                  senderName={emergencySenderName}
                  senderEmail={emergencySenderEmail}
                  getIdToken={emergencyGetIdToken}
                  onMoreOptions={() => { onMoreOpen(false); onEmergency(); }}
                  onAddContact={() => selectMore('settings')}
                />
              </div>
            )}
          </nav>
        </div>

      <aside
        aria-label={tr('Main navigation', 'প্রধান নেভিগেশন')}
        className={`fixed start-4 top-4 bottom-4 z-40 hidden flex-col card-surface rounded-dock p-2 transition-[width] duration-150 ease-calm lg:flex ${
          navExpanded ? 'w-60 xl:w-64' : 'w-[4.5rem]'
        }`}
      >
        <button
          type="button"
          onClick={onNavToggle}
          aria-label={navExpanded ? t('nav.collapse') : t('nav.expand')}
          aria-expanded={navExpanded}
          className={`mb-3 flex h-11 shrink-0 items-center rounded-2xl border border-night-700 text-mist-50 hover:bg-night-850 ${
            navExpanded ? 'justify-between px-3' : 'justify-center'
          }`}
        >
          {navExpanded && (
            <span className="flex min-w-0 items-center gap-2.5">
              <img src="/icon-192.png" alt="" aria-hidden="true" className="h-9 w-9 shrink-0 object-contain" width={36} height={36} />
              <span className="truncate font-display text-base font-semibold text-mist-50">Panic Support</span>
            </span>
          )}
          <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-glow-500/20 text-glow-300"><IconPanelLeft className="h-4.5 w-4.5" /></span>
        </button>
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
          {DESKTOP_ENTRIES.map((entry) => desktopButton(entry))}
          {onCommunity && (
            <button
              type="button"
              onClick={onCommunity}
              title={t('nav.community')}
              className={`flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 text-left text-sm font-semibold text-mist-300 transition-colors hover:bg-night-850 hover:text-mist-50 ${navExpanded ? '' : 'justify-center px-0'}`}
            >
              <IconUsers className="h-5 w-5 shrink-0" />
              {navExpanded ? <span>{t('nav.community')}</span> : <span className="sr-only">{t('nav.community')}</span>}
            </button>
          )}
        </nav>
        {(onPanic || onEmergency) && (
          <div className="mt-2 space-y-1.5 border-t border-night-700 pt-2">
            {onPanic && (
              <button
                type="button"
                onClick={onPanic}
                title={t('nav.calmSpace')}
                className={`flex min-h-11 w-full items-center gap-2.5 rounded-2xl border border-glow-400/40 bg-glow-500/20 px-3 text-start text-xs font-semibold text-glow-300 hover:bg-glow-500/30 ${
                  navExpanded ? '' : 'justify-center px-0'
                }`}
              >
                <IconHelp className="h-4 w-4 shrink-0" />
                {navExpanded ? <span>{t('nav.calmSpace')}</span> : <span className="sr-only">{t('nav.calmSpace')}</span>}
              </button>
            )}
            {onEmergency && (navExpanded ? (
              <EmergencyQuickActions
                uid={emergencyUid}
                senderName={emergencySenderName}
                senderEmail={emergencySenderEmail}
                getIdToken={emergencyGetIdToken}
                onMoreOptions={onEmergency}
                onAddContact={() => onMoreSelect('settings')}
              />
            ) : (
              <button
                type="button"
                onClick={onEmergency}
                title={tr('Emergency — call, message, or 999', 'জরুরি — কল, মেসেজ বা ৯৯৯')}
                aria-label={tr('Emergency — call, message, or 999', 'জরুরি — কল, মেসেজ বা ৯৯৯')}
                className="flex min-h-11 w-full items-center justify-center rounded-2xl border border-rosesoft-300/50 bg-rosesoft-300/25 px-0 text-rosesoft-300 hover:bg-rosesoft-300/35"
              >
                <IconHeart className="h-5 w-5 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </aside>

      <nav
        aria-label={tr('Mobile navigation', 'মোবাইল নেভিগেশন')}
        className={`mobile-tabbar fixed inset-x-3 z-40 lg:hidden ${compact ? 'bottom-2 [@media(max-height:600px)]:hidden' : 'bottom-3'}`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className={`mx-auto max-w-5xl card-surface rounded-dock px-1.5 ${compact ? 'py-0' : 'py-1.5'}`}>
          <div className="grid grid-cols-6">
            {TABS.map((item) => {
              const active = item.id === 'more'
                ? moreOpen || tab === 'more'
                : tab === item.id && moreView === null && !moreOpen;
              return (
                <button
                  key={item.id}
                  aria-label={
                    guest && item.id === 'journal'
                      ? tr(`${t(item.labelKey)} — sign in to use`, `${t(item.labelKey)} — ব্যবহার করতে সাইন ইন করুন`)
                      : undefined
                  }
                  ref={item.id === 'more' ? moreTrigger : undefined}
                  onClick={() => item.id === 'more' ? (moreOpen ? dismissMore() : onMoreOpen(true)) : onTab(item.id)}
                  aria-current={active && (item.id !== 'more' || moreView !== null) ? 'page' : undefined}
                  aria-expanded={item.id === 'more' ? moreOpen : undefined}
                  aria-controls={item.id === 'more' ? morePanelId : undefined}
                  className={`relative flex min-h-11 min-w-0 flex-col items-center px-0 text-xs font-medium leading-tight ${compact ? 'gap-0 py-0.5' : 'gap-1 py-2'} ${
                    active ? 'text-mist-50' : 'text-mist-300 hover:text-mist-50'
                  }`}
                >
                  {active && <span className="absolute inset-x-1.5 top-1 bottom-1 rounded-2xl border border-glow-400/40 bg-glow-500/25" />}
                  <item.Icon className="relative h-[18px] w-[18px]" />
                  <span className="relative max-w-full truncate whitespace-nowrap">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </>
  );
}
