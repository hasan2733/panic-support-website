/**
 * Offline voice navigation UI (#455) — opt-in, default off.
 *
 * Safety/privacy contract (docs/OFFLINE_VOICE_NAVIGATION.md):
 * - Renders nothing until the user enables it in Settings.
 * - The microphone starts only on an explicit tap of the mic button.
 * - Recognition runs only where the browser guarantees on-device
 *   processing (`processLocally: true` probe returns 'available').
 *   Anywhere else this shows an honest EN/BN unavailable note with
 *   tap alternatives — it never falls back to a cloud recognizer.
 * - Transcripts live in component state only: never stored, logged
 *   or sent anywhere. No model is downloaded by this component; a
 *   downloadable language pack is installed only from its own
 *   explicit button.
 * - Voice can never dismiss emergency guidance: there is no
 *   close/back command, leaving a crisis screen needs on-screen
 *   confirmation, and emergency only SHOWS the 999 screen — voice
 *   never auto-dials.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  COMFORT_PREFS_CHANGED_EVENT,
  readVoiceNavEnabled,
} from '../lib/comfortPrefs';
import {
  decideVoiceNavigation,
  installOnDeviceRecognition,
  matchVoiceCommand,
  probeOnDeviceRecognition,
  type OnDeviceRecognitionStatus,
  type VoiceNavTarget,
} from '../lib/voiceNavigation';

interface RecognitionLike {
  lang: string;
  processLocally?: boolean;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult:
    | ((event: {
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void)
    | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function'
    ? (ctor as new () => RecognitionLike)
    : null;
}

type Phase =
  | 'idle'
  | 'probing'
  | 'listening'
  | 'unavailable'
  | 'downloadable'
  | 'confirm-leave'
  | 'no-match';

const TAP_TARGETS: { target: VoiceNavTarget; en: string; bn: string }[] = [
  { target: 'home', en: 'Calm space', bn: 'শান্ত জায়গা' },
  { target: 'breathing', en: 'Breathing', bn: 'শ্বাসের ব্যায়াম' },
  { target: 'grounding', en: 'Grounding', bn: 'গ্রাউন্ডিং' },
  { target: 'helpline', en: 'Helpline', bn: 'হেল্পলাইন' },
  { target: 'journal', en: 'Journal', bn: 'জার্নাল' },
  { target: 'emergency', en: 'Emergency 999', bn: 'জরুরি 999' },
];

export default function VoiceNav({
  crisisOpen,
  onNavigate,
}: {
  /** True while Panic Mode / emergency guidance is on screen. */
  crisisOpen: boolean;
  onNavigate: (target: VoiceNavTarget) => void;
}) {
  const { tr, languageChoice } = useLanguage();
  const [enabled, setEnabled] = useState<boolean>(readVoiceNavEnabled);
  const [phase, setPhase] = useState<Phase>('idle');
  const [pendingTarget, setPendingTarget] = useState<VoiceNavTarget | null>(
    null,
  );
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const lang = languageChoice === 'en' ? 'en-US' : 'bn-BD';

  useEffect(() => {
    const sync = () => setEnabled(readVoiceNavEnabled());
    window.addEventListener(COMFORT_PREFS_CHANGED_EVENT, sync);
    return () =>
      window.removeEventListener(COMFORT_PREFS_CHANGED_EVENT, sync);
  }, []);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recognitionRef.current = null;
  }, []);

  // Never keep the mic open across unmount / opt-out.
  useEffect(() => {
    if (!enabled) stopListening();
  }, [enabled, stopListening]);
  useEffect(() => stopListening, [stopListening]);

  const handleTranscript = useCallback(
    (transcript: string) => {
      const decision = decideVoiceNavigation(
        matchVoiceCommand(transcript),
        crisisOpen ? 'crisis' : 'other',
      );
      if (decision.action === 'navigate' && decision.target) {
        setPhase('idle');
        onNavigate(decision.target);
      } else if (decision.action === 'show-emergency') {
        setPhase('idle');
        onNavigate('emergency');
      } else if (
        decision.action === 'confirm-leaving-crisis' &&
        decision.target
      ) {
        setPendingTarget(decision.target);
        setPhase('confirm-leave');
      } else {
        setPhase('no-match');
      }
    },
    [crisisOpen, onNavigate],
  );

  const startListening = useCallback(async () => {
    setPhase('probing');
    const status: OnDeviceRecognitionStatus =
      await probeOnDeviceRecognition(lang);
    if (status === 'downloadable' || status === 'downloading') {
      setPhase('downloadable');
      return;
    }
    const Ctor = recognitionCtor();
    if (status !== 'available' || !Ctor) {
      // Honest unavailable: no cloud fallback, tap path stays.
      setPhase('unavailable');
      return;
    }
    const recognition = new Ctor();
    recognition.lang = lang;
    // Require on-device processing for this session.
    recognition.processLocally = true;
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      stopListening();
      handleTranscript(transcript);
    };
    recognition.onerror = () => {
      stopListening();
      setPhase('unavailable');
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setPhase((p) => (p === 'listening' ? 'idle' : p));
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setPhase('listening');
    } catch {
      recognitionRef.current = null;
      setPhase('unavailable');
    }
  }, [lang, handleTranscript, stopListening]);

  const installPack = useCallback(async () => {
    setPhase('probing');
    const ok = await installOnDeviceRecognition(lang);
    setPhase(ok ? 'idle' : 'unavailable');
  }, [lang]);

  if (!enabled) return null;

  return (
    <section
      aria-label={tr('Voice navigation', 'ভয়েস নেভিগেশন')}
      className="mx-4 mt-3 rounded-2xl border border-night-700/70 bg-night-900/80 px-4 py-3 sm:mx-6 lg:mx-8"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={() =>
            phase === 'listening' ? stopListening() : void startListening()
          }
          aria-pressed={phase === 'listening'}
          className="inline-flex min-h-11 items-center rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent hover:bg-glow-300"
        >
          {phase === 'listening'
            ? tr('Stop listening', 'শোনা বন্ধ করুন')
            : tr('Tap and speak', 'স্পর্শ করে বলুন')}
        </button>
        <p role="status" aria-live="polite" className="min-w-0 flex-1 text-sm text-mist-300">
          {phase === 'listening'
            ? tr(
                'Listening… say “open breathing”, or tap a screen below.',
                'শুনছি… “শ্বাসের ব্যায়াম খোলো” বলুন, বা নিচের পর্দায় স্পর্শ করুন।',
              )
            : phase === 'probing'
              ? tr(
                  'Checking on-device voice support…',
                  'ডিভাইসে ভয়েস সুবিধা যাচাই করা হচ্ছে…',
                )
              : phase === 'no-match'
                ? tr(
                    'That did not match a screen. Nothing changed — tap below instead.',
                    'তা কোনো পর্দার সঙ্গে মেলেনি। কিছু বদলায়নি — নিচে স্পর্শ করুন।',
                  )
                : tr(
                    'Voice navigation listens only after you tap, and only on this device. Your voice is not recorded, stored or sent anywhere.',
                    'ভয়েস নেভিগেশন শুধু আপনার স্পর্শের পরই শোনে, আর শুধু এই ডিভাইসেই। আপনার কণ্ঠ রেকর্ড, সংরক্ষণ বা কোথাও পাঠানো হয় না।',
                  )}
        </p>
      </div>

      {phase === 'unavailable' && (
        <p role="status" className="mt-2 text-sm leading-relaxed text-mist-300">
          {tr(
            "Offline voice navigation isn't available in this browser, so we won't use it — your voice will not be sent to a server instead. You can tap any screen below.",
            'এই ব্রাউজারে অফলাইন ভয়েস নেভিগেশন পাওয়া যায় না, তাই আমরা এটি ব্যবহার করব না — আপনার কণ্ঠ সার্ভারেও পাঠানো হবে না। নিচের যেকোনো পর্দায় স্পর্শ করুন।',
          )}
        </p>
      )}

      {phase === 'downloadable' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-sm leading-relaxed text-mist-300">
            {tr(
              'This browser can download an on-device voice pack. Nothing is downloaded unless you tap.',
              'এই ব্রাউজার ডিভাইসের জন্য ভয়েস প্যাক ডাউনলোড করতে পারে। আপনি স্পর্শ না করলে কিছুই ডাউনলোড হবে না।',
            )}
          </p>
          <button
            type="button"
            onClick={() => void installPack()}
            className="inline-flex min-h-11 items-center rounded-full border border-glow-400/50 px-4 text-sm font-semibold text-mist-50"
          >
            {tr('Download voice pack', 'ভয়েস প্যাক ডাউনলোড করুন')}
          </button>
        </div>
      )}

      {phase === 'confirm-leave' && pendingTarget && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-sm leading-relaxed text-mist-100">
            {tr(
              'Leave this screen? 999 stays available.',
              'এই পর্দা ছেড়ে যাবেন? 999 সবসময় পাওয়া যাবে।',
            )}
          </p>
          <button
            type="button"
            onClick={() => {
              const target = pendingTarget;
              setPendingTarget(null);
              setPhase('idle');
              onNavigate(target);
            }}
            className="inline-flex min-h-11 items-center rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent"
          >
            {tr('Yes, leave', 'হ্যাঁ, ছেড়ে যাব')}
          </button>
          <button
            type="button"
            onClick={() => {
              setPendingTarget(null);
              setPhase('idle');
            }}
            className="inline-flex min-h-11 items-center rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100"
          >
            {tr('Stay here', 'এখানেই থাকুন')}
          </button>
        </div>
      )}

      {/* Text/tap alternative for every voice action: nothing is
          voice-only. */}
      <div className="mt-2 flex flex-wrap gap-2">
        {TAP_TARGETS.map(({ target, en, bn }) => (
          <button
            key={target}
            type="button"
            onClick={() => {
              if (crisisOpen && target !== 'emergency') {
                setPendingTarget(target);
                setPhase('confirm-leave');
              } else {
                onNavigate(target);
              }
            }}
            className="inline-flex min-h-11 items-center rounded-full border border-night-700/70 px-3 text-sm text-mist-100 hover:bg-night-850"
          >
            {tr(en, bn)}
          </button>
        ))}
      </div>
    </section>
  );
}
