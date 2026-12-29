/**
 * Worry Balloon: write a worry, watch it float away.
 *
 * The worry text is local component state only — never persisted,
 * sent, or passed to the session recorder; a release reports only a
 * count to the parent (#345). The opt-in "Hide my words" toggle
 * (#505) floats a neutral cloud instead of the text and masks the
 * input, for use with other people nearby; turning it on also hides
 * balloons already floating. With prefers-reduced-motion the
 * balloon gently fades in place instead
 * of drifting upward (see .worry-balloon in index.css).
 */
import { useRef, useState } from 'react';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';
import { CrisisTextBanner, Switch } from './ui';

interface Balloon {
  id: number;
  text: string;
}

/** Longer than the slowest (reduced-motion) animation, so it only cleans up stragglers. */
const BALLOON_LIFETIME_MS = 8000;

const PRESETS: StringKey[] = [
  'worry.preset1',
  'worry.preset2',
  'worry.preset3',
  'worry.preset4',
];

export default function WorryBalloon({
  onSessionComplete,
}: {
  /** Called once per released balloon with the release count only. */
  onSessionComplete?: (count: number) => void;
} = {}) {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const [balloons, setBalloons] = useState<Balloon[]>([]);
  const [announce, setAnnounce] = useState('');
  const [hideWords, setHideWords] = useState(false);
  const nextId = useRef(1);
  const releasesRef = useRef(0);

  const remove = (id: number) =>
    setBalloons((list) => list.filter((b) => b.id !== id));

  const release = () => {
    const worry = text.trim();
    if (!worry) return;
    const id = nextId.current++;
    setBalloons((list) => [...list, { id, text: worry }]);
    // Fallback in case the animation never fires `animationend` (e.g. hidden tab).
    window.setTimeout(() => remove(id), BALLOON_LIFETIME_MS);
    setText('');
    releasesRef.current += 1;
    onSessionComplete?.(releasesRef.current);
    setAnnounce(t('worry.floating'));
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-mist-300">{t('worry.intro')}</p>

      <div className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-night-700 px-4 py-2">
        <span className="min-w-0">
          <span
            id="worry-hide-words-label"
            className="block text-sm font-semibold text-mist-50"
          >
            {t('worry.hideWords')}
          </span>
          <span className="block text-xs leading-snug text-mist-400">
            {t('worry.hideWordsHint')}
          </span>
        </span>
        <Switch
          checked={hideWords}
          onChange={setHideWords}
          labelledBy="worry-hide-words-label"
        />
      </div>

      <div
        className="relative h-64 overflow-hidden rounded-2xl border border-night-700 bg-night-950/60"
        role="group"
        aria-label={t('worry.skyLabel')}
      >
        {balloons.map((b, i) => (
          <div
            key={b.id}
            className="worry-balloon absolute bottom-3 max-w-[70%] rounded-2xl border border-glow-400/50 bg-glow-500/25 px-4 py-2 text-sm text-mist-50"
            style={{ left: `${10 + ((i * 23) % 50)}%` }}
            onAnimationEnd={() => remove(b.id)}
          >
            {hideWords ? (
              <span aria-hidden="true" className="text-base leading-none">
                ☁
              </span>
            ) : (
              b.text
            )}
          </div>
        ))}
      </div>

      <label className="block text-xs font-medium text-mist-300" htmlFor="worry-input">
        {t('worry.inputLabel')}
      </label>
      <input
        id="worry-input"
        type={hideWords ? 'password' : 'text'}
        value={text}
        maxLength={140}
        autoComplete="off"
        placeholder={t('worry.placeholder')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') release();
        }}
      />

      <div className="flex flex-wrap gap-2" role="group" aria-label={t('worry.presetsLabel')}>
        {PRESETS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setText(t(key))}
            className="min-h-11 rounded-full border border-night-700 px-3 text-xs font-medium text-mist-300 hover:text-mist-50"
          >
            {t(key)}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={release}
        disabled={!text.trim()}
        className="min-h-11 rounded-2xl bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300 disabled:opacity-50"
      >
        {t('worry.float')}
      </button>

      <CrisisTextBanner text={[text, ...balloons.map((b) => b.text)]} />
      <p className="text-xs text-mist-500">{t('worry.privacy')}</p>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
