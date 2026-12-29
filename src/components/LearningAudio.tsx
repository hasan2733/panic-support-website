/**
 * LearningAudio — listen to a Learning article/book chapter by chapter.
 * Bangla paragraphs play pre-generated Bangla MP3s (public/audio/bn/),
 * so they work on any device; English text uses the browser's free
 * SpeechSynthesis, which is also the fallback if an MP3 cannot load.
 * No autoplay, no user text leaves the device.
 *
 * The parent highlights the paragraph being read (onCurrentChange) and
 * can start playback from a tapped paragraph/section through the ref.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReaderDocument, ReaderLang } from '../data/learning';
import {
  AUDIO_RATES,
  buildAudioQueue,
  findChunkIndex,
  voiceForChunk,
} from '../lib/learningAudio';
import { useLanguage } from '../i18n/LanguageContext';
import {
  bnLearningAudioSrc,
  primeAudioElement,
  resolveBnAudioSrc,
} from '../data/bnAudio';
import { Card } from './ui';
import { IconHeadphones } from './icons';

export interface LearningAudioHandle {
  startAt: (sectionId: string, paragraphIndex: number) => void;
  stop: () => void;
}

type Status = 'idle' | 'playing' | 'paused';

/** Slow-start threshold: after this long without `playing`, offer retry (#452). */
export const AUDIO_STALL_MS = 6000;

const LearningAudio = forwardRef<
  LearningAudioHandle,
  {
    doc: ReaderDocument;
    readerLang: ReaderLang;
    /** `${sectionId}:${lang}:${paragraphIndex}` being read, or null. */
    onCurrentChange: (key: string | null) => void;
  }
>(function LearningAudio({ doc, readerLang, onCurrentChange }, ref) {
  const { tr } = useLanguage();
  const supported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const queue = useMemo(
    () => buildAudioQueue(doc, readerLang),
    [doc, readerLang],
  );
  const [status, setStatus] = useState<Status>('idle');
  const [index, setIndex] = useState(0);
  const [rate, setRate] = useState(0.95);
  const [notice, setNotice] = useState('');
  /** MP3 loading/stalling on a slow connection (#452). */
  const [buffering, setBuffering] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  // Bumped on stop/restart so callbacks from a cancelled utterance
  // cannot advance a newer playback.
  const generationRef = useRef(0);
  // The parent passes an inline onCurrentChange and re-renders with a
  // new identity on every chunk (highlight state). Keep it in a ref so
  // playback callbacks/effects stay stable — depending on the prop
  // directly made the stop-effect cleanup cancel speech right after
  // each chapter title started.
  const onCurrentChangeRef = useRef(onCurrentChange);
  onCurrentChangeRef.current = onCurrentChange;
  const notifyCurrent = useCallback((key: string | null) => {
    onCurrentChangeRef.current(key);
  }, []);
  const audioRef = useRef<HTMLAudioElement>(null);
  const modeRef = useRef<'mp3' | 'tts'>('tts');
  const stateRef = useRef({ status, index, rate, queue });
  stateRef.current = { status, index, rate, queue };

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const load = () => setVoices(synth.getVoices());
    load();
    synth.addEventListener?.('voiceschanged', load);
    return () => synth.removeEventListener?.('voiceschanged', load);
  }, [supported]);

  const stop = useCallback(() => {
    generationRef.current += 1;
    audioRef.current?.pause();
    if (supported && 'speechSynthesis' in window)
      window.speechSynthesis.cancel();
    setStatus('idle');
    setBuffering(false);
    setStalled(false);
    notifyCurrent(null);
  }, [supported, notifyCurrent]);

  // Stop on unmount, document change and reading-language switch.
  useEffect(() => stop, [stop, doc.id, readerLang]);

  const speakFrom = useCallback(
    (startIndex: number) => {
      if (queue.length === 0) return;
      const generation = ++generationRef.current;
      audioRef.current?.pause();
      if (supported) window.speechSynthesis.cancel();
      setNotice('');
      setBuffering(false);
      setStalled(false);
      const speakChunk = (i: number) => {
        if (generation !== generationRef.current) return;
        if (i >= queue.length) {
          setStatus('idle');
          setIndex(0);
          notifyCurrent(null);
          return;
        }
        const chunk = queue[i];
        // Bangla paragraph: pre-generated MP3 (works without a device
        // Bangla voice). Plays the whole paragraph, then advances past
        // its sentence chunks.
        if (chunk.lang === 'bn' && audioRef.current && !doc.id.startsWith('article:')) {
          modeRef.current = 'mp3';
          setIndex(i);
          setStatus('playing');
          notifyCurrent(
            `${chunk.sectionId}:${chunk.lang}:${chunk.paragraphIndex}`,
          );
          const audio = audioRef.current;
          let next = i + 1;
          while (
            next < queue.length &&
            queue[next].sectionId === chunk.sectionId &&
            queue[next].paragraphIndex === chunk.paragraphIndex
          ) next += 1;
          // Unlock inside the tap gesture, before the async decode.
          // Primer ended/error events are ignored until the real
          // clip's src is assigned below.
          let awaitingRealSrc = true;
          primeAudioElement(audio);
          audio.playbackRate = stateRef.current.rate;
          // Slow-network fallback (#452): honest buffering state from
          // the first tap, retry offer if playback has not started
          // within AUDIO_STALL_MS or stalls mid-paragraph. The
          // transcript below stays readable throughout; chapter
          // order/matching unchanged.
          setBuffering(true);
          setStalled(false);
          const stallTimer = window.setTimeout(() => {
            if (generation === generationRef.current) setStalled(true);
          }, AUDIO_STALL_MS);
          audio.onplaying = () => {
            if (generation !== generationRef.current) return;
            window.clearTimeout(stallTimer);
            setBuffering(false);
            setStalled(false);
          };
          audio.onwaiting = () => {
            if (generation === generationRef.current) setBuffering(true);
          };
          audio.onstalled = () => {
            if (generation === generationRef.current) setBuffering(true);
          };
          audio.onended = () => {
            if (awaitingRealSrc) return;
            window.clearTimeout(stallTimer);
            setBuffering(false);
            setStalled(false);
            if (generation === generationRef.current) speakChunk(next);
          };
          audio.onerror = () => {
            if (generation !== generationRef.current) return;
            if (awaitingRealSrc) return;
            window.clearTimeout(stallTimer);
            setBuffering(false);
            setStalled(false);
            // Fall through to device-voice reading for this paragraph.
            modeRef.current = 'tts';
            speakTtsChunk(i);
          };
          resolveBnAudioSrc(bnLearningAudioSrc(doc.id, chunk.sectionId, chunk.paragraphIndex))
            .then((url) => {
              if (generation !== generationRef.current) return;
              awaitingRealSrc = false;
              audio.src = url;
              audio.playbackRate = stateRef.current.rate;
              return audio.play();
            })
            .catch(() => audio.onerror?.(new Event('error')));
          return;
        }
        speakTtsChunk(i);
      };
      const speakTtsChunk = (i: number) => {
        if (generation !== generationRef.current) return;
        if (i >= queue.length) {
          setStatus('idle');
          setIndex(0);
          notifyCurrent(null);
          return;
        }
        const chunk = queue[i];
        modeRef.current = 'tts';
        if (!supported) {
          setStatus('idle');
          setNotice(
            tr(
              'This browser cannot read aloud. The full transcript is the text below.',
              'এই ব্রাউজার পড়ে শোনাতে পারে না। পুরো লেখাটি নিচে আছে।',
            ),
          );
          return;
        }
        const picked = voiceForChunk(
          window.speechSynthesis.getVoices(),
          chunk.lang,
        );
        if (!picked.ok) {
          setStatus('idle');
          setIndex(i);
          notifyCurrent(null);
          setNotice(
            tr(
              'This device has no Bangla voice, so Bangla audio cannot play here. The full Bangla transcript is below — you can read it, or try a phone/browser with a Bangla voice installed.',
              'এই ডিভাইসে বাংলা ভয়েস নেই, তাই এখানে বাংলা অডিও চলবে না। পুরো বাংলা লেখাটি নিচে আছে — পড়তে পারেন, অথবা বাংলা ভয়েস আছে এমন ফোন/ব্রাউজারে চেষ্টা করুন।',
            ),
          );
          return;
        }
        setIndex(i);
        setStatus('playing');
        notifyCurrent(
          `${chunk.sectionId}:${chunk.lang}:${chunk.paragraphIndex}`,
        );
        const utterance = new SpeechSynthesisUtterance(chunk.text);
        utterance.lang = picked.utteranceLang;
        if (picked.voice) utterance.voice = picked.voice;
        utterance.rate = stateRef.current.rate;
        utterance.onend = () => speakChunk(i + 1);
        utterance.onerror = (event) => {
          // 'interrupted'/'canceled' come from our own stop/restart.
          if (event.error === 'interrupted' || event.error === 'canceled')
            return;
          speakChunk(i + 1);
        };
        // Chrome can leave the synth paused after a cancel(); resume
        // so a restart (chapter tap / rate change) is not silent.
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      };
      speakChunk(startIndex);
    },
    [supported, queue, notifyCurrent, tr, doc.id],
  );

  useImperativeHandle(ref, () => ({
    startAt: (sectionId, paragraphIndex) => {
      const i = findChunkIndex(queue, sectionId, paragraphIndex);
      if (i >= 0) speakFrom(i);
    },
    stop,
  }));

  const pause = () => {
    if (modeRef.current === 'mp3') audioRef.current?.pause();
    else if (supported) window.speechSynthesis.pause();
    setStatus('paused');
  };
  const resume = () => {
    if (modeRef.current === 'mp3') void audioRef.current?.play().catch(() => {});
    else if (supported) window.speechSynthesis.resume();
    setStatus('playing');
  };
  const changeRate = (next: number) => {
    setRate(next);
    // Apply immediately by restarting the current sentence.
    if (stateRef.current.status === 'playing') {
      stateRef.current = { ...stateRef.current, rate: next };
      if (modeRef.current === 'mp3' && audioRef.current) {
        audioRef.current.playbackRate = next;
      } else {
        speakFrom(stateRef.current.index);
      }
    }
  };

  const current = queue[Math.min(index, Math.max(queue.length - 1, 0))];
  const percent =
    queue.length === 0 ? 0 : Math.round(((index + 1) / queue.length) * 100);
  const hasBanglaChunks = queue.some((c) => c.lang === 'bn');
  const banglaVoiceMissing =
    supported && hasBanglaChunks && doc.id.startsWith('article:') && !voiceForChunk(voices, 'bn').ok;

  return (
    <Card className="mb-6">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-mist-100">
        <IconHeadphones className="h-5 w-5" />
        {tr('Listen', 'শুনুন')}
      </h2>
      <p className="mb-3 text-sm leading-relaxed text-mist-400">
        {readerLang === 'bn'
          ? tr(
              'Bangla chapters are read in a Bangla voice; chapters without Bangla yet are read in English. The full transcript is the text below — the paragraph being read is highlighted, and you can tap any paragraph to listen from there.',
              'বাংলা অধ্যায় বাংলা ভয়েসে পড়া হবে; যে অধ্যায়ের বাংলা এখনও নেই সেগুলো ইংরেজিতে পড়া হবে। পুরো লেখাটিই নিচে আছে — যে অনুচ্ছেদ পড়া হচ্ছে সেটি চিহ্নিত থাকবে, আর যেকোনো অনুচ্ছেদে ট্যাপ করলে সেখান থেকে শুনতে পারবেন।',
            )
          : tr(
              'Read aloud chapter by chapter in an English voice. The full transcript is the text below — the paragraph being read is highlighted, and you can tap any paragraph to listen from there.',
              'অধ্যায় ধরে ধরে ইংরেজি ভয়েসে পড়ে শোনানো হবে। পুরো লেখাটিই নিচে আছে — যে অনুচ্ছেদ পড়া হচ্ছে সেটি চিহ্নিত থাকবে, আর যেকোনো অনুচ্ছেদে ট্যাপ করলে সেখান থেকে শুনতে পারবেন।',
            )}
      </p>

      <audio ref={audioRef} preload="none" className="hidden" aria-hidden="true" />
      {!supported && !hasBanglaChunks ? (
        <p className="text-sm leading-relaxed text-mist-300" role="note">
          {tr(
            'This browser cannot read aloud. The full transcript is the text below.',
            'এই ব্রাউজার পড়ে শোনাতে পারে না। পুরো লেখাটি নিচে আছে।',
          )}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {status === 'idle' && (
              <button
                type="button"
                onClick={() => speakFrom(index)}
                className="min-h-11 rounded-full bg-glow-500/30 px-5 font-semibold text-glow-300 ring-1 ring-glow-400/50 hover:bg-glow-500/40"
              >
                ▶ {tr('Play', 'চালান')}
              </button>
            )}
            {status === 'playing' && (
              <button
                type="button"
                onClick={pause}
                className="min-h-11 rounded-full bg-glow-500/30 px-5 font-semibold text-glow-300 ring-1 ring-glow-400/50 hover:bg-glow-500/40"
              >
                ❚❚ {tr('Pause', 'থামান')}
              </button>
            )}
            {status === 'paused' && (
              <button
                type="button"
                onClick={resume}
                className="min-h-11 rounded-full bg-glow-500/30 px-5 font-semibold text-glow-300 ring-1 ring-glow-400/50 hover:bg-glow-500/40"
              >
                ▶ {tr('Resume', 'আবার চালান')}
              </button>
            )}
            {status !== 'idle' && (
              <button
                type="button"
                onClick={stop}
                className="min-h-11 rounded-full border border-night-600/70 px-5 font-medium text-mist-100 hover:border-glow-400/60 hover:bg-night-850"
              >
                ■ {tr('Stop', 'বন্ধ করুন')}
              </button>
            )}
            <div
              role="group"
              aria-label={tr('Listening speed', 'শোনার গতি')}
              className="flex items-center rounded-full border border-night-600/60 p-0.5 text-[13px] font-medium"
            >
              {AUDIO_RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={rate === r}
                  onClick={() => changeRate(r)}
                  className={`min-h-11 min-w-11 rounded-full px-2.5 ${rate === r ? 'bg-glow-500/30 font-semibold text-glow-300 ring-1 ring-glow-400/50' : 'text-mist-300 hover:text-mist-100'}`}
                >
                  {r}×
                </button>
              ))}
            </div>
          </div>

          {buffering && status === 'playing' && (
            <div className="mt-3" role="status">
              <p className="text-sm leading-relaxed text-mist-300">
                {stalled
                  ? tr(
                      'Audio is taking a long time to load — your connection may be slow. You can keep reading the transcript below, wait, or try again.',
                      'অডিও লোড হতে অনেক সময় লাগছে — আপনার সংযোগ ধীর হতে পারে। নিচের লেখাটি পড়তে পারেন, অপেক্ষা করতে পারেন, অথবা আবার চেষ্টা করতে পারেন।',
                    )
                  : tr(
                      'Loading audio… on a slow connection this can take a moment. The transcript below stays readable.',
                      'অডিও লোড হচ্ছে… ধীর সংযোগে একটু সময় লাগতে পারে। নিচের লেখাটি পড়া যাবে।',
                    )}
              </p>
              {stalled && (
                <button
                  type="button"
                  onClick={() => speakFrom(index)}
                  className="mt-2 min-h-11 rounded-full border border-glow-400/50 px-5 font-medium text-glow-300 hover:bg-glow-500/15"
                >
                  {tr('Try audio again', 'অডিও আবার চেষ্টা করুন')}
                </button>
              )}
            </div>
          )}

          {(status !== 'idle' || index > 0) && current && (
            <div className="mt-3" aria-live="polite">
              <p
                className={`text-sm font-medium text-mist-100 ${readerLang === 'bn' ? 'font-bengali' : ''}`}
              >
                {current.sectionTitle}
              </p>
              <p
                lang={current.lang === 'bn' ? 'bn' : undefined}
                className={`mt-1 text-sm leading-relaxed text-mist-300 ${current.lang === 'bn' ? 'font-bengali' : ''}`}
              >
                {current.text}
              </p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-night-700"
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={tr('Listening progress', 'শোনার অগ্রগতি')}
              >
                <div
                  className="h-full rounded-full bg-glow-400"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-mist-500">
                {tr(
                  `${percent}% listened`,
                  `${percent}% শোনা হয়েছে`,
                )}
              </p>
            </div>
          )}

          {banglaVoiceMissing && !notice && (
            <p className="mt-3 text-sm leading-relaxed text-mist-300" role="note">
              {tr(
                'This device has no Bangla voice, so Bangla chapters cannot play here. English chapters still can, and the full Bangla transcript is below.',
                'এই ডিভাইসে বাংলা ভয়েস নেই, তাই বাংলা অধ্যায় এখানে চলবে না। ইংরেজি অধ্যায় চলবে, আর পুরো বাংলা লেখাটি নিচে আছে।',
              )}
            </p>
          )}
          {notice && (
            <p className="mt-3 text-sm leading-relaxed text-mist-300" role="alert">
              {notice}
            </p>
          )}
        </>
      )}
    </Card>
  );
});

export default LearningAudio;
