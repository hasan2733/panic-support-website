/**
 * Interactive calming & grounding games for panic waves, anxiety, and overwhelm.
 *
 * Thin tab shell (#347): each game lives in its own file under
 * components/games/ (CalmRipples, BreathOrb, MemoryMatch, ZenGrid,
 * CalmDot, ColourMatch, CountBack) plus OneMinuteReset, SoundGarden
 * and WorryBalloon. The shell owns only tab state, the shared
 * calm-audio engine helpers (lib/calmAudio, #346) with one persisted
 * mute/volume preference, and session reporting. Games own their
 * state/timers, cleaned up on tab switch/unmount. Copy is EN/BN
 * throughout (tr pairs, as before the split); animations respect
 * prefers-reduced-motion; no fail states.
 */
import { useRef, useState } from 'react';
import { Card } from './ui';
import WorryBalloon from './WorryBalloon';
import SoundGarden from './SoundGarden';
import OneMinuteReset from './OneMinuteReset';
import CalmRipples from './games/CalmRipples';
import BreathOrb from './games/BreathOrb';
import MemoryMatch from './games/MemoryMatch';
import ZenGrid from './games/ZenGrid';
import CalmDot from './games/CalmDot';
import ColourMatch from './games/ColourMatch';
import CountBack from './games/CountBack';
import { useLanguage } from '../i18n/LanguageContext';
import { useCalmAudio, useCalmSoundPreference } from '../lib/calmAudio';
import {
  GAME_SESSION_THRESHOLDS,
  type GameSessionId,
} from '../lib/gameSessions';
import type { CalmGameSessionResult } from '../lib/calmGames';

export type { CalmGameSessionResult };


export type CalmGamesTab =
  | 'reset'
  | 'ripples'
  | 'breath'
  | 'match'
  | 'grid'
  | 'garden'
  | 'worry'
  | 'dot'
  | 'colour'
  | 'countback';

type GameTab = CalmGamesTab;


export default function CalmGames({
  compact = false,
  initialTab = 'ripples',
  onSessionComplete,
}: {
  compact?: boolean;
  /** Game shown on mount, e.g. 'dot' when launched from chat/panic. */
  initialTab?: CalmGamesTab;
  /** Called once per meaningful completion/engagement of any calm game. */
  onSessionComplete?: (result: CalmGameSessionResult) => void;
}) {
  const { t, tr } = useLanguage();
  const reportGame = (
    game: Exclude<GameSessionId, 'drama'>,
    actions: number,
    roundsCompleted = 1,
  ) => onSessionComplete?.({ game, roundsCompleted, actions });
  const [tab, setTab] = useState<GameTab>(initialTab);
  // One shared, persisted sound preference for every game (#346):
  // muting here mutes Sound Garden too, and survives reload.
  const { muted, setMuted } = useCalmSoundPreference();
  const soundOn = !muted;
  const { playTone, playChord } = useCalmAudio();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const GAME_TABS = [
    'reset', 'ripples', 'breath', 'match', 'grid',
    'garden', 'worry', 'dot', 'colour', 'countback',
  ] as const;
  const onTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (index + 1) % GAME_TABS.length;
    else if (e.key === 'ArrowLeft')
      next = (index - 1 + GAME_TABS.length) % GAME_TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = GAME_TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    setTab(GAME_TABS[next]);
    tabRefs.current[next]?.focus();
  };

  return (
    <Card className={compact ? '!p-4' : ''}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-mist-50">{tr('Interactive calm games', 'ইন্টারঅ্যাক্টিভ মন শান্ত করার খেলা')}</h3>
          <p className="mt-0.5 text-xs text-mist-500">
            {tr('Gentle sensory grounding with soft chimes — no timers, no fail states.', 'নরম ঘণ্টার শব্দে হালকা ইন্দ্রিয়-ভিত্তিক গ্রাউন্ডিং — কোনো টাইমার নেই, ব্যর্থ হওয়ারও কিছু নেই।')}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={soundOn}
          onClick={() => setMuted(!muted)}
          className={`min-h-11 min-w-11 rounded-full border px-3 text-xs font-semibold transition-colors ${
            soundOn
              ? 'border-glow-400 bg-glow-500/20 text-glow-300'
              : 'border-night-700 text-mist-500 hover:text-mist-100'
          }`}
        >
          {soundOn ? tr('Sound on', 'শব্দ চালু') : tr('Sound muted', 'শব্দ বন্ধ')}
        </button>
      </div>

      <button
        type="button"
        onClick={() => setTab('reset')}
        className="mb-4 flex min-h-16 w-full flex-col items-center justify-center rounded-3xl bg-glow-400 px-4 py-3 text-on-accent transition-colors hover:bg-glow-300"
      >
        <span className="text-base font-bold">{t('games.calmNow')}</span>
        <span className="text-xs font-medium opacity-80">{t('games.calmNowHint')}</span>
      </button>

      {/* Mode Tabs */}
      <div
        className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-5"
        role="tablist"
        aria-label={tr('Choose a calming game', 'মন শান্ত করার একটি খেলা বেছে নিন')}
      >
        {(
          [
            { id: 'reset', label: t('reset.tab') },
            { id: 'ripples', label: tr('Calm ripples', 'শান্ত ঢেউ') },
            { id: 'breath', label: tr('Breath orb', 'শ্বাসের গোলক') },
            { id: 'match', label: tr('Memory match', 'স্মৃতি মেলানো') },
            { id: 'grid', label: tr('Zen grid', 'জেন গ্রিড') },
            { id: 'garden', label: t('garden.tab') },
            { id: 'worry', label: t('worry.tab') },
            { id: 'dot', label: tr('Calm dot', 'শান্ত বিন্দু') },
            { id: 'colour', label: tr('Color match', 'রঙ মেলানো') },
            { id: 'countback', label: tr('Count back', 'উল্টো গোনা') },
          ] as const
        ).map((item, index) => (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            id={`calm-games-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`calm-games-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
            className={`min-h-11 min-w-11 rounded-2xl border px-2 text-xs font-semibold leading-tight transition-colors ${
              tab === item.id
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 bg-night-950/40 text-mist-500 hover:text-mist-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'reset' && (
        <div role="tabpanel" id="calm-games-panel-reset" aria-labelledby="calm-games-tab-reset">
          <OneMinuteReset onSessionComplete={(count) => reportGame('reset', count)} />
        </div>
      )}
      {tab === 'garden' && (
        <div role="tabpanel" id="calm-games-panel-garden" aria-labelledby="calm-games-tab-garden">
          <SoundGarden onSessionComplete={(count) => reportGame('garden', count, count / GAME_SESSION_THRESHOLDS.garden)} />
        </div>
      )}

      {/* GAME 1: Calm Ripples */}
      {tab === 'ripples' && (
        <CalmRipples playTone={playTone} playChord={playChord} reportGame={reportGame} />
      )}
      {tab === 'breath' && (
        <BreathOrb playTone={playTone} playChord={playChord} reportGame={reportGame} onSessionComplete={onSessionComplete} />
      )}
      {tab === 'match' && (
        <MemoryMatch playTone={playTone} playChord={playChord} reportGame={reportGame} onSessionComplete={onSessionComplete} />
      )}
      {tab === 'worry' && (
        <div role="tabpanel" id="calm-games-panel-worry" aria-labelledby="calm-games-tab-worry">
          <WorryBalloon onSessionComplete={(count) => reportGame('worry', count, count)} />
        </div>
      )}
      {tab === 'grid' && (
        <ZenGrid playTone={playTone} playChord={playChord} reportGame={reportGame} />
      )}
      {tab === 'dot' && (
        <CalmDot playTone={playTone} playChord={playChord} reportGame={reportGame} onSessionComplete={onSessionComplete} />
      )}
      {tab === 'colour' && (
        <ColourMatch playTone={playTone} playChord={playChord} reportGame={reportGame} onSessionComplete={onSessionComplete} />
      )}
      {tab === 'countback' && (
        <CountBack playTone={playTone} playChord={playChord} reportGame={reportGame} onSessionComplete={onSessionComplete} />
      )}
    </Card>
  );
}
