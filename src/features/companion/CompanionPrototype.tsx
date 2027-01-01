/**
 * Companion panel (Joya / Joy) — 2.5D, guest-accessible at
 * `?companion=1` (live since PR #554) and from Chat / Calm space /
 * Settings in the guest and signed-in shells. No who/lang deep-link
 * params: a shared link must never choose a companion or language.
 * Without a stored choice NOTHING is pre-selected: the chooser shows
 * first (radio group + disabled Continue), with sticky crisis help,
 * AI disclosure and help. Choice/prefs/beta-ack/mic-consent are
 * per-scope (guest vs each uid), never adopted across scopes, and
 * the panel remounts on scope change (CompanionHost key). Deep-link
 * exit is continue-as-guest when signed out (App decides exitKind).
 *
 * Hard rules kept here: exactly one visible `tel:999` (sticky, first),
 * Kaan Pete Roi 09612-119911 daily 3pm–3am (never free/24-7), both
 * pills fully inside 360/390px EN+BN; guest full access; choice/prefs
 * device-local only; faith self-select only (never read/inferred here
 * beyond passing the stored choice to the on-device turn engine);
 * crisis/medical fixed bypass (turnEngine) with no citation chips;
 * mic push-to-talk with consent + review-before-send; opt-in live
 * talk auto-sends after crisis classification, typing always;
 * offline/low-data honest copy, runtime cache only on explicit tap
 * (never precache); night/midnight theme tokens (no light palette
 * pinned in dark themes); keyboard-safe layout via main --visual-viewport-height.
 */
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { IconMic } from '../../components/icons';
import { useModalDialog } from '../../hooks/useModalDialog';
import { isEditableTarget } from '../../hooks/useKeyboardViewport';
import { readFaithChoice } from '../../lib/faithChoice';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
  type DataScope,
} from '../../lib/dataStores';
import { deterministicSafetyReply } from '../../lib/safetyPolicy';
import Avatar2D from './Avatar2D';
import {
  buildSpeechTimeline,
  createSpeechTimelineClock,
  resolveIdleExpression,
  toAvatarExpression,
  type CompanionExpressionState,
  type SpeechTimelineClock,
} from './speechTimeline';
import {
  COMPANION_PREFS_VERSION,
  companionPrefsStorageKey,
  purgeCompanionOfflineCache,
  readCompanionBetaAck,
  readCompanionChoice,
  readCompanionLiveConsent,
  readCompanionMicConsent,
  readCompanionPrefs,
  writeCompanionBetaAck,
  writeCompanionChoice,
  writeCompanionLiveConsent,
  writeCompanionMicConsent,
  writeCompanionPrefs,
  type CompanionPrefs,
} from './companionChoice';
import { prewarmCorpus } from './rag';
import {
  deletePack,
  downloadPack,
  packIsComplete,
  packUrls,
} from './offlinePack';
import {
  COMPANIONS,
  COMPANION_ORDER,
  PERSONA_FRAMING,
  type AvatarExpression,
  type CompanionExitKind,
  type CompanionId,
  type CompanionLang,
  type FixedLineKind,
} from './companionTypes';
import { SCRIPT_LINES, lineText, type ScriptLine } from './scriptLibrary';
import type { HelpFaqContent, HelpSectionContent } from './helpContent';
import { COMPANION_STARTER_CHIPS, starterChipCopy } from './starterChips';
import {
  COMPANION_MESSAGE_CHAR_CAP,
  classifyCompanionRoute,
  classifyMicAlternatives,
  isRomanBangla,
  runCompanionTurn,
  type CompanionStreamMeta,
  type CompanionTurnResult,
} from './turnEngine';
import { AI_CONSENT_COPY } from './aiConsent';
import { createLatencyTrace, type LatencyTrace } from './latency';
import {
  classifyRecognitionError,
  finalTranscriptAction,
  isSafariBanglaUnsupported,
  isSelfTranscript,
  isTerminalRecognitionError,
  restartDecision,
  type RecognitionErrorKind,
} from './liveConversation';
import { replySourceLabel } from './replySource';
import {
  createSentenceQueue,
  splitReplySentences,
  type SentenceQueue,
} from './sentenceStream';
import {
  VOICE_AUTO_ON_CONSENT_COPY_EN,
  cancelSpeechSynthesisSafely,
  clearSpeechDedupe,
  detectVoiceCapability,
  fixedLineText,
  playFixedLine,
  primeVoices,
  playScriptLine,
  resolveVoiceAutoOn,
  speakDynamic,
  startLiveMic,
  unlockVoice,
  type LiveMicHandle,
  type SpeechHandle,
  type SpeechPace,
  type VoiceStartChoice,
} from './voice';
import {
  DAY_JOURNEY_COPY,
  clearDayJourneyProgress,
  completeJourneyDay,
  dayJourneyChatContext,
  dayJourneyStorageKey,
  emptyDayJourneyProgress,
  dayJourneyViewModel,
  localDateKey,
  mayOfferDayJourney,
  pauseDayJourney,
  readDayJourneyProgress,
  recordDayCheckIn,
  resumeDayJourney,
  setDayHomeworkDone,
  startDayJourney,
  writeDayJourneyProgress,
  type DayJourneyProgress,
} from './dayJourney';

// 3D beta is opt-in only (default off, Abid gate): the wrapper and
// its WebGL engine load only when the user turns it on, so neither
// enters the companion chunk, entry bundle or PWA precache.
const Avatar3D = lazy(() => import('./avatar3d/Avatar3D'));
const CompanionDebugOverlay = lazy(() => import('./CompanionDebugOverlay'));

type Tr = (en: string, bn: string) => string;

/**
 * The exact last spoken reply, kept only in memory so turning
 * online voice on (toggle, reconsent banner, no-voice notice)
 * can replay those same words instead of silence. Crisis and
 * medical replies are never recorded here, and a crisis-pace
 * reply carries onlineAllowed:false — replay can never send
 * crisis/medical text to an online voice route.
 */
type LastReplay =
  | {
      kind: 'text';
      text: string;
      displayText?: string;
      pace: SpeechPace;
      emotion?: CompanionTurnResult['emotion'];
      onlineAllowed: boolean;
    }
  | { kind: 'script'; line: ScriptLine; onlineAllowed: true }
  | { kind: 'fixed'; line: 'greeting'; onlineAllowed: false };
type Citation = CompanionTurnResult['citations'][number];

interface ChatMessage {
  id?: number;
  /** Stable render identity: one utterance, one transcript entry. */
  uid: string;
  /** Fixed lines re-render in the UI language; free text never does. */
  kind?: 'message' | 'greeting' | 'divider' | 'language';
  companion?: CompanionId;
  role: 'user' | 'assistant';
  text: string;
  citations?: Citation[];
  /** Reply provenance: AI+RAG vs on-device fallback vs fixed safety. */
  source?: CompanionTurnResult['source'];
  /** Mode keeps fixed safety scripts distinguishable from other
   *  on-device fixed lines (faith, offline notice). */
  mode?: CompanionTurnResult['mode'];
  excludeFromProvider?: boolean;
}

/** Theme tokens: light default, night/midnight overrides (night spec). */
const THEME_CSS = `
/* Full-bleed room; glass overlays. */
.companion-root{--cp-ink:#eef5ee;--cp-muted:#c7dccb;--cp-accent:#a8d8bc;
--cp-surface:rgba(255,255,255,.10);--cp-surface-solid:#173a31;
--cp-border:rgba(238,245,238,.28);--cp-sticky:rgba(10,28,22,.88);
--cp-red:#b23a48;--cp-focus:#a8d8bc;--cp-stage:#12332e;--cp-stage-deep:#0a201b;
--cp-room-shadow:#06120f;--cp-glass:rgba(10,28,22,.78);--cp-glass-strong:rgba(7,19,15,.88);
--cp-crisis-bg:#2a1418;--cp-crisis-ink:#f6d7db;--cp-notice-dot:#e8b04b;
--cp-primary:#25755f;--cp-on-primary:#ffffff;--cp-user-bubble:#25755f;--cp-chip:rgba(255,255,255,.13);
--cp-panel:var(--cp-glass);--cp-panel-border:rgba(238,245,238,.28);
--cp-inset:28px;--cp-panel-w:clamp(400px,26vw,500px);--cp-sheet-h:calc(var(--visual-viewport-height,100dvh)*.65)}
@media (max-width:379px){.companion-root{--cp-sheet-h:calc(var(--visual-viewport-height,100dvh)*.66)}}
html[data-theme="midnight"] .companion-root{--cp-ink:#e6eff8;--cp-muted:#c3d6ea;
--cp-accent:#a9cdec;--cp-focus:#a9cdec;--cp-stage:#0d2138;--cp-stage-deep:#0a1a2e;
--cp-glass:rgba(10,22,38,.80);--cp-glass-strong:rgba(7,16,28,.90);
--cp-primary:#2b5f86;--cp-user-bubble:#2b5f86;--cp-panel-border:rgba(169,205,236,.30)}
.companion-root a:focus-visible,.companion-root button:focus-visible,
.companion-root textarea:focus-visible,.companion-root input:focus-visible,
.companion-root summary:focus-visible{
outline:3px solid var(--cp-focus);outline-offset:2px}
@media (forced-colors:active){.companion-root a,.companion-root button{
border:1px solid ButtonText}}
@media (prefers-reduced-motion:reduce){.companion-root *{transition:none!important;animation:none!important}}
.cp-calm *{animation:none!important;transition:none!important}
.cp-lowend .cp-ambient img{filter:blur(28px) saturate(.75) brightness(.5)}
.cp-lowend .cp-panel,.cp-lowend .cp-caption-glass,.cp-lowend .cp-controls{backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px)}
.companion-root button[aria-pressed="true"]{box-shadow:inset 0 0 0 2px currentColor}
.companion-root button:disabled{cursor:not-allowed}
.companion-root button{transition:transform 90ms ease-out,opacity 140ms ease-out}
.companion-root button:active:not(:disabled){transform:scale(.985)}
.companion-root a{transition:opacity 120ms ease-out}
html[lang="bn"] .companion-root .font-display{line-height:1.35}
html[lang="bn"] .companion-root p{line-height:1.7}
@keyframes cp-fade-rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.cp-enter{animation:cp-fade-rise 220ms cubic-bezier(.22,1,.36,1)}
@media (prefers-reduced-motion:reduce){.cp-enter{animation:none}.companion-root button:active:not(:disabled){transform:none}.cp-panel,.cp-stage-avatar>div{transition:none}}
.cp-root{position:relative;height:var(--visual-viewport-height,100dvh);overflow:hidden;background:var(--cp-stage-deep)}
.cp-ambient{position:absolute;inset:0;overflow:hidden;background:radial-gradient(60rem 42rem at 30% 34%,var(--cp-wall,#3d5a48) 0%,var(--cp-stage) 58%,var(--cp-stage-deep) 100%)}
.cp-ambient img{position:absolute;inset:-8%;width:116%;height:116%;object-fit:cover;object-position:50% 16%;filter:blur(72px) saturate(.68) brightness(.66);transform:scale(1.18) translateX(-6%)}
html[data-theme="night"] .cp-ambient img,html[data-theme="midnight"] .cp-ambient img{filter:blur(72px) saturate(.66) brightness(.54)}
.cp-ambient::after{content:"";position:absolute;inset:0;background:linear-gradient(rgba(14,40,32,.30),rgba(14,40,32,.30)),linear-gradient(to bottom,rgba(6,18,15,.55),transparent 18%),linear-gradient(to top,rgba(6,18,15,.6),transparent 28%)}
.cp-layout{position:absolute;inset:0}
.cp-stage{position:absolute;inset:0;overflow:hidden;--companion-portrait-filter:brightness(.96) saturate(.97)}
.cp-stage-avatar{position:absolute;inset:0}
.cp-stage-avatar>div{position:absolute;left:50%;top:4px;height:calc(var(--visual-viewport-height,100dvh)*.42);width:min(100vw,calc(var(--visual-viewport-height,100dvh)*.336));transform:translateX(-50%);transition:transform 240ms cubic-bezier(.22,1,.36,1),height 240ms cubic-bezier(.22,1,.36,1);
-webkit-mask-image:linear-gradient(to right,transparent 0,black 22%,black 78%,transparent 100%),linear-gradient(to bottom,transparent 0,black 7%,black 82%,transparent 100%);-webkit-mask-composite:source-in;mask-image:linear-gradient(to right,transparent 0,black 22%,black 78%,transparent 100%),linear-gradient(to bottom,transparent 0,black 7%,black 82%,transparent 100%);mask-composite:intersect}
.cp-calm .cp-stage-avatar>div{transition:none}
.cp-kb .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.36)}
.cp-transcript-open .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.3)}
.cp-controls-open .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.42)}
.cp-crisis-mode .cp-stage-avatar>div{transform:translateX(-50%) translateY(-5%) scale(.95)}
.cp-panel{position:absolute;z-index:30;left:0;right:0;bottom:0;display:flex;flex-direction:column;height:var(--cp-sheet-h);max-height:calc(var(--visual-viewport-height,100dvh)*.8);transition:height 240ms cubic-bezier(.22,1,.36,1);background:var(--cp-panel);backdrop-filter:blur(20px) saturate(1.12);-webkit-backdrop-filter:blur(20px) saturate(1.12);border-top:1px solid var(--cp-panel-border);border-radius:28px 28px 0 0;box-shadow:0 -18px 50px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.14)}
.cp-transcript-open .cp-panel{height:calc(var(--visual-viewport-height,100dvh)*.78)}
/* Controls: chat peek, composer pinned. */
.cp-controls-open .cp-panel{height:calc(var(--visual-viewport-height,100dvh)*.38)}
.cp-kb .cp-panel{height:calc(var(--visual-viewport-height,100dvh)*.62)}
.cp-panel-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scroll-padding-bottom:28px;padding:16px 16px 28px;scrollbar-width:thin;display:flex;flex-direction:column}
.cp-transcript-wrap{flex:1;min-height:0;display:flex;flex-direction:column}
.cp-transcript{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;font-size:15.5px;line-height:1.6}
html[lang="bn"] .cp-transcript{line-height:1.7}
.cp-panel-footer{flex:none;padding:8px 14px calc(10px + env(safe-area-inset-bottom))}
.companion-root textarea::placeholder{color:#c8dcc9;opacity:1}
.cp-chips-row{-webkit-mask-image:linear-gradient(to right,black 88%,transparent 100%);mask-image:linear-gradient(to right,black 88%,transparent 100%)}
.cp-caption-wrap{position:absolute;z-index:20;left:0;right:0;bottom:calc(var(--cp-sheet-h) + 6px);display:flex;flex-direction:column;align-items:center;gap:6px;padding-inline:12px;pointer-events:none}
.cp-transcript-open .cp-caption-wrap{bottom:calc(var(--visual-viewport-height,100dvh)*.78 + 10px)}
.cp-transcript-open .cp-caption-card{display:none}
/* #210 scrolled=transcript-open geometry; :not(.cp-live) so #629 subtitle/face wins. Phone override below. */
@media (max-width:1023px){.cp-scrolled:not(.cp-live) .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.3)}.cp-scrolled:not(.cp-live) .cp-panel{height:calc(var(--visual-viewport-height,100dvh)*.78)}.cp-scrolled:not(.cp-live) .cp-caption-wrap{bottom:calc(var(--visual-viewport-height,100dvh)*.78 + 10px)}.cp-scrolled:not(.cp-live) .cp-caption-card{display:none}}
.cp-controls-open .cp-caption-wrap{display:none}
.cp-kb .cp-caption-wrap{bottom:calc(var(--visual-viewport-height,100dvh)*.62 + 8px)}
.cp-caption-glass{background:var(--cp-glass-strong);backdrop-filter:blur(16px) saturate(1.1);-webkit-backdrop-filter:blur(16px) saturate(1.1);border:1px solid rgba(255,255,255,.22);box-shadow:0 16px 40px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.14)}
.cp-caption-text{font-size:15px;line-height:1.5;font-weight:550;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:1lh;text-align:center;overflow-wrap:break-word;hyphens:none}
html[lang="bn"] .cp-caption-text{line-height:1.6}
.cp-kb .cp-caption-text{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:1lh;font-size:15px;line-height:1.5}
html[lang="bn"] .cp-kb .cp-caption-text{line-height:1.6}
.cp-live-pill{display:none}
.cp-topbar{position:absolute;z-index:50;left:12px;right:12px;top:0;display:flex;align-items:center;gap:8px;padding-top:max(.75rem,env(safe-area-inset-top))}
.cp-topname{font-size:19px;line-height:1.25;font-weight:600}
.cp-ai-short{display:none}
@media (max-width:639px){.cp-ai-full{display:none}.cp-ai-short{display:inline}}
@media (max-width:299px){.cp-topbar{flex-wrap:wrap;align-items:flex-start}}
.cp-safety{position:relative;z-index:40;flex:none;display:flex;gap:8px;margin:8px 14px 0}
.cp-safety>a:first-child{flex:.85;min-width:0;font-size:15px;padding-inline:8px}
@media (max-width:399px){.cp-safety .cp-phone-icon{display:none}}
.cp-safety .cp-kaan{flex:1.45;min-width:0;padding-inline:6px;background:var(--cp-glass-strong);color:var(--cp-ink);border:1px solid var(--cp-border);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.cp-kaan-name{font-size:11px;letter-spacing:-.01em}.cp-kaan-line{white-space:normal;overflow-wrap:break-word;text-align:center}.cp-kaan-hours{white-space:normal;overflow-wrap:break-word}
.cp-kaan-num{font-size:15px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap}
.cp-notice{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;column-gap:10px;row-gap:8px;border:1px solid var(--cp-border);border-radius:18px;background:var(--cp-surface);padding:8px 8px 8px 14px;margin-bottom:8px;font-size:14.5px;line-height:1.55;color:var(--cp-ink)}
.cp-notice-dot{width:10px;height:10px;border-radius:50%;background:var(--cp-notice-dot)}
.cp-notice-text{min-width:0;overflow-wrap:break-word}
.cp-notice button{min-height:44px;border-radius:999px;padding-inline:12px;font-weight:600;color:var(--cp-accent)}
.cp-notice .cp-notice-x{grid-column:3;grid-row:1;width:44px;padding:0;color:var(--cp-muted);font-size:16px}
.cp-controls{position:absolute;z-index:60;left:12px;right:12px;top:calc(max(.75rem,env(safe-area-inset-top)) + 56px);bottom:calc(var(--visual-viewport-height,100dvh)*.38 + 12px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;border:1px solid var(--cp-panel-border);border-radius:28px;background:var(--cp-glass-strong);backdrop-filter:blur(20px) saturate(1.12);-webkit-backdrop-filter:blur(20px) saturate(1.12);box-shadow:0 24px 64px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.14);padding:0 16px 20px;color:var(--cp-ink)}
.cp-controls-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-inline:-16px;padding:12px 16px 10px;background:linear-gradient(var(--cp-glass-strong),var(--cp-glass-strong)),#07130f;border-bottom:1px solid var(--cp-border)}
.cp-controls-head h2{font-size:17px;font-weight:700;color:var(--cp-ink);margin:0}
.cp-group{margin-top:18px}
.cp-group>h3,.cp-controls>h3{font-size:13px;font-weight:700;letter-spacing:.04em;color:var(--cp-accent);margin:0 0 8px}
.cp-controls>h3{margin-top:22px}
.cp-controls .cp-help-toggle button{width:100%;min-height:52px;border-radius:16px;text-align:left}
.cp-group-rows{display:flex;flex-direction:column;gap:8px}
.cp-controls .cp-toggle{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:52px;border-radius:16px;background:rgba(255,255,255,.10);padding:10px 14px;text-align:left;font-size:14.5px;font-weight:600;line-height:1.45;color:var(--cp-ink);box-shadow:inset 0 0 0 1px rgba(255,255,255,.22)}
html[lang="bn"] .cp-controls .cp-toggle{line-height:1.6}
.cp-controls .cp-toggle[aria-pressed="true"]{background:#e8f2e7;color:#12332e;font-weight:700;box-shadow:inset 0 0 0 2px var(--cp-accent)}
.cp-controls .cp-toggle:disabled{opacity:.75}
.cp-state{flex:none;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;background:rgba(255,255,255,.16);color:var(--cp-muted)}
.cp-toggle[aria-pressed="true"] .cp-state{background:var(--cp-primary);color:var(--cp-on-primary)}
.cp-action-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.cp-controls .cp-action{min-height:52px;border-radius:16px;background:transparent;padding:10px 12px;font-size:14.5px;font-weight:600;line-height:1.45;color:var(--cp-ink);box-shadow:inset 0 0 0 1px var(--cp-border)}
html[lang="bn"] .cp-controls .cp-action{line-height:1.6}
.cp-controls .cp-action:disabled{opacity:.5}
.cp-lang-label{display:block;font-size:13px;font-weight:600;color:var(--cp-muted);margin-bottom:6px}
.cp-segment{display:flex;flex-wrap:wrap;overflow:hidden;border-radius:16px;border:1px solid var(--cp-border);font-size:14px;font-weight:600}
.cp-segment button{flex:1 1 40%;min-height:48px;padding-inline:8px;background:var(--cp-surface);color:var(--cp-ink);line-height:1.4}
.cp-segment button[aria-checked="true"]{background:#e8f2e7;color:#12332e;font-weight:700;box-shadow:inset 0 0 0 2px var(--cp-accent)}
.cp-notice .cp-notice-action{grid-column:1/-1;grid-row:2;width:100%;background:var(--cp-primary);color:var(--cp-on-primary);text-align:center}.cp-journey,.cp-settings{flex:none}
@keyframes cp-eq{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}
.cp-eq-bar{width:3px;height:14px;border-radius:2px;background:#7ee2b8;transform-origin:center;animation:cp-eq .9s ease-in-out infinite}
@keyframes cp-dot{0%,60%,100%{transform:translateY(0);opacity:.45}30%{transform:translateY(-4px);opacity:1}}
.cp-think-dot{width:7px;height:7px;border-radius:50%;background:#f4efe4;animation:cp-dot 1.2s ease-in-out infinite}
@keyframes cp-mic-ring{0%{box-shadow:0 0 0 0 rgba(178,58,72,.55)}100%{box-shadow:0 0 0 14px rgba(178,58,72,0)}}
.cp-listening-ring{animation:cp-mic-ring 1.4s ease-out infinite}
@media (prefers-reduced-motion:reduce){.cp-eq-bar,.cp-think-dot,.cp-listening-ring{animation:none}}
.cp-crisis-scrim{position:fixed;inset:0;z-index:70;background:rgba(6,18,15,.38)}
.cp-crisis{z-index:80}
.cp-crisis-mode .cp-panel{height:auto}
/* Crisis: fixed script is visible in the popup; transcript + composer stay usable (no inert/dim/hide). */
@media (max-width:1023px){
.cp-crisis{--cp-face-band:248px;display:flex;flex-direction:column;bottom:calc(104px + env(safe-area-inset-bottom))!important;max-height:calc(var(--visual-viewport-height,100dvh) - var(--cp-face-band) - 116px);overflow:hidden;padding:16px!important}
@media (min-width:390px){.cp-crisis{--cp-face-band:272px}}
.cp-crisis-head,.cp-crisis-actions{flex:none}
.cp-crisis-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding-block:6px 10px}
.cp-crisis-actions{display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid color-mix(in srgb,var(--cp-red) 35%,transparent)}
.cp-crisis-exit{display:flex;gap:8px}
.cp-crisis-exit button{min-height:48px}
.cp-panel-footer{max-height:46dvh;overflow-y:auto;overscroll-behavior:contain}
}
/* Phone-only geometry: larger face, filled middle, subtitle while live. Desktop/tablet unchanged. */
@media (max-width:767px){
.companion-root{--cp-sheet-h:calc(var(--visual-viewport-height,100dvh)*.36)}
.cp-stage-avatar>div{top:46px;height:calc(var(--visual-viewport-height,100dvh)*.47);width:min(132vw,calc(var(--visual-viewport-height,100dvh)*.60));-webkit-mask-image:linear-gradient(to right,transparent 0,black 8%,black 92%,transparent 100%),linear-gradient(to bottom,transparent 0,black 4%,black 90%,transparent 100%);mask-image:linear-gradient(to right,transparent 0,black 8%,black 92%,transparent 100%),linear-gradient(to bottom,transparent 0,black 4%,black 90%,transparent 100%)}
.cp-transcript-open .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.36)}
.cp-transcript-open .cp-panel{height:calc(var(--visual-viewport-height,100dvh)*.68)}
.cp-transcript-open .cp-caption-wrap{bottom:calc(var(--visual-viewport-height,100dvh)*.68 + 6px)}
/* #210 phone scrolled .36/.68 (not pre-#629 .30/.78). */
.cp-scrolled:not(.cp-live) .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.36)}
.cp-scrolled:not(.cp-live) .cp-panel{height:calc(var(--visual-viewport-height,100dvh)*.68)}
.cp-scrolled:not(.cp-live) .cp-caption-wrap{bottom:calc(var(--visual-viewport-height,100dvh)*.68 + 6px)}
.cp-kb .cp-stage-avatar>div{top:46px;height:calc(var(--visual-viewport-height,100dvh)*.34)}
.cp-controls-open .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.47)}
/* Idle chips band above sheet; hidden when another surface owns middle. */
.cp-chips{position:absolute;left:12px;right:12px;bottom:calc(100% + 8px);margin:0;padding:10px;border:1px solid var(--cp-panel-border);border-radius:24px;background:var(--cp-glass);backdrop-filter:blur(16px) saturate(1.1);-webkit-backdrop-filter:blur(16px) saturate(1.1);box-shadow:0 16px 40px rgba(0,0,0,.35)}
.cp-chips-row{justify-content:center;-webkit-mask-image:none;mask-image:none}
.cp-chips-row button{flex:1 1 0;min-height:52px;padding-inline:8px}
.cp-live .cp-chips,.cp-transcript-open .cp-chips,.cp-scrolled .cp-chips,.cp-kb .cp-chips,.cp-controls-open .cp-chips,.cp-crisis-mode .cp-chips{display:none}
/* Crisis card below chin (46px + 29dvh). */
.cp-crisis{--cp-face-band:calc(46px + var(--visual-viewport-height,100dvh)*.29)}
.cp-caption-wrap{gap:4px;bottom:calc(var(--cp-sheet-h) + 4px);padding-inline:10px}
.cp-caption-wrap .cp-live-state{padding:5px 12px;font-size:12px}
.cp-caption-wrap .cp-caption-card{padding:6px 14px}
.cp-caption-text{font-size:14px;line-height:1.45;overflow-wrap:anywhere;word-break:break-word}
html[lang="bn"] .cp-caption-text{line-height:1.5}
.cp-kb .cp-caption-text{-webkit-line-clamp:1;font-size:14px;line-height:1.45}
html[lang="bn"] .cp-kb .cp-caption-text{line-height:1.5}
/* Keyboard: hide pill/caption, transcript carries text. */
.cp-kb .cp-live-state,.cp-kb .cp-caption-card{display:none}
.cp-caption-wrap .cp-barge-in button{min-width:96px;padding-inline:18px}
.cp-panel-scroll{padding:12px 14px 6px}
/* Live: subtitle overlay, full face visible; transcript returns after. */
.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.56)}
.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-panel{height:auto;background:transparent;border-top:none;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none}
.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-panel-scroll{display:none}
.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-wrap{bottom:calc(172px + env(safe-area-inset-bottom));gap:6px;padding-inline:12px}
.cp-live.cp-listening-on:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-wrap{bottom:calc(172px + env(safe-area-inset-bottom))}
.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-card{width:min(560px,100%);border-radius:16px;background:rgba(0,0,0,.78);padding:8px 14px}
.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-text{font-size:15px;line-height:1.42;-webkit-line-clamp:2}
html[lang="bn"] .cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-text{line-height:1.48}
.cp-caption-card.cp-caption-large .cp-caption-text,.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-card.cp-caption-large .cp-caption-text{font-size:17.5px;line-height:1.34;-webkit-line-clamp:2}
html[lang="bn"] .cp-caption-card.cp-caption-large .cp-caption-text,html[lang="bn"] .cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-card.cp-caption-large .cp-caption-text{line-height:1.4}
.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-barge-in button{min-height:44px;min-width:88px;padding-inline:18px}
}
.cp-phrase{opacity:.74;transition:opacity 120ms ease}
.cp-phrase-active{opacity:1;background:rgba(167,219,185,.28);color:#fff;border-radius:6px;padding:0 3px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.cp-calm .cp-phrase,.cp-calm .cp-phrase-active{transition:none}
@keyframes cp-breath-wave{0%{transform:scale(.82);opacity:.65}40%{transform:scale(1.18);opacity:1}100%{transform:scale(.82);opacity:.65}}
.cp-breath-cue{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:9999px;background:var(--cp-glass-strong);border:1px solid rgba(167,219,185,.35);color:#eef5ee;font-size:12px;font-weight:600}
.cp-breath-dot{width:12px;height:12px;border-radius:9999px;background:#a8d8bc;animation:cp-breath-wave 10s ease-in-out infinite}
.cp-calm .cp-breath-dot{animation:none}
@media (prefers-reduced-motion:reduce){.cp-breath-dot{animation:none}}
/* Short phones: plate/sheet trade height. */
@media (max-width:767px) and (max-height:700px){
.companion-root{--cp-sheet-h:calc(var(--visual-viewport-height,100dvh)*.38)}
.cp-stage-avatar>div{top:46px;height:calc(var(--visual-viewport-height,100dvh)*.43)}
.cp-chips{padding:6px}
.cp-chips-row button{min-height:44px}
}
@media (max-width:767px) and (max-height:620px){
.companion-root{--cp-sheet-h:calc(var(--visual-viewport-height,100dvh)*.40)}
.cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.39)}
.cp-kb .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*.30)}
}
@media (min-width:1024px){
.companion-root{--cp-inset:24px;--cp-panel-w:400px}
.cp-ambient img{object-position:34% 18%;transform:scale(1.18) translateX(-11%)}
.cp-stage-avatar>div{left:calc((100vw - var(--cp-panel-w) - var(--cp-inset)*2)/2);top:calc(var(--visual-viewport-height,100dvh)*-.01);height:calc(var(--visual-viewport-height,100dvh)*1.04);width:calc(var(--visual-viewport-height,100dvh)*.832)}
.cp-crisis-mode .cp-stage-avatar>div{transform:translateX(-50%) scale(.97)}
.cp-panel{left:auto;right:var(--cp-inset);top:var(--cp-inset);bottom:var(--cp-inset);width:var(--cp-panel-w);height:auto;max-height:none;border:1px solid var(--cp-panel-border);border-radius:28px;box-shadow:0 24px 64px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.14)}
.cp-transcript-open .cp-panel,.cp-kb .cp-panel,.cp-crisis-mode .cp-panel{height:auto}
.cp-panel-scroll{padding:20px 20px 12px}
.cp-panel-footer{padding:8px 18px 18px}
.cp-topbar{left:var(--cp-inset);right:calc(var(--cp-panel-w) + var(--cp-inset)*2);padding-top:var(--cp-inset)}
.cp-caption-wrap{left:0;right:calc(var(--cp-panel-w) + var(--cp-inset)*2);bottom:96px;padding-inline:32px}
.cp-caption-text{font-size:17px;line-height:1.55;display:flex;align-items:center;justify-content:center;min-height:calc(2*1lh);-webkit-line-clamp:none;overflow:visible}
html[lang="bn"] .cp-caption-text{line-height:1.65}
.cp-controls-open .cp-panel{height:auto}
.cp-live-pill{display:inline-flex}
.cp-safety{position:absolute;left:calc(var(--cp-inset)*2 + var(--cp-panel-w) - 100vw);bottom:0;margin:0;width:min(470px,calc(100vw - var(--cp-panel-w) - var(--cp-inset)*3))}
.cp-safety a{min-height:56px}
.cp-safety>a:first-child{flex:.95;font-size:16px;padding-inline:20px}
.cp-safety .cp-kaan{flex:1.35;padding-inline:12px}
.cp-kaan-name{font-size:12px}
.cp-controls-open .cp-stage-avatar>div{transform:translateX(-50%)}
.cp-controls{left:var(--cp-inset);right:auto;top:calc(var(--cp-inset) + 64px);bottom:92px;width:min(400px,calc(100vw - var(--cp-panel-w) - var(--cp-inset)*3));max-height:none}
.cp-crisis{left:auto!important;right:var(--cp-inset)!important;top:var(--cp-inset);bottom:auto!important;width:var(--cp-panel-w);max-height:calc(100dvh - var(--cp-inset)*2 - 120px);overflow:hidden;display:flex;flex-direction:column}
.cp-crisis-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain}
.cp-crisis-actions{display:flex;flex-direction:column;gap:8px}
.cp-crisis-exit{display:flex;gap:8px}
.cp-kb .cp-stage-avatar>div{height:calc(var(--visual-viewport-height,100dvh)*1.04)}
.cp-kb .cp-caption-wrap{bottom:104px}
.cp-kb .cp-caption-text{display:flex;-webkit-line-clamp:none;font-size:17px;line-height:1.55;min-height:calc(2*1lh)}
}
@media (min-width:1440px){.companion-root{--cp-inset:28px;--cp-panel-w:clamp(400px,26vw,500px)}}
@media (min-width:1024px) and (max-width:1279px){.companion-root{--cp-panel-w:360px}}
.cp-stage-tools{position:absolute;z-index:45;left:12px;right:12px;top:calc(max(.75rem,env(safe-area-inset-top)) + 58px);display:flex;flex-direction:row;flex-wrap:nowrap;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}.cp-stage-tools::-webkit-scrollbar{display:none}.cp-stage-tools>*{flex-shrink:0}.cp-stage-tools button{white-space:nowrap}
.cp-segmented{display:inline-flex;overflow:hidden;border-radius:999px;border:1px solid rgba(255,255,255,.4);background:rgba(7,19,15,.78);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.cp-segmented button{min-height:44px;padding-inline:16px;font-size:14px;font-weight:700;color:#fff}
.cp-segmented button[aria-pressed="true"]{background:#e8f2e7;color:#12332e}
.cp-stage-status{display:inline-flex;align-items:center;gap:8px;border-radius:999px;background:rgba(7,19,15,.85);color:#fff;padding:6px 8px 6px 14px;font-size:13px;font-weight:600;box-shadow:0 10px 28px rgba(0,0,0,.35)}
.cp-stage-status button{min-height:44px;border-radius:999px;background:#e8f2e7;color:#12332e;padding-inline:14px;font-weight:800}
.cp-skip-link{position:absolute;left:12px;top:calc(max(.75rem,env(safe-area-inset-top)) + 58px);z-index:55}
@media (min-width:1024px){.cp-stage-tools{left:var(--cp-inset);top:calc(var(--cp-inset) + 64px)}.cp-skip-link{left:var(--cp-inset);top:calc(var(--cp-inset) + 118px)}}
@media (max-width:767px){.cp-transcript{overflow:visible;flex:none}.cp-panel-scroll{scroll-padding-bottom:36px;padding-bottom:36px}}
@supports not (backdrop-filter:blur(1px)){.cp-panel,.cp-controls{background:#122e26}.cp-caption-glass{background:#0d211b}}
.cp-lowend .cp-panel{background:rgba(10,28,22,.86)}
.cp-lowend .cp-caption-glass{background:rgba(7,19,15,.92)}
@media (prefers-reduced-transparency:reduce){.cp-panel,.cp-controls{background:#122e26;backdrop-filter:none;-webkit-backdrop-filter:none}.cp-caption-glass{background:#0d211b;backdrop-filter:none;-webkit-backdrop-filter:none}.cp-ambient img{display:none}}
@media (forced-colors:active){.cp-ambient{display:none}.cp-panel,.cp-controls{background:Canvas;color:CanvasText;border:1px solid ButtonText;backdrop-filter:none;-webkit-backdrop-filter:none}.cp-caption-glass{background:Canvas;color:CanvasText;border:1px solid CanvasText;backdrop-filter:none;-webkit-backdrop-filter:none}}
`;

/**
 * Crisis pills: 999 first (single visible tel:999), then Kaan Pete
 * Roi with number + honest hours. Shrinkable Kaan pill (min-w-0,
 * extra flex share, number unbroken, hours may wrap inside the pill)
 * keeps both fully inside 360/390px in EN and BN, sticky above all.
 */
function CrisisPills({ tr }: { tr: Tr }) {
  return (
    <div
      className="sticky top-2 z-50 mx-auto mb-2 flex w-full max-w-xl min-w-0 items-stretch gap-2 rounded-full bg-[var(--cp-stage-deep)] p-1 shadow-lg ring-1 ring-white/25"
      role="region"
      aria-label={tr('Urgent help', 'জরুরি সাহায্য')}
    >
      <a
        id="companion-call-999"
        href="tel:999"
        aria-label={tr(
          'Call 999 now, Bangladesh emergency number, free, 24 hours',
          'এখনই ৯৯৯-এ কল করুন, বাংলাদেশের জরুরি নম্বর, ফ্রি, ২৪ ঘণ্টা',
        )}
        className="flex min-h-[52px] flex-[.95] items-center justify-center whitespace-nowrap rounded-full bg-[var(--cp-red)] px-5 text-base font-extrabold text-white shadow-sm"
      >
        {tr('Call 999', '৯৯৯-এ কল করুন')}
      </a>
      <a
        href="tel:+8809612119911"
        aria-label={tr(
          'Kaan Pete Roi 09612-119911, available daily from 3pm to 3am, call charges may apply',
          'কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত, কল চার্জ প্রযোজ্য হতে পারে',
        )}
        className="flex min-h-[52px] min-w-0 flex-[1.35] items-center justify-center rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-3 py-1 text-center text-xs font-semibold leading-snug text-[var(--cp-ink)]"
      >
        <span className="flex min-w-0 flex-col items-center justify-center leading-tight">
          <span className="cp-kaan-line">
            <span className="cp-kaan-name">
              {tr('Kaan Pete Roi', 'কান পেতে রই')}
            </span>{' '}
            <span className="cp-kaan-num">09612-119911</span>
          </span>
          <span className="cp-kaan-hours text-[11px] font-medium opacity-80">
            {tr('daily 3pm–3am', 'প্রতিদিন বিকেল ৩টা–রাত ৩টা')}
          </span>
        </span>
      </a>
    </div>
  );
}

function LanguageToggle({
  language,
  setLanguage,
  tr,
  compact = false,
  fullWidth = false,
}: {
  language: 'en' | 'bn';
  setLanguage: (lang: 'en' | 'bn') => void;
  tr: Tr;
  compact?: boolean;
  fullWidth?: boolean;
}) {
  const toggle = (
    <span
      className={`${fullWidth ? 'flex w-full' : 'inline-flex shrink-0'} overflow-hidden rounded-full border text-[13px] font-semibold ${compact || fullWidth ? 'border-white/35 bg-black/60 text-white backdrop-blur' : 'border-[var(--cp-border)]'}`}
      role="radiogroup"
      aria-label={tr('Language', 'ভাষা')}
    >
      {(['en', 'bn'] as const).map((lang) => (
        <button
          key={lang}
          type="button"
          role="radio"
          aria-checked={language === lang}
          onClick={() => setLanguage(lang)}
          className={`min-h-[44px] px-3 ${fullWidth ? 'flex-1' : ''} ${
            language === lang
              ? 'bg-[#e8f2e7] font-bold text-[#12332e]'
              : compact || fullWidth
                ? 'text-white'
                : 'bg-[var(--cp-surface)] text-[var(--cp-ink)]'
          }`}
        >
          {lang === 'en' ? (compact ? 'EN' : 'English') : 'বাংলা'}
        </button>
      ))}
    </span>
  );
  if (compact || fullWidth) return toggle;
  return (
    <div className="mx-auto mb-2 flex w-full max-w-xl items-center justify-between gap-2">
      <p className="min-w-0 truncate text-[13px] font-semibold text-[#d8e6dc]">
        {tr('AI companion', 'এআই সঙ্গী')}
      </p>
      {toggle}
    </div>
  );
}

/**
 * Normal state safety cluster: exactly one tel:999 + one Kaan Pete
 * Roi pill. Mobile: full-width row above the composer. Desktop:
 * quiet fixed cluster bottom-left of the stage (CSS .cp-safety).
 * Unmounts in crisis, where the popup carries the single tel:999.
 */
function SafetyCluster({ tr }: { tr: Tr }) {
  return (
    <div
      className="cp-safety"
      role="region"
      aria-label={tr('Urgent help', 'জরুরি সাহায্য')}
    >
      <a
        id="companion-call-999"
        href="tel:999"
        aria-label={tr(
          'Call 999 now, Bangladesh emergency number, free, 24 hours',
          'এখনই ৯৯৯-এ কল করুন, বাংলাদেশের জরুরি নম্বর, ফ্রি, ২৪ ঘণ্টা',
        )}
        className="flex min-h-[52px] flex-[1.05] items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--cp-red)] px-5 text-base font-extrabold text-white shadow-lg ring-1 ring-white/40"
      >
        <span aria-hidden className="cp-phone-icon">
          ☎
        </span>
        {tr('Call 999', '৯৯৯-এ কল করুন')}
      </a>
      <a
        href="tel:+8809612119911"
        aria-label={tr(
          'Kaan Pete Roi 09612-119911, available daily from 3pm to 3am, call charges may apply',
          'কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত, কল চার্জ প্রযোজ্য হতে পারে',
        )}
        className="cp-kaan flex min-h-[52px] min-w-0 flex-1 items-center justify-center rounded-full px-2 py-1 text-center text-[11px] font-semibold leading-snug shadow-sm"
      >
        <span className="flex min-w-0 flex-col items-center justify-center leading-tight">
          <span className="cp-kaan-line">
            <span className="cp-kaan-name">
              {tr('Kaan Pete Roi', 'কান পেতে রই')}
            </span>{' '}
            <span className="cp-kaan-num">09612-119911</span>
          </span>
          <span className="cp-kaan-hours text-[11px] font-medium opacity-80">
            {tr('daily 3pm–3am', 'প্রতিদিন বিকেল ৩টা–রাত ৩টা')}
          </span>
        </span>
      </a>
    </div>
  );
}

/** Compare streamed vs final sentences without punctuation/space noise. */
function speechKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const COMPANION_PRACTICE_SESSIONS: readonly {
  id: 'breathing' | 'grounding' | 'release';
  title: { en: string; bn: string };
  script: { en: string; bn: string };
}[] = [
  {
    id: 'breathing',
    title: { en: '4–6 calm breathing', bn: '৪–৬ শান্ত শ্বাস অনুশীলন' },
    script: {
      en: 'Let us take one quiet minute together. Breathe in gently through your nose for four counts. One. Two. Three. Four. Now breathe out slowly through your mouth for six counts. One. Two. Three. Four. Five. Six. Again, inhale softly. One. Two. Three. Four. Exhale slowly and let your shoulders settle. One. Two. Three. Four. Five. Six. You do not need to force anything.',
      bn: 'চলুন এক মিনিট শান্তভাবে একসাথে থাকি। নাক দিয়ে ধীরে চার গুনতে গুনতে শ্বাস নিন। এক। দুই। তিন। চার। এবার মুখ দিয়ে ধীরে ছয় গুনতে গুনতে শ্বাস ছাড়ুন। এক। দুই। তিন। চার। পাঁচ। ছয়। আবার নরমভাবে শ্বাস নিন। এক। দুই। তিন। চার। ধীরে শ্বাস ছাড়ুন এবং কাঁধ দুটি নামতে দিন। এক। দুই। তিন। চার। পাঁচ। ছয়। কোনো কিছু জোর করার দরকার নেই।',
    },
  },
  {
    id: 'grounding',
    title: { en: '5–4–3–2–1 grounding', bn: '৫–৪–৩–২–১ গ্রাউন্ডিং' },
    script: {
      en: 'Look around softly and notice five things you can see right now. Feel four things touching your skin, like your feet on the floor or fabric. Listen for three quiet sounds near or far. Notice two gentle scents if you can. Take one slow breath out and feel the support beneath you.',
      bn: 'চারপাশে আলতো করে তাকান এবং এখন দেখতে পাচ্ছেন এমন পাঁচটি জিনিস লক্ষ্য করুন। আপনার ত্বকে স্পর্শ করছে এমন চারটি জিনিস অনুভব করুন, যেমন মেঝেতে পায়ের পাতা। কাছের বা দূরের তিনটি মৃদু শব্দ শুনুন। সম্ভব হলে দুটি হালকা গন্ধ লক্ষ্য করুন। এবার ধীরে একটি শ্বাস ছাড়ুন এবং নিচের অবলম্বনটি অনুভব করুন।',
    },
  },
  {
    id: 'release',
    title: { en: 'Shoulder & jaw release', bn: 'কাঁধ ও চোয়াল শিথিলকরণ' },
    script: {
      en: 'Rest your hands loosely in your lap. Gently unclench your jaw and let your tongue drop softly away from the roof of your mouth. Lift your shoulders a tiny bit as you breathe in, then let them melt down as you breathe out. Notice the small difference between tight and relaxed.',
      bn: 'হাত দুটি আলতো করে কোলে রাখুন। ধীরে চোয়ালের চাপ ছেড়ে দিন এবং জিভটা মুখের তালু থেকে নরমভাবে নামতে দিন। শ্বাস নেওয়ার সময় কাঁধ দুটি সামান্য তুলুন, আর শ্বাস ছাড়ার সময় নরমভাবে নিচে নামতে দিন। টানটান আর শিথিল অবস্থার ছোট পার্থক্যটা লক্ষ্য করুন।',
    },
  },
];

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const toLangDigit = (n: number, lang: CompanionLang): string =>
  lang === 'bn'
    ? String(n)
        .split('')
        .map((ch) => BN_DIGITS[Number(ch)] ?? ch)
        .join('')
    : String(n);

function BreathCountCue({
  language,
  paused,
}: {
  language: CompanionLang;
  paused: boolean;
}) {
  // 10-second calm cycle: 4s inhale (1–4), 6s exhale (1–6).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => setTick((t) => (t + 1) % 10), 1000);
    return () => window.clearInterval(id);
  }, [paused]);
  const inhaling = tick < 4;
  const count = inhaling ? tick + 1 : tick - 3;
  const total = inhaling ? 4 : 6;
  return (
    <div
      className="cp-breath-cue"
      role="status"
      data-testid="companion-breath-count"
    >
      <span aria-hidden className="cp-breath-dot" />
      <span className="tabular-nums">
        {language === 'bn'
          ? `${inhaling ? 'শ্বাস নিন' : 'শ্বাস ছাড়ুন'} · ${toLangDigit(count, 'bn')} / ${toLangDigit(total, 'bn')}`
          : `${inhaling ? 'In' : 'Out'} · ${count} / ${total}`}
      </span>
    </div>
  );
}

function StreamingCaption({
  fallbackText,
  clockRef,
  highlightOn,
  reducedMotion,
}: {
  fallbackText: string;
  clockRef: React.RefObject<SpeechTimelineClock>;
  highlightOn: boolean;
  reducedMotion: boolean;
}) {
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const phraseElsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const [segKey, setSegKey] = useState<{
    index: number;
    text: string;
    phrases: string[];
  }>(() => ({ index: -1, text: fallbackText, phrases: [fallbackText] }));

  useEffect(() => {
    let raf = 0;
    let lastSegIdx = -2;
    let lastSegText = '';
    let lastPhraseIdx = -2;
    let lastSampleAt = 0;

    const tick = (now: number) => {
      // Throttle DOM writes calmly (~20 Hz) — zero per-frame React state updates.
      if (now - lastSampleAt >= 48) {
        lastSampleAt = now;
        const snap = clockRef.current.snapshot();
        const seg = snap.segment;
        const segIdx = seg ? seg.index : -1;
        const text = seg ? seg.displayText : fallbackText;
        if (segIdx !== lastSegIdx || text !== lastSegText) {
          lastSegIdx = segIdx;
          lastSegText = text;
          lastPhraseIdx = -2;
          setSegKey({
            index: segIdx,
            text,
            phrases:
              seg && seg.phrases.length > 0
                ? seg.phrases.map((p) => p.text)
                : [text],
          });
        }
        const phraseIdx =
          highlightOn && snap.phraseIndex >= 0 ? snap.phraseIndex : -1;
        if (phraseIdx !== lastPhraseIdx) {
          lastPhraseIdx = phraseIdx;
          containerRef.current?.setAttribute(
            'data-active-phrase',
            String(phraseIdx),
          );
          containerRef.current?.setAttribute(
            'data-segment-index',
            String(segIdx),
          );
          phraseElsRef.current.forEach((el, i) => {
            if (!el) return;
            if (i === phraseIdx) el.classList.add('cp-phrase-active');
            else el.classList.remove('cp-phrase-active');
          });
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [clockRef, fallbackText, highlightOn]);

  return (
    <span
      ref={containerRef}
      data-segment-index={segKey.index}
      data-active-phrase="-1"
      className={reducedMotion ? undefined : 'cp-enter'}
    >
      {segKey.phrases.map((phrase, i) => (
        <span key={`${segKey.index}-${i}`}>
          {i > 0 ? ' ' : ''}
          <span
            ref={(el) => {
              phraseElsRef.current[i] = el;
            }}
            className={highlightOn ? 'cp-phrase' : undefined}
          >
            {phrase}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Live conversation state: listening / thinking / speaking, always
 *  legible at a glance (icon + words, never colour alone). */
function LiveStatePill({
  state,
  name,
  tr,
}: {
  state: 'listening' | 'thinking' | 'speaking' | 'interrupted';
  name: string;
  tr: Tr;
}) {
  return (
    <p
      aria-hidden
      className="cp-live-state mx-auto flex w-fit items-center gap-2.5 rounded-full bg-black/55 px-4 py-2 text-[13px] font-semibold text-white shadow-lg ring-1 ring-white/25 backdrop-blur"
    >
      {state === 'speaking' && (
        <span aria-hidden className="flex items-center gap-[3px]">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className="cp-eq-bar"
              style={{ animationDelay: `${i * 0.14}s` }}
            />
          ))}
        </span>
      )}
      {state === 'listening' && (
        <span
          aria-hidden
          className="cp-listening-ring h-2.5 w-2.5 rounded-full bg-red-400"
        />
      )}
      {state === 'thinking' && (
        <span aria-hidden className="flex items-center gap-1">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="cp-think-dot"
              style={{ animationDelay: `${i * 0.18}s` }}
            />
          ))}
        </span>
      )}
      {state === 'listening'
        ? tr(`${name} is listening…`, `${name} শুনছে…`)
        : state === 'speaking'
          ? tr(
              `${name} is speaking · synthetic voice`,
              `${name} বলছে · কৃত্রিম কণ্ঠ`,
            )
          : state === 'interrupted'
            ? tr(`${name} paused — go ahead`, `${name} থেমেছে — বলুন`)
            : tr(`${name} is thinking…`, `${name} ভাবছে…`)}
    </p>
  );
}

function AiDisclosure({ tr, dark = false }: { tr: Tr; dark?: boolean }) {
  return (
    <p
      className={`text-center text-[13px] font-medium leading-relaxed ${
        dark ? 'text-[#c9d8c6]' : 'text-[var(--cp-muted)]'
      }`}
    >
      {tr(
        'AI companion — not a real person, counsellor, psychologist, or emergency service. Both voices are computer-generated.',
        'এআই সঙ্গী — আসল মানুষ, কাউন্সেলর, মনোবিজ্ঞানী বা জরুরি সেবা নয়। দুটি কণ্ঠই কম্পিউটারে তৈরি।',
      )}
    </p>
  );
}

/** Help / About: full sections+FAQ from helpContent (lazy chunk),
 *  in-sheet search EN/BN/Roman (query never logged/sent), crisis
 *  footer first. Single tel:999 stays in sticky pills above. */
function HelpSection({ tr, language }: { tr: Tr; language: 'en' | 'bn' }) {
  const [query, setQuery] = useState('');
  // Help copy is a separate lazy chunk: it loads only when help is
  // opened, keeping it out of the companion first-paint bundle.
  const [help, setHelp] = useState<{
    sections: HelpSectionContent[];
    faq: HelpFaqContent[];
  } | null>(null);
  useEffect(() => {
    let live = true;
    void import('./helpContent').then((m) => {
      if (live) setHelp({ sections: m.HELP_SECTIONS, faq: m.HELP_FAQ });
    });
    return () => {
      live = false;
    };
  }, []);
  const q = query.trim().toLowerCase();
  const match = (texts: string[]) => {
    if (!q) return true;
    const hay = texts.join(' ').toLowerCase();
    return q.split(/\s+/).some((tok) => hay.includes(tok));
  };
  const sections = (help?.sections ?? []).filter((sec) =>
    match([
      sec.title.en,
      sec.title.bn,
      ...sec.body.en,
      ...sec.body.bn,
      ...sec.keywords,
    ]),
  );
  const faq = (help?.faq ?? []).filter((f) => match([f.q.en, f.q.bn, f.a.en, f.a.bn]));
  return (
    <section
      aria-label={tr('About Joya and Joy', 'জয়া ও জয় সম্পর্কে')}
      className="mt-5 w-full rounded-3xl bg-[var(--cp-surface)] p-4 ring-1 ring-[var(--cp-border)]"
    >
      <h2 className="text-base font-bold text-[var(--cp-ink)]">
        {tr('About Joya and Joy', 'জয়া ও জয় সম্পর্কে')}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-[var(--cp-muted)]">
        {tr(
          'Kaan Pete Roi: 09612-119911, every day 3pm–3am, call charges may apply. The red button above is for emergencies.',
          'কান পেতে রই: 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা, কল চার্জ প্রযোজ্য হতে পারে। উপরের লাল বোতামটি জরুরি অবস্থার জন্য।',
        )}
      </p>
      <label className="mt-3 block">
        <span className="sr-only">{tr('Search help', 'সাহায্যে খুঁজুন')}</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr(
            'Search help — try “mic”, “privacy”, “voice kivabe”',
            'সাহায্যে খুঁজুন — যেমন “মাইক”, “গোপনীয়তা”, “mic privacy”',
          )}
          className="min-h-[48px] w-full rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface-solid)] px-4 text-base text-[var(--cp-ink)]"
        />
      </label>
      {help !== null && sections.length === 0 && faq.length === 0 && (
        <p role="status" className="mt-3 text-sm text-[var(--cp-muted)]">
          {tr(
            'Nothing matched that search. The call buttons above still work, and you can clear the search to see all help.',
            'এই খোঁজে কিছু পাওয়া যায়নি। উপরের কল বাটনগুলো এখনও কাজ করছে, আর খোঁজ মুছে দিলে সব সাহায্য দেখতে পাবেন।',
          )}
        </p>
      )}
      {sections.map((sec) => (
        <details key={sec.id} id={`companion-help-${sec.id}`} className="mt-1">
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-[var(--cp-ink)]">
            {sec.title[language]}
          </summary>
          {sec.body[language].map((para, i) => (
            <p
              key={i}
              className="pb-2 text-sm leading-relaxed text-[var(--cp-muted)]"
            >
              {para}
            </p>
          ))}
        </details>
      ))}
      {faq.length > 0 && (
        <h3 className="mt-3 text-sm font-bold text-[var(--cp-ink)]">
          {tr('Common questions', 'সাধারণ প্রশ্ন')}
        </h3>
      )}
      {faq.map((f) => (
        <details key={f.id} className="mt-1">
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-[var(--cp-ink)]">
            {f.q[language]}
          </summary>
          <p className="pb-2 text-sm leading-relaxed text-[var(--cp-muted)]">
            {f.a[language]}
          </p>
        </details>
      ))}
    </section>
  );
}

function CitationSheet({
  citation,
  name,
  tr,
  onClose,
}: {
  citation: Citation;
  name: string;
  tr: Tr;
  onClose: () => void;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useModalDialog(sheetRef, onClose, closeRef);
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={citation.title}
        className="companion-root max-h-[80dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-[var(--cp-surface-solid)] p-5 pb-8 text-[var(--cp-ink)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-bold">{citation.title}</h2>
        <p className="mt-1 flex flex-wrap gap-1 text-xs font-semibold text-[var(--cp-muted)]">
          <span className="rounded-full bg-[var(--cp-chip)] px-2 py-1">
            {citation.language === 'bn' ? 'বাংলা' : 'EN'}
          </span>
          {citation.category && (
            <span className="rounded-full bg-[var(--cp-chip)] px-2 py-1">
              {citation.category}
            </span>
          )}
          <span className="rounded-full bg-[var(--cp-chip)] px-2 py-1">
            {citation.source}
          </span>
        </p>
        {citation.excerpt && (
          <blockquote className="mt-3 border-l-4 border-[var(--cp-accent)] pl-3 text-sm leading-relaxed">
            {citation.excerpt}
          </blockquote>
        )}
        <p className="mt-3 text-xs leading-relaxed text-[var(--cp-muted)]">
          {tr(
            `${name} may rephrase this, but the steps and safety notes must stay the same. Sources come from the app library, never your journal or private data.`,
            `${name} এটা নিজের ভাষায় বলতে পারে, কিন্তু ধাপ ও নিরাপত্তার কথা একই থাকতে হবে। সূত্র অ্যাপের লাইব্রেরি থেকে আসে, আপনার জার্নাল বা ব্যক্তিগত তথ্য থেকে কখনো নয়।`,
          )}
        </p>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="mt-4 min-h-[44px] w-full rounded-full bg-[var(--cp-primary)] text-sm font-bold text-[var(--cp-on-primary)]"
        >
          {tr('Back to chat', 'চ্যাটে ফিরে যান')}
        </button>
      </div>
    </div>
  );
}

export default function CompanionPrototype({
  onClose,
  exitKind = 'back',
}: { onClose?: () => void; exitKind?: CompanionExitKind } = {}) {
  const { language, roman, setLanguage, tr } = useLanguage();

  // No who/lang deep-link params: a shared link must never choose a
  // companion or language for the user (nothing pre-selected).
  const [choice, setChoice] = useState<CompanionId | null>(() =>
    readCompanionChoice(),
  );
  /** Chooser pending pick: nothing pre-selected, Continue confirms. */
  const [pending, setPending] = useState<CompanionId | null>(null);
  const [showChooser, setShowChooser] = useState(false);
  const [historyLangNote, setHistoryLangNote] = useState<'en' | 'bn' | null>(
    null,
  );
  const [prefs, setPrefs] = useState<CompanionPrefs>(() => {
    const stored = readCompanionPrefs();
    const osReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    const saveData =
      conn?.saveData === true ||
      conn?.effectiveType === 'slow-2g' ||
      conn?.effectiveType === '2g';
    let hasStored: boolean;
    try {
      hasStored = localStorage.getItem(companionPrefsStorageKey()) !== null;
    } catch {
      hasStored = false;
    }
    // OS signals are first-run defaults only; once the user toggles
    // anything, their stored choice wins (toggles must not fight OS).
    return hasStored
      ? stored
      : {
          ...stored,
          reducedMotion: stored.reducedMotion || Boolean(osReduced),
          lowData: stored.lowData || Boolean(saveData),
        };
  });
  // Whether prefs were already stored before this mount: auto-on
  // must never flip a stored muted/onlineVoice choice, and a
  // returning user gets no greeting blast (resolveVoiceAutoOn).
  const [hasStoredPrefs, setHasStoredPrefs] = useState<boolean>(() => {
    try {
      return localStorage.getItem(companionPrefsStorageKey()) !== null;
    } catch {
      return false;
    }
  });
  // First-send AI consent: nothing leaves the device until answered.
  // The pending text is held in memory only and sent after the choice.
  const [aiConsentOpen, setAiConsentOpen] = useState(false);
  const aiPendingSendRef = useRef<string | null>(null);
  /** Chooser voice consent: auto-on is the highlighted default, the
   *  consent copy sits above Continue, and Continue is the gesture. */
  const [voiceStartChoice, setVoiceStartChoice] =
    useState<VoiceStartChoice>('start-with-voice');
  const [expression, setExpression] = useState<AvatarExpression>('smile');
  const [emotion, setEmotion] =
    useState<NonNullable<CompanionTurnResult['emotion']>>('warm');
  const [speaking, setSpeaking] = useState(false);
  const [caption, setCaption] = useState('');
  // Caption provenance so a language switch re-derives fixed/script
  // captions in the new language (never Bangla caption under English
  // UI or vice versa); free-text replies clear instead of mismatching.
  const captionSourceRef = useRef<
    | { kind: 'fixed'; line: FixedLineKind }
    | { kind: 'script'; line: ScriptLine }
    | { kind: 'text' }
    | null
  >(null);
  const [notice, setNoticeState] = useState<{
    en: string;
    bn: string;
    kind?: 'voice' | 'info';
  } | null>(null);
  const setNoticePair = useCallback(
    (en: string, bn: string, kind: 'voice' | 'info' = 'info') =>
      setNoticeState({ en, bn, kind }),
    [],
  );
  // Route disclosure: fired before reply text leaves the device.
  const announceRouteNotice = useCallback(
    (provider: string) => {
      if (provider === 'google-translate') {
        setNoticePair(
          'Spoken via Google Translate — its text was sent to Google. Turn off Online voice to avoid this.',
          'Google Translate দিয়ে শোনানো হচ্ছে — লেখাটি Google-এর কাছে গেছে। এড়াতে অনলাইন কণ্ঠ বন্ধ করুন।',
        );
      } else if (provider === 'device-online') {
        setNoticePair(
          'Spoken by your browser maker’s online voice — its text was sent to them. Turn off Online voice to avoid this.',
          'ব্রাউজার নির্মাতার অনলাইন কণ্ঠে শোনানো হচ্ছে — লেখাটি তাদের কাছে গেছে। এড়াতে অনলাইন কণ্ঠ বন্ধ করুন।',
        );
      } else if (provider === 'piper-local') {
        setNoticePair(
          'Spoken by the downloaded voice on this device; text stayed here.',
          'ডিভাইসে ডাউনলোড করা কণ্ঠে শোনানো হচ্ছে; লেখা ডিভাইস ছাড়েনি।',
        );
      }
    },
    [setNoticePair],
  );
  // No-voice notice: once per device+language until dismissed (§8).
  // Session-only dismissal: while voice is actually unavailable
  // the notice (and its recovery action) must come back next
  // session instead of being dismissed forever.
  const [voiceNoticeDismissed, setVoiceNoticeDismissed] = useState<string[]>(
    [],
  );
  const dismissNotice = useCallback(() => {
    setNoticeState((current) => {
      if (current?.kind === 'voice') {
        setVoiceNoticeDismissed((prev) =>
          Array.from(new Set([...prev, language])),
        );
      }
      return null;
    });
  }, [language]);
  // Returning user whose stored prefs never recorded a voice
  // choice (onlineVoice defaulted off) and whose device has no
  // voice for this language: replies would be silently text-only.
  // Detect that and show the one-time voice-choice banner.
  const [noDeviceVoice, setNoDeviceVoice] = useState(false);
  useEffect(() => {
    if (
      !choice ||
      prefs.onlineVoice ||
      prefs.voiceChoiceRecorded ||
      prefs.needsVoiceReconsent
    ) {
      setNoDeviceVoice(false);
      return;
    }
    let live = true;
    void primeVoices().then((voices) => {
      if (!live) return;
      const cap = detectVoiceCapability(voices, choice, language, {
        allowOnlineVoice: false,
        lowData: prefs.lowData,
      });
      setNoDeviceVoice(cap.deviceVoice === null && cap.plan[0] === 'none');
    });
    return () => {
      live = false;
    };
  }, [
    choice,
    language,
    prefs.onlineVoice,
    prefs.voiceChoiceRecorded,
    prefs.needsVoiceReconsent,
    prefs.lowData,
  ]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [crisisActive, setCrisisActive] = useState(false);
  const [crisisKind, setCrisisKind] = useState<'crisis' | 'medical'>('crisis');
  const [speechStartedAt, setSpeechStartedAt] = useState<number | undefined>(
    undefined,
  );
  const [showHelp, setShowHelp] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  // #210 scroll-linked header shrink (hysteresis in onChatScroll).
  const [chatScrolled, setChatScrolled] = useState(false);
  const [activeChip, setActiveChip] = useState<string | null>(null);
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false,
  );
  const [darkTheme, setDarkTheme] = useState(false);
  const lowEnd =
    typeof navigator !== 'undefined' &&
    (((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <=
      2 ||
      (navigator.hardwareConcurrency ?? 8) <= 4);
  const [guideMode, setGuideMode] = useState(false);
  const [, setStageVisible] = useState(true);
  const [kbOpen, setKbOpen] = useState(false);
  const [citationSheet, setCitationSheet] = useState<Citation | null>(null);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [packReady, setPackReady] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const [thinkingLong, setThinkingLong] = useState(false);
  const [betaAck, setBetaAck] = useState(() => readCompanionBetaAck());
  const [journeyScope, setJourneyScope] = useState<DataScope>(() =>
    getActiveDataScope(),
  );
  const [journey, setJourney] = useState<DayJourneyProgress>(() =>
    readDayJourneyProgress(getActiveDataScope()),
  );
  const [journeyViewingDay, setJourneyViewingDay] = useState<number | null>(
    null,
  );
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [journeyDeleteArm, setJourneyDeleteArm] = useState(false);
  const [journeyCardOpen, setJourneyCardOpen] = useState(false);
  useEffect(() => {
    if (!journeyDeleteArm) return;
    const timer = window.setTimeout(() => setJourneyDeleteArm(false), 5000);
    return () => window.clearTimeout(timer);
  }, [journeyDeleteArm]);
  useEffect(() => {
    const reread = () => {
      const scope = getActiveDataScope();
      setJourneyScope(scope);
      setJourney(readDayJourneyProgress(scope));
      setJourneyViewingDay(null);
      setJourneyOpen(false);
      setJourneyDeleteArm(false);
    };
    const onStorage = (e: StorageEvent) => {
      if (
        e.key === null ||
        e.key === dayJourneyStorageKey(getActiveDataScope())
      )
        reread();
    };
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, reread);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, reread);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const updateJourney = useCallback(
    (next: DayJourneyProgress) => {
      if (getActiveDataScope() !== journeyScope) {
        const scope = getActiveDataScope();
        setJourneyScope(scope);
        setJourney(readDayJourneyProgress(scope));
        setJourneyViewingDay(null);
        setJourneyOpen(false);
        return;
      }
      writeDayJourneyProgress(next, journeyScope);
      setJourney(next);
    },
    [journeyScope],
  );
  const nearBottomRef = useRef(true);
  const turnIdRef = useRef(0);
  // State the transcript cannot show, passed once to the turn
  // engine (flags) then consumed, so it never re-greets/repeats.
  const turnFlagsRef = useRef<{
    greeted?: boolean;
    justSwitchedLanguage?: boolean;
    justHadPanicGuide?: boolean;
    justHadMedical?: boolean;
  }>({});
  const uidRef = useRef(0);
  const nextUid = useCallback(() => `m${++uidRef.current}`, []);
  const prevMsgCountRef = useRef(0);

  // Mic state
  const [micConsentOpen, setMicConsentOpen] = useState(false);
  const [micConsented, setMicConsented] = useState(() =>
    readCompanionMicConsent(),
  );
  const [listening, setListening] = useState(false);
  // Live mic (opt-in only, never auto-started): session state is
  // separate from the remembered opt-in pref.
  const [liveMicLive, setLiveMicLive] = useState(false);
  const liveMicRef = useRef<LiveMicHandle | null>(null);
  const liveMicPendingRef = useRef(false);
  const [interim, setInterim] = useState('');
  const [review, setReview] = useState<string | null>(null);
  const [speechLang, setSpeechLang] = useState<'en' | 'bn'>(language);
  useEffect(() => setSpeechLang(language), [language]);
  // Live conversation loop state (refs: callbacks read fresh values).
  const liveMicLiveRef = useRef(false);
  const crisisActiveRef = useRef(false);
  const speakingRef = useRef(false);
  const captionRef = useRef('');
  const speechEndedAtRef = useRef<number | null>(null);
  const restartAtRef = useRef<number[]>([]);
  const lastRecErrorRef = useRef<RecognitionErrorKind | null>(null);
  const bargedInRef = useRef(false);
  const [micConsentLive, setMicConsentLive] = useState(false);
  const [aecAbsent, setAecAbsent] = useState(false);
  const prefsMutedRef = useRef(false);
  useEffect(() => {
    prefsMutedRef.current = prefs.muted;
  }, [prefs.muted]);
  const [avatar3dAttempt, setAvatar3dAttempt] = useState(0);
  const preCrisisScrollRef = useRef<number | null>(null);
  const preCrisisFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    liveMicLiveRef.current = liveMicLive;
  }, [liveMicLive]);
  useEffect(() => {
    crisisActiveRef.current = crisisActive;
  }, [crisisActive]);
  useEffect(() => {
    if (speakingRef.current && !speaking)
      speechEndedAtRef.current = performance.now();
    speakingRef.current = speaking;
  }, [speaking]);
  useEffect(() => {
    captionRef.current = caption;
  }, [caption]);
  const micSupported = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(
        (window as unknown as { SpeechRecognition?: unknown })
          .SpeechRecognition ??
        (window as unknown as { webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition,
      ),
    [],
  );

  const mouthRef = useRef(0);
  const progressRef = useRef<number | null>(null);
  const segmentProgressRef = useRef<number | null>(null);
  const audioProgressRef = useRef<number | null>(null);
  const driftMsRef = useRef(0);
  const timelineClockRef = useRef<SpeechTimelineClock>(
    createSpeechTimelineClock(),
  );
  const [speechPaused, setSpeechPaused] = useState(false);
  const [activeSpokenText, setActiveSpokenText] = useState<string | undefined>(
    undefined,
  );
  const [activeExpressionState, setActiveExpressionState] =
    useState<CompanionExpressionState>('idle');
  const debugMode = useMemo(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('companionDebug') === '1',
    [],
  );
  const speechRef = useRef<SpeechHandle | null>(null);
  const sentenceQueueRef = useRef<SentenceQueue | null>(null);
  const latencyRef = useRef<LatencyTrace | null>(null);
  const lastReplayRef = useRef<LastReplay | null>(null);
  const [hasReplay, setHasReplay] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const interruptedTimerRef = useRef<number | null>(null);
  const [avatar3dStatus, setAvatar3dStatus] = useState<
    | 'idle'
    | 'loading'
    | 'ready'
    | 'error'
    | 'blocked-low-data'
    | 'blocked-offline'
  >('idle');
  const setLastReplay = useCallback((next: LastReplay | null) => {
    lastReplayRef.current = next;
    setHasReplay(next !== null);
  }, []);
  const clearInterrupted = useCallback(() => {
    if (interruptedTimerRef.current !== null) {
      window.clearTimeout(interruptedTimerRef.current);
      interruptedTimerRef.current = null;
    }
    setInterrupted(false);
  }, []);
  const markInterrupted = useCallback(() => {
    if (interruptedTimerRef.current !== null) {
      window.clearTimeout(interruptedTimerRef.current);
    }
    setInterrupted(true);
    interruptedTimerRef.current = window.setTimeout(() => {
      interruptedTimerRef.current = null;
      setInterrupted(false);
    }, 1800);
  }, []);
  useEffect(() => () => clearInterrupted(), [clearInterrupted]);
  useEffect(() => {
    // Gate honesty: opted-in 3D blocked by Low data/offline says so
    // instead of silently showing the picture with the toggle "on".
    if (!prefs.avatar3d || !choice) setAvatar3dStatus('idle');
    else if (prefs.lowData) setAvatar3dStatus('blocked-low-data');
    else if (!online) setAvatar3dStatus('blocked-offline');
    else
      setAvatar3dStatus((prev) =>
        prev === 'ready' || prev === 'error' ? prev : 'loading',
      );
  }, [prefs.avatar3d, prefs.lowData, online, choice]);
  useEffect(() => {
    if (speaking || listening || thinking || crisisActive) clearInterrupted();
  }, [speaking, listening, thinking, crisisActive, clearInterrupted]);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const sendRef = useRef<((text: string) => Promise<void>) | null>(null);
  const startMicRef = useRef<(() => void) | null>(null);
  const resumeListeningRef = useRef<(() => void) | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const crisisHeadingRef = useRef<HTMLElement | null>(null);
  const pressAtRef = useRef(0);
  const wasListeningRef = useRef(false);
  const tallestRef = useRef(0);

  const profile = choice ? COMPANIONS[choice] : null;
  const name = profile?.name[language] ?? '';
  // Portrait alt (#566): original AI companion, never a real person or
  // counsellor; does not repeat the visible name/AI-pill caption.
  const portraitAlt = tr(
    `Illustrated portrait of ${name}, an original AI companion — not a real person`,
    `${name} — মূল এআই সঙ্গীর আঁকা ছবি, প্রকৃত মানুষ নন`,
  );

  const stopSpeech = useCallback(() => {
    sentenceQueueRef.current?.stop();
    sentenceQueueRef.current = null;
    speechRef.current?.stop();
    speechRef.current = null;
    // Only cancel when actually speaking/queued: an idle cancel()
    // immediately before the next speak() makes Chrome drop it.
    cancelSpeechSynthesisSafely();
    timelineClockRef.current.stop();
    mouthRef.current = 0;
    progressRef.current = null;
    segmentProgressRef.current = null;
    audioProgressRef.current = null;
    driftMsRef.current = 0;
    setSpeechPaused(false);
    setSpeaking(false);
    setActiveSpokenText(undefined);
    setSpeechStartedAt(undefined);
    resumeListeningRef.current?.();
  }, []);

  const togglePauseSpeech = useCallback(() => {
    const snap = timelineClockRef.current.snapshot();
    if (snap.status === 'playing') {
      timelineClockRef.current.pause();
      speechRef.current?.pause?.();
      mouthRef.current = 0;
      setSpeechPaused(true);
    } else if (snap.status === 'paused' && speechPaused) {
      timelineClockRef.current.resume();
      speechRef.current?.resume?.();
      setSpeechPaused(false);
    }
  }, [speechPaused]);

  // Keep shared timeline flags locked to live companion state.
  useEffect(() => {
    timelineClockRef.current.setFlags({
      muted: prefs.muted,
      captionOnly: prefs.muted || !prefs.captionsOn,
      loading: thinking,
      crisisPopup: crisisActive,
      offline: !online,
      error: Boolean(notice?.kind === 'voice'),
      listening,
      thinking,
    });
    if (prefs.muted || crisisActive) {
      mouthRef.current = 0;
    }
    if (!speaking && !speechPaused) {
      const nextIdle = resolveIdleExpression({
        crisisPopup: crisisActive,
        offline: !online,
        error: Boolean(notice?.kind === 'voice'),
        listening,
        thinking,
      });
      setActiveExpressionState((prev) => (prev === nextIdle ? prev : nextIdle));
    }
  }, [
    prefs.muted,
    prefs.captionsOn,
    thinking,
    crisisActive,
    online,
    notice,
    listening,
    speaking,
    speechPaused,
  ]);

  // Single clock driver: updates segmentProgressRef + gates mouth on pauses,
  // and updates React only on discrete segment/expression boundary changes.
  useEffect(() => {
    if (!speaking) return;
    let raf = 0;
    let lastSpoken = '';
    let lastExpr: CompanionExpressionState | '' = '';
    const tick = () => {
      const snap = timelineClockRef.current.snapshot();
      segmentProgressRef.current = snap.mouthAllowed
        ? snap.segmentProgress
        : snap.status === 'paused'
          ? snap.segmentProgress
          : null;
      if (!snap.mouthAllowed) mouthRef.current = 0;
      const segSpoken = snap.segment?.spokenText ?? '';
      if (segSpoken && segSpoken !== lastSpoken) {
        lastSpoken = segSpoken;
        setActiveSpokenText(segSpoken);
      }
      if (snap.expressionState !== lastExpr) {
        lastExpr = snap.expressionState;
        setActiveExpressionState(snap.expressionState);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speaking]);

  const recGenRef = useRef(0);
  const interimRef = useRef('');
  const stopMic = useCallback((opts: { promoteInterim?: boolean } = {}) => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    // Generation guard: late onresult/onend after Stop must not
    // resurrect review/crisis. Interim words are promoted below.
    recGenRef.current += 1;
    try {
      recognitionRef.current?.stop();
    } catch {
      // iOS Safari / Chrome throw InvalidStateError when the engine
      // already ended; stopping again must not break cleanup.
    }
    recognitionRef.current = null;
    setListening(false);
    if (
      interimRef.current.trim() &&
      !liveMicLiveRef.current &&
      opts.promoteInterim !== false
    ) {
      const heard = interimRef.current.trim();
      setReview((existing) => existing ?? heard);
    }
    interimRef.current = '';
    setInterim('');
  }, []);

  // Mobile keyboards overlay fixed UI on iOS Safari. Before showing a
  // crisis panel or starting the mic, drop the keyboard so the single
  // tel:999 / listening state stays on screen.
  const dismissKeyboard = useCallback(() => {
    const active = document.activeElement;
    if (isEditableTarget(active)) (active as HTMLElement).blur();
  }, []);

  const stopLiveMic = useCallback(
    (reason: 'user' | 'crisis' | 'switch' = 'user') => {
      liveMicRef.current?.stop(reason);
      liveMicRef.current = null;
      setLiveMicLive(false);
    },
    [],
  );

  const stopAll = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    stopLiveMic('crisis');
    stopMic();
    setThinking(false);
    stopSpeech();
  }, [stopLiveMic, stopMic, stopSpeech]);

  const interruptTurn = useCallback(() => {
    const wasActive = Boolean(speechRef.current || abortRef.current);
    if (liveMicLiveRef.current && !crisisActiveRef.current) {
      // Live mode: Stop interrupts this turn only; the session stays
      // live and re-opens listening (explicit Live-off ends it).
      abortRef.current?.abort();
      abortRef.current = null;
      stopMic({ promoteInterim: false });
      setThinking(false);
      stopSpeech();
      if (wasActive) markInterrupted();
      window.setTimeout(() => resumeListeningRef.current?.(), 60);
      return;
    }
    stopAll();
    if (wasActive) markInterrupted();
  }, [stopAll, markInterrupted, stopMic, stopSpeech]);

  useEffect(() => stopAll, [stopAll]);

  // Escape / tab-hide stops speech, mic and any in-flight turn.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        interruptTurn();
        setCitationSheet(null);
      }
    };
    const onVis = () => {
      if (document.hidden) stopAll();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [stopAll, interruptTurn]);

  // Online/offline honest state.
  useEffect(() => {
    const on = () => {
      setOnline(true);
      setNoticePair(
        'You are back online. New AI replies are available again.',
        'আপনি আবার অনলাইনে আছেন। নতুন এআই উত্তর আবার পাওয়া যাচ্ছে।',
      );
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // Dark-theme detection for portrait dim (Avatar2D/Avatar3D darkTheme).
  useEffect(() => {
    const read = () => {
      const t = document.documentElement.dataset.theme;
      setDarkTheme(
        t === 'night' || t === 'midnight' || t === 'moss' || t === 'dusk',
      );
    };
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  // Keyboard UX: panel height uses main's --visual-viewport-height
  // (useKeyboardViewport, #338) as the single source of truth; this
  // effect only tracks kb-open (visible height drops >120px below
  // the tallest seen, reset on rotation) for portrait shrink.
  useEffect(() => {
    const vv = window.visualViewport;
    const sync = () => {
      const h = vv?.height ?? window.innerHeight;
      tallestRef.current = Math.max(tallestRef.current, h);
      setKbOpen(tallestRef.current - h > 120);
    };
    const onOrient = () => {
      tallestRef.current = 0;
      window.setTimeout(sync, 300);
    };
    sync();
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', onOrient);
    return () => {
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', onOrient);
    };
  }, []);

  // Pause portrait animation off-screen (perf budget).
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => setStageVisible(entries[0]?.isIntersecting !== false),
      { threshold: 0.05 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [choice]);

  // Corpus prewarm only after a choice exists and low-data is off:
  // the chooser never pays the download.
  useEffect(() => {
    if (choice && !prefs.lowData) prewarmCorpus({ lowData: prefs.lowData });
    if (choice) void primeVoices();
  }, [choice, prefs.lowData]);

  useEffect(() => {
    if (!choice) return;
    // One greeting utterance: caption + exactly one transcript entry.
    // Functional append is idempotent under remount/StrictMode.
    setMessages((prev) =>
      prev.length > 0
        ? prev
        : [
            {
              uid: `greeting-${choice}-0`,
              kind: 'greeting' as const,
              companion: choice,
              role: 'assistant' as const,
              text: '',
              excludeFromProvider: true,
            },
          ],
    );
    if (!messages.some((m) => m.role === 'user')) {
      captionSourceRef.current = { kind: 'fixed', line: 'greeting' };
      setCaption(fixedLineText('greeting', language, choice));
      setExpression('smile');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice]);

  // Language switch: caption + notice always match the UI language.
  // Stop any voice in the old language, re-derive fixed/script
  // captions in the new one, clear free-text captions (the reply
  // stays in the transcript). Notices are stored as EN/BN pairs and
  // re-render automatically.
  useEffect(() => {
    if (crisisActive) setShowHelp(false);
  }, [crisisActive]);
  useEffect(() => {
    if (!crisisActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      stopSpeech();
      setGuideMode(false);
      setCrisisActive(false);
      setExpression('neutral');
      // Post-render: composer is inert+hidden until React commits.
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [crisisActive, stopSpeech]);
  useEffect(() => {
    if (crisisActive || guideMode) setJourneyOpen(false);
  }, [crisisActive, guideMode]);
  const languageRef = useRef(language);
  languageRef.current = language;
  const prevLanguageRef = useRef(language);
  useEffect(() => {
    if (prevLanguageRef.current === language) return;
    prevLanguageRef.current = language;
    turnFlagsRef.current.justSwitchedLanguage = true;
    stopSpeech();
    stopMic({ promoteInterim: false });
    // Mixed-language guard: heard-but-unsent text in the old language
    // is cleared; retained history is relabelled, never silently mixed.
    setReview(null);
    setInterim('');
    interimRef.current = '';
    if (messages.some((m) => m.role === 'user')) {
      setHistoryLangNote(language === 'bn' ? 'en' : 'bn');
    }
    const src = captionSourceRef.current;
    if (crisisActive) {
      setCaption(
        crisisKind === 'medical'
          ? deterministicSafetyReply(
              {
                tier: 'none',
                physical: true,
                crisis: false,
                reasons: [],
              } as never,
              language,
            )
          : fixedLineText('crisis', language, choice ?? 'joya'),
      );
      return;
    }
    if (!choice || !src) return;
    if (src.kind === 'fixed') {
      setCaption(fixedLineText(src.line, language, choice));
    } else if (src.kind === 'script') {
      setCaption(lineText(src.line, language, choice));
    } else if (messages.length > 0) {
      captionSourceRef.current = null;
      setCaption('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // Greeting audio preload ONLY after chooser selection (never on the
  // chooser, never in low-data/offline/muted). Crisis text/999 never
  // wait for any audio.
  useEffect(() => {
    if (!choice || prefs.lowData || prefs.muted || !online) return;
    const audios = [
      COMPANIONS[choice].fixedAudio[language].greeting,
      COMPANIONS[choice].fixedAudio[language].crisis,
    ].map((src) => {
      const audio = new Audio(src);
      audio.preload = 'metadata';
      return audio;
    });
    return () => audios.forEach((a) => a.removeAttribute('src'));
  }, [choice, language, online, prefs.lowData, prefs.muted]);

  // Scroll preservation (Abid: chat must not jump down while voice
  // plays / he reads): voice + caption updates NEVER scroll. A new
  // message auto-scrolls only if the user was already near the page
  // bottom; otherwise a 'new message' pill appears and their place
  // is kept exactly.
  // Near-bottom tracks the panel scroll container (not window):
  // the transcript scrolls inside .cp-panel-scroll.
  const panelScrollRef = useRef<HTMLDivElement | null>(null);
  // #210: shrink the stage header once the reader scrolls into the
  // messages; expand again near the top. Hysteresis (enter >48px,
  // exit <8px) stops flicker, and state only changes on a crossing,
  // so scroll events never re-render per pixel. Both nested
  // scrollers feed this: whichever one actually scrolls wins.
  const onChatScroll = (scrollTop: number) => {
    // While listening/speaking the surface must not resize under the
    // reader; the shrink geometry only follows idle reading scroll.
    if (listening || speaking || thinking) return;
    setChatScrolled((prev) => (prev ? scrollTop >= 8 : scrollTop > 48));
  };
  const onPanelScroll = () => {
    const el = panelScrollRef.current;
    if (!el) return;
    onChatScroll(el.scrollTop);
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = remaining < 180;
    if (nearBottomRef.current) setNewBelow(false);
  };
  useEffect(() => {
    if (messages.length === prevMsgCountRef.current) return;
    const ownMessage = messages[messages.length - 1]?.role === 'user';
    prevMsgCountRef.current = messages.length;
    if (ownMessage || (!speaking && nearBottomRef.current)) {
      const panel = panelScrollRef.current;
      if (panel && typeof panel.scrollTo === 'function') {
        panel.scrollTo({
          top: panel.scrollHeight,
          behavior: prefs.reducedMotion ? 'auto' : 'smooth',
        });
      }
      setNewBelow(false);
    } else {
      const rect = logRef.current?.getBoundingClientRect();
      // In real browsers, only show the pill when the chat log bottom
      // is actually off-screen; in jsdom (height 0), trust nearBottomRef.
      const logOffScreen =
        !rect || rect.height === 0 || rect.bottom > window.innerHeight;
      setNewBelow(logOffScreen);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);
  // Thinking >8s honest still-thinking copy (states pack).
  useEffect(() => {
    if (!thinking) {
      setThinkingLong(false);
      return;
    }
    const t = window.setTimeout(() => setThinkingLong(true), 8000);
    return () => window.clearTimeout(t);
  }, [thinking]);

  const updatePrefs = useCallback((patch: Partial<CompanionPrefs>) => {
    setHasStoredPrefs(true);
    setPrefs((prev) => {
      const next = {
        ...prev,
        ...patch,
        prefsVersion: COMPANION_PREFS_VERSION,
      };
      writeCompanionPrefs(next);
      return next;
    });
  }, []);

  const speakFixed = useCallback(
    (
      kind: FixedLineKind,
      opts: { forceUnmuted?: boolean; lowData?: boolean } = {},
    ) => {
      unlockVoice();
      if (!choice) return;
      stopMic(); // zero overlap: TTS stops mic
      stopSpeech();
      const line = fixedLineText(kind, language, choice);
      captionSourceRef.current = { kind: 'fixed', line: kind };
      setCaption(line);
      setExpression(kind === 'greeting' ? 'smile' : 'concerned');
      setNoticeState(null);
      timelineClockRef.current.start(
        buildSpeechTimeline({
          displayText: line,
          spokenText: line,
          lang: language,
          pace:
            kind === 'greeting'
              ? 'greeting'
              : kind === 'panic-guide'
                ? 'panic-guide'
                : 'crisis',
          mode: kind,
          crisisActive: kind === 'crisis',
        }),
        // Held at 0 until real playback starts (onStart resumes);
        // muted/low-data caption-only keeps the reading clock.
        {
          awaitingAudio: !prefs.muted && !(prefs.lowData && kind !== 'crisis'),
        },
      );
      // Only the greeting is replayable; crisis/guide lines clear
      // any earlier reply so they can never be replayed online.
      setLastReplay(
        kind === 'greeting'
          ? { kind: 'fixed', line: 'greeting', onlineAllowed: false }
          : null,
      );
      if (prefs.muted && !opts.forceUnmuted) return;
      // Low-data: no fixed MP3 fetch except the crisis line.
      if ((opts.lowData ?? prefs.lowData) && kind !== 'crisis') return;
      speechRef.current = playFixedLine(
        choice,
        language,
        kind,
        {
          onAmplitude: (v) => {
            mouthRef.current = timelineClockRef.current.snapshot().mouthAllowed
              ? v
              : 0;
          },
          onProgress: (p, durMs) => {
            progressRef.current = p;
            audioProgressRef.current = p;
            const before = timelineClockRef.current.snapshot();
            timelineClockRef.current.syncAudioProgress(p, durMs);
            if (before.totalDurationMs > 0) {
              driftMsRef.current = Math.round(
                before.elapsedMs - p * before.totalDurationMs,
              );
            }
          },
          onStart: () => {
            progressRef.current = 0;
            audioProgressRef.current = 0;
            timelineClockRef.current.resume();
            const startSnap = timelineClockRef.current.snapshot();
            setSpeechPaused(false);
            setActiveSpokenText(startSnap.segment?.spokenText ?? line);
            setActiveExpressionState(startSnap.expressionState);
            setSpeechStartedAt(performance.now());
            setSpeaking(true);
          },
          onEnd: () => {
            timelineClockRef.current.end();
            progressRef.current = null;
            segmentProgressRef.current = null;
            audioProgressRef.current = null;
            mouthRef.current = 0;
            setSpeechPaused(false);
            setSpeaking(false);
            setActiveSpokenText(undefined);
            setSpeechStartedAt(undefined);
            resumeListeningRef.current?.();
          },
          onError: () =>
            setNoticePair(
              'The voice line could not load. You can read the steps below — they are the same words.',
              'ভয়েস লাইনটি লোড হয়নি। আপনি নিচের ধাপগুলো পড়তে পারেন — একই কথাই লেখা আছে।',
            ),
          onNoVoice: (outcome) =>
            setNoticePair(
              outcome === 'no-bangla-voice'
                ? 'No Bangla voice on this device — replies are shown as text.'
                : 'No English voice on this device — replies are shown as text.',
              outcome === 'no-bangla-voice'
                ? 'এই ডিভাইসে বাংলা কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।'
                : 'এই ডিভাইসে ইংরেজি কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।',
              'voice',
            ),
        },
        { allowOnlineVoice: prefs.onlineVoice },
      );
    },
    [
      choice,
      language,
      prefs.muted,
      prefs.lowData,
      prefs.onlineVoice,
      stopMic,
      stopSpeech,
      setNoticePair,
      setLastReplay,
    ],
  );

  const speakText = useCallback(
    (
      text: string,
      pace: SpeechPace = 'normal',
      displayText?: string,
      turnEmotion?: CompanionTurnResult['emotion'],
      opts: {
        allowOnlineVoice?: boolean;
        forceUnmuted?: boolean;
        recordReplay?: boolean;
        lowData?: boolean;
      } = {},
    ) => {
      // Emotion -> voice pace: concerned slows to 'gentle' (online
      // still allowed), calm-guide uses the guide pace, and a gentle
      // boundary stays device-only at crisis pace. An explicit
      // crisis/guide pace from the caller always wins.
      if (pace === 'normal' && turnEmotion) {
        pace =
          turnEmotion === 'calm-guide'
            ? 'panic-guide'
            : turnEmotion === 'gentle-boundary'
              ? 'crisis'
              : turnEmotion === 'concerned'
                ? 'gentle'
                : 'normal';
      }
      const speakLang = /[\u0980-\u09FF]/.test(text) ? 'bn' : language;
      if (!choice) return;
      stopMic(); // zero overlap: TTS stops mic
      stopSpeech();
      captionSourceRef.current = { kind: 'text' };
      // Display/spoken split: Roman Bangla bubble+caption, BN-script
      // twin spoken (never Roman to TTS, never BN caption for Roman).
      setCaption(displayText ?? text);
      setNoticeState(null);
      timelineClockRef.current.start(
        buildSpeechTimeline({
          displayText: displayText ?? text,
          spokenText: text,
          lang: speakLang,
          pace,
          emotion: turnEmotion,
          mode: turnEmotion === 'calm-guide' ? 'panic-guide' : undefined,
          crisisActive: pace === 'crisis',
        }),
        { awaitingAudio: !prefs.muted || Boolean(opts.forceUnmuted) },
      );
      // Record the exact words before the mute check so turning
      // voice on later replays this reply. Crisis pace (incl.
      // gentle-boundary) is never online-allowed on replay.
      if (opts.recordReplay !== false) {
        setLastReplay({
          kind: 'text',
          text,
          displayText,
          pace,
          emotion: turnEmotion,
          onlineAllowed: pace !== 'crisis',
        });
      }
      if (prefs.muted && !opts.forceUnmuted) return;
      const { outcome, handle } = speakDynamic(
        text,
        choice,
        speakLang,
        {
          onAmplitude: (v) => {
            mouthRef.current = timelineClockRef.current.snapshot().mouthAllowed
              ? v
              : 0;
          },
          onProgress: (p, durMs) => {
            progressRef.current = p;
            audioProgressRef.current = p;
            const before = timelineClockRef.current.snapshot();
            timelineClockRef.current.syncAudioProgress(p, durMs);
            if (before.totalDurationMs > 0) {
              driftMsRef.current = Math.round(
                before.elapsedMs - p * before.totalDurationMs,
              );
            }
          },
          onStart: () => {
            progressRef.current = 0;
            audioProgressRef.current = 0;
            timelineClockRef.current.resume();
            const startSnap = timelineClockRef.current.snapshot();
            setSpeechPaused(false);
            setActiveSpokenText(startSnap.segment?.spokenText ?? text);
            setActiveExpressionState(startSnap.expressionState);
            setSpeechStartedAt(performance.now());
            setSpeaking(true);
          },
          onEnd: () => {
            timelineClockRef.current.end();
            progressRef.current = null;
            segmentProgressRef.current = null;
            audioProgressRef.current = null;
            mouthRef.current = 0;
            setSpeechPaused(false);
            setSpeaking(false);
            setActiveSpokenText(undefined);
            setSpeechStartedAt(undefined);
          },
          onError: () =>
            setNoticePair(
              'The voice could not play this reply. The caption above has the same words, and you can keep typing or talking.',
              'এই উত্তরটি কণ্ঠে শোনানো যায়নি। উপরের ক্যাপশনে একই কথা লেখা আছে, এবং আপনি লিখে বা কথা বলে চালিয়ে যেতে পারেন।',
            ),
          onNoVoice: (outcome) =>
            setNoticePair(
              outcome === 'no-bangla-voice'
                ? 'No Bangla voice on this device — replies are shown as text.'
                : 'No English voice on this device — replies are shown as text.',
              outcome === 'no-bangla-voice'
                ? 'এই ডিভাইসে বাংলা কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।'
                : 'এই ডিভাইসে ইংরেজি কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।',
              'voice',
            ),
          onRoute: announceRouteNotice,
        },
        pace,
        {
          lowData: opts.lowData ?? prefs.lowData,
          // Explicit override wins (toggle/banner/notice just
          // turned online voice on; prefs state has not landed
          // yet). Crisis pace is still blocked inside voice.ts.
          allowOnlineVoice: opts.allowOnlineVoice ?? prefs.onlineVoice,
        },
      );
      speechRef.current = handle;
      if (outcome === 'no-bangla-voice') {
        setNoticePair(
          'No Bangla voice on this device — replies are shown as text.',
          'এই ডিভাইসে বাংলা কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।',
          'voice',
        );
      } else if (outcome === 'no-tts') {
        setNoticePair(
          'No English voice on this device — replies are shown as text.',
          'এই ডিভাইসে ইংরেজি কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।',
          'voice',
        );
      }
      return outcome;
    },
    [
      choice,
      language,
      prefs.muted,
      prefs.lowData,
      prefs.onlineVoice,
      stopMic,
      stopSpeech,
      setNoticePair,
      announceRouteNotice,
      setLastReplay,
    ],
  );

  /**
   * Streaming reply player: the first guarded sentence starts speaking
   * as soon as it arrives; later sentences queue behind it. Captions
   * show exactly the sentence being spoken, and barge-in clears both
   * the current utterance and everything pending.
   */
  const startStreamingReply = useCallback(
    (meta: CompanionStreamMeta | null): SentenceQueue | null => {
      if (!choice) return null;
      const pace: SpeechPace = meta
        ? meta.emotion === 'calm-guide'
          ? 'panic-guide'
          : meta.emotion === 'gentle-boundary'
            ? 'crisis'
            : meta.emotion === 'concerned'
              ? 'gentle'
              : 'normal'
        : 'normal';
      let activeHandle: SpeechHandle | null = null;
      let streamStarted = false;
      let streamSpeakIdx = -1;
      const seenSentences: string[] = [];
      const queue = createSentenceQueue({
        speak: (sentence, done) => {
          streamSpeakIdx += 1;
          const segIdx = streamSpeakIdx;
          captionSourceRef.current = { kind: 'text' };
          setCaption(sentence);
          setThinking(false);
          const speakLang = /[\u0980-\u09FF]/.test(sentence) ? 'bn' : language;
          if (!streamStarted) {
            streamStarted = true;
            timelineClockRef.current.start(
              buildSpeechTimeline({
                displayText: sentence,
                spokenText: sentence,
                lang: speakLang,
                pace,
                emotion: meta?.emotion,
                mode: meta?.mode,
              }),
              { awaitingAudio: !prefs.muted },
            );
          } else {
            const tl = timelineClockRef.current.getTimeline();
            if (!tl || segIdx >= tl.segments.length) {
              timelineClockRef.current.append(sentence, {
                spokenText: sentence,
                emotion: meta?.emotion,
                mode: meta?.mode,
              });
            }
            timelineClockRef.current.seekToSegment(segIdx);
          }
          if (prefs.muted) {
            activeHandle = null;
            // Caption-only: hold each sentence long enough to read.
            const timer = window.setTimeout(
              done,
              Math.min(6000, Math.max(1400, 700 + 55 * sentence.length)),
            );
            return () => window.clearTimeout(timer);
          }
          const { handle } = speakDynamic(
            sentence,
            choice,
            speakLang,
            {
              onAmplitude: (v) => {
                mouthRef.current = timelineClockRef.current.snapshot()
                  .mouthAllowed
                  ? v
                  : 0;
              },
              onProgress: (p, durMs) => {
                progressRef.current = p;
                const before = timelineClockRef.current.snapshot();
                timelineClockRef.current.syncSegmentProgress(segIdx, p, durMs);
                const after = timelineClockRef.current.snapshot();
                audioProgressRef.current =
                  after.totalDurationMs > 0
                    ? after.elapsedMs / after.totalDurationMs
                    : p;
                if (before.segment && after.segment) {
                  const segDur = Math.max(
                    1,
                    after.segment.endMs - after.segment.startMs,
                  );
                  driftMsRef.current = Math.round(
                    before.elapsedMs - (after.segment.startMs + p * segDur),
                  );
                }
              },
              onStart: () => {
                progressRef.current = 0;
                const after = timelineClockRef.current.snapshot();
                audioProgressRef.current =
                  after.totalDurationMs > 0
                    ? after.elapsedMs / after.totalDurationMs
                    : 0;
                timelineClockRef.current.resume();
                setSpeechPaused(false);
                setSpeechStartedAt(performance.now());
                setSpeaking(true);
                latencyRef.current?.mark('voice-start');
                latencyRef.current?.mark('lips');
              },
              onEnd: () => {
                activeHandle = null;
                done();
              },
              onError: () =>
                setNoticePair(
                  'The voice could not play this reply. The caption above has the same words, and you can keep typing or talking.',
                  'এই উত্তরটি কণ্ঠে শোনানো যায়নি। উপরের ক্যাপশনে একই কথা লেখা আছে, এবং আপনি লিখে বা কথা বলে চালিয়ে যেতে পারেন।',
                ),
              onNoVoice: (outcome) =>
                setNoticePair(
                  outcome === 'no-bangla-voice'
                    ? 'No Bangla voice on this device — replies are shown as text.'
                    : 'No English voice on this device — replies are shown as text.',
                  outcome === 'no-bangla-voice'
                    ? 'এই ডিভাইসে বাংলা কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।'
                    : 'এই ডিভাইসে ইংরেজি কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।',
                  'voice',
                ),
              onRoute: announceRouteNotice,
            },
            pace,
            {
              lowData: prefs.lowData,
              allowOnlineVoice: prefs.onlineVoice,
            },
          );
          activeHandle = handle;
          return () => {
            activeHandle = null;
            handle.stop();
          };
        },
        onSentence: (sentence) => {
          setThinking(false);
          latencyRef.current?.mark('first-sentence');
          // Append streaming sentences to the active timeline immediately
          // so segment timing stays visible without resetting segment 0.
          if (streamStarted && !seenSentences.includes(sentence)) {
            seenSentences.push(sentence);
            timelineClockRef.current.append(sentence, {
              spokenText: sentence,
              emotion: meta?.emotion,
              mode: meta?.mode,
            });
          } else if (!seenSentences.includes(sentence)) {
            seenSentences.push(sentence);
          }
        },
        onIdle: () => {
          activeHandle = null;
          timelineClockRef.current.end();
          progressRef.current = null;
          segmentProgressRef.current = null;
          audioProgressRef.current = null;
          mouthRef.current = 0;
          setSpeechPaused(false);
          setSpeaking(false);
          setActiveSpokenText(undefined);
          setSpeechStartedAt(undefined);
          if (sentenceQueueRef.current === queue) {
            sentenceQueueRef.current = null;
            speechRef.current = null;
          }
          latencyRef.current?.mark('done');
          latencyRef.current?.log();
          resumeListeningRef.current?.();
        },
      });
      sentenceQueueRef.current = queue;
      speechRef.current = {
        stop: () => queue.stop(),
        pause: () => activeHandle?.pause?.(),
        resume: () => activeHandle?.resume?.(),
        setVolume: (v: number) => activeHandle?.setVolume?.(v),
      };
      return queue;
    },
    [
      choice,
      language,
      prefs.muted,
      prefs.lowData,
      prefs.onlineVoice,
      setNoticePair,
      announceRouteNotice,
    ],
  );

  const enterCrisis = useCallback(
    (
      kind: 'crisis' | 'medical' = 'crisis',
      medicalReply?: string,
      displayReply?: string,
    ) => {
      // Deterministic: stop everything, panel at once, never wait for
      // audio, never auto-return. Caption always matches the audio:
      // crisis plays the fixed crisis MP3 with its exact caption;
      // medical speaks the medical reply text itself (no crisis MP3
      // under a medical bubble).
      stopAll();
      // Crisis/medical words are never recorded for replay, and
      // any earlier reply is dropped so nothing pre-crisis can
      // be replayed through an online route afterwards.
      setLastReplay(null);
      // Dismiss the phone keyboard first: the crisis popup is fixed
      // above the composer, and on iOS the overlay keyboard would
      // otherwise cover the only visible tel:999.
      dismissKeyboard();
      setKbOpen(false);
      preCrisisScrollRef.current = panelScrollRef.current?.scrollTop ?? null;
      preCrisisFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setReview(null);
      // Blur composer so the keyboard closes and the card settles
      // into mouth-safe geometry (focus moves to Call 999 below).
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
      setCrisisKind(kind);
      setCrisisActive(true);
      setExpression('concerned');
      window.setTimeout(() => crisisHeadingRef.current?.focus(), 50);
      if (!choice) return;
      if (kind === 'medical' && medicalReply) {
        captionSourceRef.current = { kind: 'text' };
        setCaption(displayReply ?? medicalReply);
        timelineClockRef.current.start(
          buildSpeechTimeline({
            displayText: displayReply ?? medicalReply,
            spokenText: medicalReply,
            lang: /[\u0980-\u09FF]/.test(medicalReply) ? 'bn' : language,
            pace: 'crisis',
            mode: 'medical',
            crisisActive: true,
          }),
          { awaitingAudio: !prefs.muted },
        );
        if (!prefs.muted) {
          const { outcome, handle } = speakDynamic(
            medicalReply,
            choice,
            /[\u0980-\u09FF]/.test(medicalReply) ? 'bn' : language,
            {
              onAmplitude: (v) => {
                mouthRef.current = timelineClockRef.current.snapshot()
                  .mouthAllowed
                  ? v
                  : 0;
              },
              onProgress: (p, durMs) => {
                progressRef.current = p;
                audioProgressRef.current = p;
                timelineClockRef.current.syncAudioProgress(p, durMs);
              },
              onStart: () => {
                progressRef.current = 0;
                audioProgressRef.current = 0;
                timelineClockRef.current.resume();
                setSpeechPaused(false);
                setSpeechStartedAt(performance.now());
                setSpeaking(true);
              },
              onEnd: () => {
                timelineClockRef.current.end();
                progressRef.current = null;
                segmentProgressRef.current = null;
                audioProgressRef.current = null;
                mouthRef.current = 0;
                setSpeechPaused(false);
                setSpeaking(false);
                setActiveSpokenText(undefined);
                setSpeechStartedAt(undefined);
              },
              onError: () =>
                setNoticePair(
                  'Voice could not play — please read the words above and use the red Call 999 button.',
                  'ভয়েস চালানো যায়নি — অনুগ্রহ করে উপরের লেখা পড়ুন এবং লাল ৯৯৯ কল বোতামটি ব্যবহার করুন।',
                ),
            },
            'crisis',
            { lowData: prefs.lowData, allowOnlineVoice: false },
          );
          speechRef.current = handle;
          if (outcome !== 'speaking') {
            setNoticePair(
              'Voice could not play — please read the words above and use the red Call 999 button.',
              'ভয়েস চালানো যায়নি — অনুগ্রহ করে উপরের লেখা পড়ুন এবং লাল ৯৯৯ কল বোতামটি ব্যবহার করুন।',
            );
          }
        }
        return;
      }
      const crisisText =
        displayReply ?? fixedLineText('crisis', language, choice);
      captionSourceRef.current = { kind: 'fixed', line: 'crisis' };
      setCaption(crisisText);
      timelineClockRef.current.start(
        buildSpeechTimeline({
          displayText: crisisText,
          spokenText: crisisText,
          lang: displayReply ? 'bn' : language,
          pace: 'crisis',
          mode: 'crisis',
          crisisActive: true,
        }),
        { awaitingAudio: !prefs.muted },
      );
      if (!prefs.muted) {
        speechRef.current = playFixedLine(
          choice,
          displayReply ? 'bn' : language,
          'crisis',
          {
            onAmplitude: (v) => {
              mouthRef.current = timelineClockRef.current.snapshot()
                .mouthAllowed
                ? v
                : 0;
            },
            onProgress: (p, durMs) => {
              progressRef.current = p;
              audioProgressRef.current = p;
              timelineClockRef.current.syncAudioProgress(p, durMs);
            },
            onStart: () => {
              progressRef.current = 0;
              audioProgressRef.current = 0;
              timelineClockRef.current.resume();
              setSpeechPaused(false);
              setSpeechStartedAt(performance.now());
              setSpeaking(true);
            },
            onEnd: () => {
              timelineClockRef.current.end();
              progressRef.current = null;
              segmentProgressRef.current = null;
              audioProgressRef.current = null;
              mouthRef.current = 0;
              setSpeechPaused(false);
              setSpeaking(false);
              setActiveSpokenText(undefined);
              setSpeechStartedAt(undefined);
            },
            onError: () =>
              setNoticePair(
                'Voice could not play — please read the words above and use the red Call 999 button.',
                'ভয়েস চালানো যায়নি — অনুগ্রহ করে উপরের লেখা পড়ুন এবং লাল ৯৯৯ কল বোতামটি ব্যবহার করুন।',
              ),
          },
        );
      }
    },
    [
      choice,
      dismissKeyboard,
      language,
      prefs.muted,
      prefs.lowData,
      stopAll,
      setNoticePair,
      setLastReplay,
    ],
  );

  const exitCrisis = useCallback(() => {
    stopSpeech();
    setGuideMode(false);
    setCrisisActive(false);
    setExpression('neutral');
    requestAnimationFrame(() => {
      const panel = panelScrollRef.current;
      if (panel && preCrisisScrollRef.current !== null) {
        panel.scrollTop = preCrisisScrollRef.current;
      }
      const target = preCrisisFocusRef.current;
      if (target && document.contains(target))
        target.focus({ preventScroll: true });
      else inputRef.current?.focus({ preventScroll: true });
    });
  }, [stopSpeech]);

  const send = useCallback(
    async (
      rawText: string,
      opts: {
        skipAiConsent?: boolean;
        aiSending?: boolean;
        fromLive?: boolean;
        micEndAt?: number;
      } = {},
    ) => {
      const text = rawText.trim();
      if (!choice || !text) return;
      const aiSending = opts.aiSending ?? prefs.aiSending;
      // First-send consent. A crisis/medical/panic/fixed turn never
      // uses a provider, so it is allowed through immediately; only
      // a friend turn waits for the calm choice.
      if (!prefs.aiConsentSeen && !opts.skipAiConsent) {
        const lastUser =
          [...messages]
            .reverse()
            .find((m) => m.role === 'user' && (!m.kind || m.kind === 'message'))
            ?.text ?? null;
        const route = classifyCompanionRoute(text, {
          previousUserText: lastUser,
        }).route;
        if (route === 'rag_friend') {
          aiPendingSendRef.current = text;
          setAiConsentOpen(true);
          dismissKeyboard();
          return;
        }
      }
      setAiConsentOpen(false);
      aiPendingSendRef.current = null;
      // Crisis/typed pre-emption: abort any in-flight generation so a
      // slow turn never queues ahead of this message or talks over it.
      abortRef.current?.abort();
      unlockVoice(); // user gesture: reply can speak when it arrives
      stopSpeech();
      stopMic({ promoteInterim: false });
      // Keep kbOpen as the viewport reports it: pressing Enter leaves
      // the textarea focused (keyboard stays up), while tapping Send
      // blurs it and onBlur closes the state. Forcing false here made
      // the hero grow under an open keyboard on real phones.
      setInput('');
      setReview(null);
      setNoticeState(null);
      const history = messages
        .filter((m) => !m.kind || m.kind === 'message')
        .slice(-40)
        .map((m) => ({
          role: m.role,
          content: m.text,
          excludeFromProvider: m.excludeFromProvider,
        }));
      const langAtSend = language;
      const trace = createLatencyTrace({ label: 'companion-turn' });
      latencyRef.current = trace;
      if (opts.micEndAt) {
        trace.mark('mic-end', opts.micEndAt);
        trace.mark('stt-final');
      }
      trace.mark('submit');
      let streamMeta: CompanionStreamMeta | null = null;
      let streamVoiceOk = true;
      const streamedSentences: string[] = [];
      let streamUid: string | null = null;
      const streamBox: { current: SentenceQueue | null } = { current: null };
      const turnId = ++turnIdRef.current;
      setMessages((prev) => [
        ...prev,
        {
          uid: nextUid(),
          id: turnId,
          role: 'user' as const,
          text,
          excludeFromProvider: true,
        },
      ]);
      setThinking(true);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const flags = { ...turnFlagsRef.current, greeted: true };
        turnFlagsRef.current = {};
        const result: CompanionTurnResult = await runCompanionTurn({
          text,
          language,
          replyLanguagePreference: prefs.replyLanguage,
          dayJourney: dayJourneyChatContext(journey),
          flags,
          companionName: COMPANIONS[choice].name[language],
          history,
          faithChoice: readFaithChoice(),
          signal: controller.signal,
          lowData: prefs.lowData,
          aiSending,
          onMeta: (meta) => {
            streamMeta = meta;
            // Roman Bangla is captioned in Roman but spoken in the
            // BN-script twin only at the end; never speak Roman text.
            streamVoiceOk = meta.replyLanguage !== 'rb';
            setExpression(meta.expression);
            setEmotion(meta.emotion);
            if (meta.mode === 'panic-guide') setGuideMode(true);
          },
          onSentence: (sentence) => {
            if (!streamVoiceOk) {
              // Roman Bangla: caption + bubble stream live; voice
              // waits for the full reply's Bangla-script twin (never
              // Roman text to TTS, never a fake twin).
              captionSourceRef.current = { kind: 'text' };
              setCaption(sentence);
              setThinking(false);
            } else {
              if (!streamBox.current)
                streamBox.current = startStreamingReply(streamMeta);
              streamBox.current?.push(sentence);
            }
            streamedSentences.push(sentence);
            // The transcript grows with the voice, not after it.
            if (!streamUid) {
              streamUid = nextUid();
              const uid = streamUid;
              setMessages((prev) => [
                ...prev,
                {
                  uid,
                  id: turnId,
                  role: 'assistant' as const,
                  text: sentence,
                  source: 'rag-llm',
                  mode: 'friend',
                  excludeFromProvider: false,
                },
              ]);
            } else {
              const uid = streamUid;
              setMessages((prev) =>
                prev.map((m) =>
                  m.uid === uid ? { ...m, text: `${m.text} ${sentence}` } : m,
                ),
              );
            }
            trace.mark('first-sentence');
          },
        });
        if (controller.signal.aborted) return;
        const exclude =
          result.excludeFromProvider === true ||
          result.mode === 'crisis' ||
          result.mode === 'medical' ||
          result.mode === 'panic-guide';
        setMessages((prev) => {
          const withUserExclusion = prev.map((m) =>
            m.id === turnId ? { ...m, excludeFromProvider: exclude } : m,
          );
          const assistant = {
            uid: streamUid ?? nextUid(),
            id: turnId,
            role: 'assistant' as const,
            text: result.reply,
            citations: result.citations.slice(0, 2),
            source: result.source,
            mode: result.mode,
            excludeFromProvider: exclude,
          };
          return streamUid
            ? withUserExclusion.map((m) =>
                m.uid === streamUid ? assistant : m,
              )
            : [...withUserExclusion, assistant];
        });
        // Mid-thinking language switch: never land old-language voice.
        if (
          languageRef.current !== langAtSend &&
          result.mode !== 'crisis' &&
          result.mode !== 'medical'
        ) {
          streamBox.current?.stop();
          streamBox.current = null;
          setThinking(false);
          return;
        }
        setExpression(result.expression);
        if (result.emotion) setEmotion(result.emotion);
        if (result.mode === 'panic-guide')
          turnFlagsRef.current.justHadPanicGuide = true;
        if (result.mode === 'medical')
          turnFlagsRef.current.justHadMedical = true;
        setGuideMode(result.mode === 'panic-guide');
        if (result.mode === 'crisis') {
          streamBox.current?.stop();
          streamBox.current = null;
          enterCrisis(
            'crisis',
            undefined,
            result.spokenReply ? result.reply : undefined,
          );
        } else if (result.mode === 'medical') {
          streamBox.current?.stop();
          streamBox.current = null;
          enterCrisis(
            'medical',
            result.spokenReply ?? result.reply,
            result.spokenReply ? result.reply : undefined,
          );
        } else if (result.mode === 'panic-guide') {
          streamBox.current?.stop();
          streamBox.current = null;
          // Caption stays the exact fixed panic-guide words being
          // spoken; the longer guide reply is in the chat bubble.
          speakFixed('panic-guide');
        } else if (streamBox.current) {
          const finalSentences = splitReplySentences(result.reply);
          const headMatches =
            streamedSentences.length > 0 &&
            streamedSentences.every(
              (sentence, i) =>
                finalSentences[i] !== undefined &&
                speechKey(sentence) === speechKey(finalSentences[i]),
            );
          if (headMatches) {
            // Streamed prefix is the real reply: append the guarded
            // tail (e.g. a final sentence without punctuation).
            const remainder = finalSentences
              .slice(streamedSentences.length)
              .join(' ')
              .trim();
            if (remainder) streamBox.current.push(remainder);
            streamBox.current.finish();
            setLastReplay({
              kind: 'text',
              text: result.spokenReply ?? result.reply,
              displayText: result.spokenReply ? result.reply : undefined,
              pace: 'normal',
              emotion: result.emotion,
              onlineAllowed: true,
            });
          } else {
            // The turn fell back after a first sentence had already
            // played. Never mix two replies: clear and speak the
            // on-device fallback honestly.
            streamBox.current.stop();
            streamBox.current = null;
            setCaption('');
            speakText(
              result.spokenReply ?? result.reply,
              'normal',
              result.spokenReply ? result.reply : undefined,
              result.emotion,
            );
          }
        } else {
          speakText(
            result.spokenReply ?? result.reply,
            exclude ? 'crisis' : 'normal',
            result.spokenReply ? result.reply : undefined,
            result.emotion,
          );
        }
        if (
          liveMicLiveRef.current &&
          prefs.muted &&
          result.mode !== 'crisis' &&
          result.mode !== 'medical'
        ) {
          resumeListeningRef.current?.();
        }
      } catch {
        if (controller.signal.aborted) return;
        if (liveMicLiveRef.current) resumeListeningRef.current?.();
        setNoticePair(
          'I cannot write a new reply right now. The calming steps and call buttons still work, and you can try again in a little while. If this is an emergency, call 999.',
          'আমি এখন নতুন উত্তর লিখতে পারছি না। শান্ত হওয়ার ধাপ আর কল বাটনগুলো এখনও কাজ করছে, আর কিছুক্ষণ পরে আপনি আবার চেষ্টা করতে পারেন। জরুরি অবস্থা হলে ৯৯৯-এ কল করুন।',
        );
        setExpression('concerned');
      } finally {
        // Only the current turn clears thinking: a superseded turn's
        // late finally must not hide the new turn's pill.
        if (abortRef.current === controller) {
          abortRef.current = null;
          setThinking(false);
        }
      }
    },
    [
      choice,
      dismissKeyboard,
      enterCrisis,
      language,
      messages,
      speakFixed,
      speakText,
      startStreamingReply,
      stopMic,
      stopSpeech,
      prefs.aiConsentSeen,
      prefs.aiSending,
      prefs.lowData,
      prefs.replyLanguage,
      prefs.muted,
      journey,
      setLastReplay,
      setNoticePair,
      nextUid,
    ],
  );

  useEffect(() => {
    sendRef.current = (text: string) =>
      send(text, { fromLive: true, micEndAt: performance.now() });
  }, [send]);

  const answerAiConsent = useCallback(
    (allow: boolean) => {
      updatePrefs({ aiSending: allow, aiConsentSeen: true });
      setAiConsentOpen(false);
      const pending = aiPendingSendRef.current;
      aiPendingSendRef.current = null;
      if (pending)
        void send(pending, { skipAiConsent: true, aiSending: allow });
    },
    [send, updatePrefs],
  );

  const pickCompanion = (id: CompanionId) => {
    if (choice === id && showChooser) {
      setShowChooser(false);
      setPending(null);
      return;
    }
    stopAll();
    unlockVoice(); // Continue/pick is the voice-auto-on gesture
    // Voice auto-on consent: first run honours the chooser choice
    // (start-with-voice = online voice on; device-only = off, still
    // unmuted); stored prefs are never flipped and a returning user
    // gets no greeting blast. Mic is never auto-on.
    const voiceResolution = resolveVoiceAutoOn({
      storedPrefs: hasStoredPrefs ? prefs : null,
      choice: voiceStartChoice,
    });
    if (!hasStoredPrefs) {
      updatePrefs({
        onlineVoice: voiceResolution.onlineVoice,
        muted: voiceResolution.muted,
        voiceChoiceRecorded: true,
      });
    }
    writeCompanionChoice(id);
    setShowChooser(false);
    const switching = choice !== null && choice !== id;
    setChoice(id);
    setPending(null);
    setShowControls(false);
    setShowHelp(false);
    if (switching) {
      // Switch is a divider + one greeting, never a wipe + replay:
      // the user's words stay above the divider (§7.3).
      const stamp = nextUid();
      setMessages((prev) => [
        ...prev,
        {
          uid: `divider-${stamp}`,
          kind: 'divider' as const,
          companion: id,
          role: 'assistant' as const,
          text: '',
          excludeFromProvider: true,
        },
        {
          uid: `greeting-${stamp}`,
          kind: 'greeting' as const,
          companion: id,
          role: 'assistant' as const,
          text: '',
          excludeFromProvider: true,
        },
      ]);
      captionSourceRef.current = { kind: 'fixed', line: 'greeting' };
      setCaption(fixedLineText('greeting', language, id));
      setExpression('smile');
      requestAnimationFrame(() =>
        inputRef.current?.focus({ preventScroll: true }),
      );
    } else if (choice === null) {
      setMessages([
        {
          uid: `greeting-${id}-0`,
          kind: 'greeting' as const,
          companion: id,
          role: 'assistant' as const,
          text: '',
          excludeFromProvider: true,
        },
      ]);
      const greetLine = fixedLineText('greeting', language, id);
      captionSourceRef.current = { kind: 'fixed', line: 'greeting' };
      setCaption(greetLine);
      setExpression('smile');
      setEmotion('warm');
      // Exactly one greeting utterance, inside the pick gesture,
      // first run only (same-origin MP3; low-data skips the fetch).
      if (
        voiceResolution.speakGreeting &&
        !voiceResolution.muted &&
        !prefs.lowData
      ) {
        timelineClockRef.current.start(
          buildSpeechTimeline({
            displayText: greetLine,
            spokenText: greetLine,
            lang: language,
            pace: 'greeting',
            mode: 'greeting',
          }),
          { awaitingAudio: true },
        );
        speechRef.current = playFixedLine(
          id,
          language,
          'greeting',
          {
            onAmplitude: (v) => {
              mouthRef.current = timelineClockRef.current.snapshot()
                .mouthAllowed
                ? v
                : 0;
            },
            onProgress: (prog, durMs) => {
              progressRef.current = prog;
              audioProgressRef.current = prog;
              timelineClockRef.current.syncAudioProgress(prog, durMs);
            },
            onStart: () => {
              progressRef.current = 0;
              audioProgressRef.current = 0;
              timelineClockRef.current.resume();
              const startSnap = timelineClockRef.current.snapshot();
              setSpeechPaused(false);
              setActiveSpokenText(startSnap.segment?.spokenText ?? greetLine);
              setActiveExpressionState(startSnap.expressionState);
              setSpeechStartedAt(performance.now());
              setSpeaking(true);
            },
            onEnd: () => {
              timelineClockRef.current.end();
              progressRef.current = null;
              segmentProgressRef.current = null;
              audioProgressRef.current = null;
              mouthRef.current = 0;
              setSpeechPaused(false);
              setSpeaking(false);
              setActiveSpokenText(undefined);
              setSpeechStartedAt(undefined);
            },
            onError: () => {
              timelineClockRef.current.end();
              progressRef.current = null;
              segmentProgressRef.current = null;
              audioProgressRef.current = null;
              mouthRef.current = 0;
              setSpeechPaused(false);
              setSpeaking(false);
              setActiveSpokenText(undefined);
              setSpeechStartedAt(undefined);
            },
          },
          { allowOnlineVoice: voiceResolution.onlineVoice },
        );
      }
    }
    setGuideMode(false);
    setCrisisKind('crisis');
    setCrisisActive(false);
    setNoticeState(null);
  };

  const clearChoice = () => {
    stopAll();
    setShowControls(false);
    setShowHelp(false);
    writeCompanionChoice(null);
    clearSpeechDedupe();
    // Cached pack URLs reveal the choice: purge on clear too.
    void purgeCompanionOfflineCache();
    setChoice(null);
    setPending(null);
    setLastReplay(null);
    setMessages([]);
    captionSourceRef.current = null;
    setCaption('');
    setGuideMode(false);
    setCrisisKind('crisis');
    setCrisisActive(false);
  };

  const speakScript = (
    line: ScriptLine,
    opts: {
      allowOnlineVoice?: boolean;
      forceUnmuted?: boolean;
      recordReplay?: boolean;
      lowData?: boolean;
    } = {},
  ) => {
    unlockVoice();
    if (!choice) return;
    setShowControls(false);
    if (line.category === 'crisis') {
      enterCrisis();
      return;
    }
    stopMic(); // zero overlap: TTS stops mic
    setExpression(line.expression);
    setGuideMode(
      line.category === 'breathing' || line.category === 'grounding',
    );
    stopSpeech();
    const scriptCaption = lineText(line, language, choice);
    captionSourceRef.current = { kind: 'script', line };
    setCaption(scriptCaption);
    setNoticeState(null);
    const scriptPace: SpeechPace =
      line.category === 'breathing' ||
      line.category === 'grounding' ||
      line.category === 'panic-guide'
        ? 'panic-guide'
        : line.category === 'welcome'
          ? 'greeting'
          : 'normal';
    timelineClockRef.current.start(
      buildSpeechTimeline({
        displayText: scriptCaption,
        spokenText: scriptCaption,
        lang: language,
        pace: scriptPace,
        mode:
          line.category === 'breathing' || line.category === 'grounding'
            ? 'panic-guide'
            : line.category,
        emotion:
          line.category === 'breathing' || line.category === 'grounding'
            ? 'calm-guide'
            : undefined,
      }),
      { awaitingAudio: !prefs.muted || Boolean(opts.forceUnmuted) },
    );
    if (opts.recordReplay !== false) {
      setLastReplay({
        kind: 'script',
        line,
        onlineAllowed: true,
      });
    }
    if (prefs.muted && !opts.forceUnmuted) return;
    const { outcome, handle } = playScriptLine(
      choice,
      language,
      line,
      {
        onRoute: announceRouteNotice,
        onAmplitude: (v) => {
          mouthRef.current = timelineClockRef.current.snapshot().mouthAllowed
            ? v
            : 0;
        },
        onProgress: (p, durMs) => {
          progressRef.current = p;
          audioProgressRef.current = p;
          timelineClockRef.current.syncAudioProgress(p, durMs);
        },
        onStart: () => {
          progressRef.current = 0;
          audioProgressRef.current = 0;
          timelineClockRef.current.resume();
          const startSnap = timelineClockRef.current.snapshot();
          setSpeechPaused(false);
          setActiveSpokenText(startSnap.segment?.spokenText ?? scriptCaption);
          setActiveExpressionState(startSnap.expressionState);
          setSpeechStartedAt(performance.now());
          setSpeaking(true);
        },
        onEnd: () => {
          timelineClockRef.current.end();
          progressRef.current = null;
          segmentProgressRef.current = null;
          audioProgressRef.current = null;
          mouthRef.current = 0;
          setSpeechPaused(false);
          setSpeaking(false);
          setActiveSpokenText(undefined);
          setSpeechStartedAt(undefined);
        },
        onError: () =>
          setNoticePair(
            'The voice line could not load. You can read the steps below — they are the same words.',
            'ভয়েস লাইনটি লোড হয়নি। আপনি নিচের ধাপগুলো পড়তে পারেন — একই কথাই লেখা আছে।',
          ),
      },
      {
        lowData: opts.lowData ?? prefs.lowData,
        allowOnlineVoice: opts.allowOnlineVoice ?? prefs.onlineVoice,
      },
    );
    speechRef.current = handle;
    if (outcome === 'no-bangla-voice')
      setNoticePair(
        'No Bangla voice on this device — replies are shown as text.',
        'এই ডিভাইসে বাংলা কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।',
        'voice',
      );
    else if (outcome === 'no-tts')
      setNoticePair(
        'No English voice on this device — replies are shown as text.',
        'এই ডিভাইসে ইংরেজি কণ্ঠ নেই — উত্তর লেখা হিসেবে দেখানো হচ্ছে।',
        'voice',
      );
    return outcome;
  };

  /* -------- Voice reconsent / online-voice enable + replay -------- */

  /**
   * Replay the exact last reply with the just-chosen voice route.
   * Falls back to the greeting (reconsent) or a short test line
   * (toggle) when there is no reply yet, so turning voice on is
   * never met with silence. Crisis/medical text is never in
   * lastReplayRef, and crisis-pace replies stay device-only.
   */
  const replayLastReply = (
    allowOnlineVoice: boolean,
    fallback: 'greeting' | 'test-line',
    lowDataOverride?: boolean,
  ) => {
    unlockVoice();
    const last = lastReplayRef.current;
    if (last?.kind === 'text') {
      return speakText(last.text, last.pace, last.displayText, last.emotion, {
        allowOnlineVoice: allowOnlineVoice && last.onlineAllowed,
        forceUnmuted: true,
        recordReplay: false,
        lowData: lowDataOverride,
      });
    } else if (last?.kind === 'script') {
      return speakScript(last.line, {
        allowOnlineVoice,
        forceUnmuted: true,
        recordReplay: false,
        lowData: lowDataOverride,
      });
    } else if (last?.kind === 'fixed' || fallback === 'greeting') {
      if ((lowDataOverride ?? prefs.lowData) && choice) {
        // Low-data skips the greeting MP3 fetch; speak the same
        // greeting words with the device voice instead of silence.
        return speakText(
          fixedLineText('greeting', language, choice),
          'normal',
          undefined,
          undefined,
          {
            allowOnlineVoice: false,
            forceUnmuted: true,
            recordReplay: false,
          },
        );
      } else {
        speakFixed('greeting', {
          forceUnmuted: true,
          lowData: lowDataOverride,
        });
        return 'mp3' as const;
      }
    } else {
      return speakText(
        language === 'bn'
          ? 'অনলাইন কণ্ঠ চালু হয়েছে, আমি আপনার পাশে আছি।'
          : 'Online voice is on, I am here with you.',
        'normal',
        undefined,
        undefined,
        {
          allowOnlineVoice,
          forceUnmuted: true,
          recordReplay: false,
          lowData: lowDataOverride,
        },
      );
    }
  };

  /** One-time reconsent for pre-migration muted + online-off prefs. */
  const answerVoiceReconsent = (
    answer: 'start-with-voice' | 'device-only' | 'captions-only',
  ) => {
    unlockVoice();
    if (answer === 'captions-only') {
      stopSpeech();
      // Explicit post-migration choice: muted, versioned, and
      // honoured from now on — the banner never returns.
      updatePrefs({
        muted: true,
        onlineVoice: false,
        needsVoiceReconsent: false,
        voiceChoiceRecorded: true,
      });
      return;
    }
    const online = answer === 'start-with-voice';
    setShowControls(false);
    updatePrefs({
      onlineVoice: online,
      muted: false,
      // Choosing online voice also clears the low-data silence
      // trap; device-only keeps the user's low-data setting.
      lowData: online ? false : prefs.lowData,
      needsVoiceReconsent: false,
      voiceChoiceRecorded: true,
    });
    replayLastReply(online, 'greeting', online ? false : undefined);
  };

  /**
   * Online-voice toggle / no-voice notice action: turning online
   * voice ON always unmutes and immediately replays the last
   * reply (or a short test line), so the user hears the result
   * of the tap instead of wondering whether it worked.
   */
  const enableOnlineVoiceAndListen = (
    fallback: 'greeting' | 'test-line' = 'test-line',
  ) => {
    unlockVoice();
    setShowControls(false);
    // Visible response to the tap immediately: the old button
    // left the same banner up when the replay re-failed (crisis-
    // pace replay, low-data trap, or Joy Bangla where the female
    // Google voice is now blocked), so it looked dead.
    setNoticeState(null);
    updatePrefs({
      onlineVoice: true,
      muted: false,
      // This explicit online-voice tap must not be trapped by a
      // stale low-data flag: voice.ts blocks every online route
      // while lowData is on, so the notice button would loop.
      lowData: false,
      needsVoiceReconsent: false,
      voiceChoiceRecorded: true,
    });
    const outcome = replayLastReply(true, fallback, false);
    if (outcome === 'no-bangla-voice' || outcome === 'no-tts') {
      // No route can speak that reply in this persona/language
      // (e.g. Joy Bangla: Google's only voice is female and is
      // never used for Joy). Play the recorded greeting so the
      // tap is audible, and say plainly why replies stay text.
      speakFixed('greeting', { forceUnmuted: true, lowData: false });
      setNoticePair(
        choice === 'joy' && language === 'bn'
          ? 'Online voice is on, but it has no male Bangla voice for Joy, so replies stay as text. You hear his recorded greeting.'
          : 'Online voice is on, but no route can speak that reply, so it stays as text. You hear the recorded greeting.',
        choice === 'joy' && language === 'bn'
          ? 'অনলাইন কণ্ঠ চালু, কিন্তু জয়ের পুরুষ বাংলা কণ্ঠ নেই, তাই উত্তর লেখা থাকবে। শুনছেন তাঁর রেকর্ড করা শুভেচ্ছা।'
          : 'অনলাইন কণ্ঠ চালু, কিন্তু ওই উত্তর শোনানো যাচ্ছে না, তাই লেখা থাকবে। শুনছেন রেকর্ড করা শুভেচ্ছা।',
      );
    }
  };

  /* ---------------- Mic: consent, hold+tap, review ---------------- */
  const startMic = useCallback(
    (opts: { live?: boolean } = {}) => {
      const live = opts.live ?? liveMicLiveRef.current;
      if (crisisActiveRef.current) return;
      if (recognitionRef.current) return;
      const Ctor =
        (
          window as unknown as {
            SpeechRecognition?: new () => Record<string, unknown>;
            webkitSpeechRecognition?: new () => Record<string, unknown>;
          }
        ).SpeechRecognition ??
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => Record<string, unknown>;
          }
        ).webkitSpeechRecognition;
      if (!Ctor) {
        setNoticePair(
          'Voice input is not available in this browser. Typing works the same.',
          'এই ব্রাউজারে ভয়েস ইনপুট পাওয়া যাচ্ছে না। টাইপ করে একইভাবে কথা বলতে পারবেন।',
        );
        return;
      }
      // Barge-in / push-to-talk: starting mic stops companion voice.
      // Live re-listen after a reply reaches here already idle.
      stopSpeech();
      dismissKeyboard();
      const gen = ++recGenRef.current;
      let sent = false;
      const rec = new Ctor() as {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        maxAlternatives: number;
        onresult:
          | ((e: {
              resultIndex: number;
              results: ArrayLike<
                ArrayLike<{ transcript: string; confidence?: number }> & {
                  isFinal: boolean;
                }
              >;
            }) => void)
          | null;
        onend: (() => void) | null;
        onerror: ((e: { error?: string }) => void) | null;
        start: () => void;
        stop: () => void;
      };
      rec.lang = speechLang === 'bn' ? 'bn-BD' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 3;
      const cap = window.setTimeout(
        () => stopMic({ promoteInterim: !live }),
        30_000,
      );
      const resetSilence = () => {
        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
        }
        silenceTimerRef.current = window.setTimeout(
          () => stopMic({ promoteInterim: !live }),
          live ? 4_000 : 5_000,
        );
      };
      resetSilence();
      const finishRecognition = () => {
        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        window.clearTimeout(cap);
        if (recognitionRef.current === rec) recognitionRef.current = null;
        setListening(false);
      };
      const autoSend = (text: string) => {
        sent = true;
        bargedInRef.current = false;
        interimRef.current = '';
        setInterim('');
        recGenRef.current += 1; // onend must not restart/send twice
        finishRecognition();
        try {
          rec.stop();
        } catch {
          /* already ended */
        }
        void sendRef.current?.(text);
      };
      rec.onresult = (e) => {
        if (gen !== recGenRef.current || sent) return;
        resetSilence();
        // Crisis/medical check on EVERY alternative, interim + final,
        // before anything is sent anywhere (live auto-send included).
        const alternatives: { transcript: string; confidence?: number }[] = [];
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < e.results.length; i++) {
          const result = e.results[i];
          for (let j = 0; j < result.length; j++) {
            alternatives.push({
              transcript: result[j].transcript,
              confidence: result[j].confidence,
            });
          }
          if (result.isFinal) finalText += result[0]?.transcript ?? '';
          else interimText += result[0]?.transcript ?? '';
        }
        const route = classifyMicAlternatives(alternatives);
        if (route !== 'ok') {
          window.clearTimeout(cap);
          if (route === 'medical') {
            enterCrisis(
              'medical',
              deterministicSafetyReply(
                {
                  tier: 'none',
                  physical: true,
                  crisis: false,
                  reasons: ['physical-symptoms'],
                },
                language,
              ),
            );
          } else {
            enterCrisis('crisis');
          }
          return;
        }
        // Echo guard: the speaker hearing itself is not the user.
        const heard = (finalText || interimText).trim();
        if (
          heard &&
          isSelfTranscript({
            heard,
            caption: captionRef.current,
            msSinceSpeechEnd:
              speechEndedAtRef.current === null
                ? null
                : performance.now() - speechEndedAtRef.current,
            speaking: speakingRef.current,
          })
        ) {
          interimRef.current = '';
          setInterim('');
          return;
        }
        interimRef.current = interimText;
        setInterim(interimText);
        if (finalText.trim()) {
          const action = finalTranscriptAction({
            live,
            text: finalText,
            bargedIn: bargedInRef.current,
          });
          if (action === 'auto-send') {
            autoSend(finalText.trim());
          } else {
            // Push-to-talk: review-before-send, never auto-sent.
            setReview(finalText.trim());
            interimRef.current = '';
            setInterim('');
          }
        }
      };
      rec.onend = () => {
        if (gen !== recGenRef.current || sent) return;
        const interim = interimRef.current.trim();
        finishRecognition();
        interimRef.current = '';
        setInterim('');
        if (crisisActiveRef.current) return;
        if (live && interim) {
          // Endpoint with words but no final: send what was heard
          // (crisis alternatives were already checked on interim).
          autoSend(interim);
          return;
        }
        if (!live && interim) {
          setReview((existing) => existing ?? interim);
          return;
        }
        if (live && bargedInRef.current) {
          // Clipped barge-in opening: recover out loud, then listen.
          bargedInRef.current = false;
          speakText(
            language === 'bn'
              ? 'আমি থেমেছি — আবার বলুন?'
              : 'I stopped — say that again?',
            'normal',
            undefined,
            undefined,
            { recordReplay: false },
          );
          if (prefsMutedRef.current) resumeListeningRef.current?.();
          return;
        }
        if (live) {
          const decision = restartDecision({
            live: liveMicLiveRef.current,
            crisisActive: crisisActiveRef.current,
            restartAt: restartAtRef.current,
            now: performance.now(),
            lastError: lastRecErrorRef.current,
          });
          if (decision.restart) {
            restartAtRef.current = [
              ...restartAtRef.current.filter(
                (t) => performance.now() - t < 10_000,
              ),
              performance.now(),
            ];
            window.setTimeout(() => startMicRef.current?.(), decision.delayMs);
          } else if (decision.reason === 'restart-budget') {
            stopLiveMic('user');
            updatePrefs({ liveMic: false });
            setNoticePair(
              'Live talk paused because voice input kept stopping. Tap Live talk to try again, or type — typing works the same.',
              'ভয়েস ইনপুট বারবার থামায় লাইভ কথা বলা বিরতি নিয়েছে। আবার চেষ্টা করতে লাইভ কথা বলুন ট্যাপ করুন, অথবা টাইপ করুন — টাইপ করেও একইভাবে চলবে।',
            );
          }
        }
      };
      rec.onerror = (e) => {
        if (gen !== recGenRef.current || sent) return;
        const kind = classifyRecognitionError(e.error);
        lastRecErrorRef.current = kind;
        if (kind === 'aborted') return;
        if (
          isSafariBanglaUnsupported({
            speechLang,
            error: e.error,
            userAgent: navigator.userAgent,
          })
        ) {
          finishRecognition();
          stopLiveMic('user');
          updatePrefs({ liveMic: false });
          setNoticePair(
            'Bangla voice input is not available in this browser (Safari does not support Bengali speech recognition). You can type Bangla here, speak English, or use Chrome for Bangla voice. Typing works the same.',
            'এই ব্রাউজারে বাংলা ভয়েস ইনপুট পাওয়া যায় না (Safari বাংলা স্পিচ রিকগনিশন সমর্থন করে না)। আপনি এখানে বাংলা টাইপ করতে পারেন, ইংরেজিতে কথা বলতে পারেন, অথবা বাংলা ভয়েসের জন্য Chrome ব্যবহার করতে পারেন। টাইপ করেও একইভাবে চলবে।',
          );
          return;
        }
        if (isTerminalRecognitionError(kind)) {
          finishRecognition();
          if (live) {
            stopLiveMic('user');
            updatePrefs({ liveMic: false });
          }
          setNoticeState(
            kind === 'audio-capture'
              ? {
                  en: 'No microphone was found on this device. You can type instead, and the 999 button above still works.',
                  bn: 'এই ডিভাইসে কোনো মাইক্রোফোন পাওয়া যায়নি। আপনি টাইপ করে লিখতে পারেন, আর উপরের ৯৯৯ বোতামটি তবুও কাজ করবে।',
                }
              : {
                  en: 'No problem — the microphone is off. We can type instead, and everything else works the same.',
                  bn: 'কোনো সমস্যা নেই — মাইক্রোফোন বন্ধ আছে। আমরা টাইপ করেই কথা বলতে পারি, বাকি সব একইভাবে চলবে।',
                },
          );
          return;
        }
        if (!live) {
          finishRecognition();
          const interim = interimRef.current.trim();
          interimRef.current = '';
          setInterim('');
          if (interim) setReview((existing) => existing ?? interim);
          setNoticeState(
            kind === 'network'
              ? {
                  en: 'Speech recognition needs a connection in this browser. You can type instead — the 999 button above still works.',
                  bn: 'এই ব্রাউজারে স্পিচ রিকগনিশনের জন্য ইন্টারনেট লাগে। আপনি টাইপ করে লিখতে পারেন — উপরের ৯৯৯ বোতামটি তবুও কাজ করবে।',
                }
              : {
                  en: 'Sorry, I did not catch that. You can try again a little closer to the phone, or type it — whichever is easier.',
                  bn: 'দুঃখিত, শুনতে পাইনি। ফোনের একটু কাছে এসে আবার চেষ্টা করতে পারেন, অথবা টাইপ করে দিতে পারেন — যেটা আপনার জন্য সহজ হয়।',
                },
          );
        }
        // Live + retryable: onend runs the bounded restart loop.
      };
      recognitionRef.current = rec;
      setListening(true);
      try {
        rec.start();
        lastRecErrorRef.current = null;
      } catch {
        finishRecognition();
        setNoticePair(
          'Voice input could not start on this device. Typing works the same.',
          'এই ডিভাইসে ভয়েস ইনপুট শুরু করা যায়নি। টাইপ করে একইভাবে লিখতে পারবেন।',
        );
      }
    },
    [
      dismissKeyboard,
      enterCrisis,
      language,
      speechLang,
      speakText,
      stopLiveMic,
      stopMic,
      stopSpeech,
      updatePrefs,
      setNoticePair,
    ],
  );
  useEffect(() => {
    startMicRef.current = () => startMic({ live: true });
  }, [startMic]);

  const requestMic = useCallback(() => {
    unlockVoice();
    stopSpeech();
    abortRef.current?.abort();
    if (readCompanionMicConsent()) startMic();
    else setMicConsentOpen(true);
  }, [startMic, stopSpeech]);

  /* Live talk: explicit opt-in tap only (never on load, never after
   * crisis, separate consent from push-to-talk). Loop: listening ->
   * crisis-classified auto-send -> thinking -> speaking -> listening.
   * Recognition is half-duplex (off while speaking); VAD barge-in
   * ducks on candidate, stops on confirm, then recognition opens. */
  const startLiveMicSession = useCallback(async () => {
    if (liveMicRef.current?.live || crisisActiveRef.current) return;
    unlockVoice();
    restartAtRef.current = [];
    const handle = await startLiveMic({
      onCandidate: () => {
        latencyRef.current?.mark('barge-candidate');
        speechRef.current?.setVolume?.(0.25);
      },
      onBargeIn: () => {
        bargedInRef.current = true;
        stopSpeech();
        latencyRef.current?.mark('barge-stopped');
        abortRef.current?.abort();
        setThinking(false);
        markInterrupted();
        startMic({ live: true });
      },
      onSpeechStart: () => {
        if (!recognitionRef.current) startMic({ live: true });
      },
      onSilenceEnd: () => {
        // Endpoint: let recognition end so onend auto-sends interim.
        if (interimRef.current.trim()) {
          try {
            recognitionRef.current?.stop();
          } catch {
            /* already ended; onend handles it */
          }
        }
      },
      onSettings: (settings) => {
        if (settings.echoCancellation === false) {
          setAecAbsent(true);
          setNoticePair(
            'Live talk is on. This browser did not grant echo cancellation, so headphones will work best on speaker.',
            'লাইভ কথা বলা চালু আছে। এই ব্রাউজার ইকো বাতিলের অনুমতি দেয়নি, তাই স্পিকারে হেডফোন ব্যবহার করলে সবচেয়ে ভালো হবে।',
          );
        }
      },
      onStateChange: (live) => setLiveMicLive(live),
      onStop: (reason) => {
        liveMicRef.current = null;
        setLiveMicLive(false);
        if (reason === 'cap') {
          updatePrefs({ liveMic: false });
          setNoticePair(
            'Live talk stopped after 10 minutes. Tap Live talk to start it again, or keep typing.',
            '১০ মিনিট পর লাইভ কথা বলা বন্ধ হয়েছে। আবার শুরু করতে লাইভ কথা বলুন ট্যাপ করুন, অথবা টাইপ করে চালিয়ে যান।',
          );
        }
      },
      onError: () => {
        liveMicRef.current = null;
        setLiveMicLive(false);
        updatePrefs({ liveMic: false });
        setNoticePair(
          'Live talk could not start on this device. Push-to-talk and typing still work the same.',
          'এই ডিভাইসে লাইভ কথা বলা শুরু করা যায়নি। ট্যাপ করে কথা বলা আর টাইপ করা একইভাবে চলবে।',
        );
      },
    });
    liveMicRef.current = handle.live ? handle : null;
    setLiveMicLive(handle.live);
    if (handle.live) {
      // First listen starts immediately: no extra tap to begin.
      window.setTimeout(() => {
        if (liveMicLiveRef.current || handle.live) startMic({ live: true });
      }, 60);
    }
  }, [startMic, stopSpeech, markInterrupted, setNoticePair, updatePrefs]);

  const toggleLiveMic = useCallback(() => {
    if (liveMicLive) {
      stopLiveMic('user');
      stopMic({ promoteInterim: false });
      updatePrefs({ liveMic: false });
      return;
    }
    if (readCompanionLiveConsent()) {
      updatePrefs({ liveMic: true });
      void startLiveMicSession();
    } else {
      // Separate live consent: continuous + auto-send wording.
      liveMicPendingRef.current = true;
      setMicConsentLive(true);
      setMicConsentOpen(true);
    }
  }, [liveMicLive, startLiveMicSession, stopLiveMic, stopMic, updatePrefs]);

  /** Re-open listening after a reply finishes (live mode only). */
  const maybeResumeListening = useCallback(() => {
    if (
      !liveMicLiveRef.current ||
      crisisActiveRef.current ||
      recognitionRef.current
    ) {
      return;
    }
    window.setTimeout(() => {
      if (
        liveMicLiveRef.current &&
        !crisisActiveRef.current &&
        !recognitionRef.current &&
        !speakingRef.current
      ) {
        startMic({ live: true });
      }
    }, 250);
  }, [startMic]);
  useEffect(() => {
    resumeListeningRef.current = maybeResumeListening;
  }, [maybeResumeListening]);

  // VAD gate follows the turn: stricter while speaking/thinking so
  // the companion does not interrupt itself.
  useEffect(() => {
    liveMicRef.current?.setMode(
      speaking ? 'speaking' : thinking ? 'thinking' : 'listening',
    );
  }, [speaking, thinking, liveMicLive]);

  // Hold-to-talk (press >=250ms, release stops) AND tap-to-toggle:
  // a quick tap starts, the next quick tap stops (motor access).
  const micPointerDown = () => {
    unlockVoice();
    pressAtRef.current = Date.now();
    wasListeningRef.current = listening;
    if (!listening) requestMic();
  };
  const micPointerUp = () => {
    const held = Date.now() - pressAtRef.current >= 250;
    if (listening && (held || wasListeningRef.current)) stopMic();
    wasListeningRef.current = false;
  };
  const micClick = (e: React.MouseEvent) => {
    // Keyboard / switch activation only; pointer handled above.
    if (e.detail === 0) {
      if (listening) stopMic();
      else requestMic();
    }
  };

  /* ---------------- Offline runtime cache (explicit tap) ---------------- */
  const downloadOffline = async () => {
    if (!choice) return;
    if (!('caches' in window)) {
      setNoticePair(
        'Offline download is not available in this browser. Calming steps and call buttons still work.',
        'এই ব্রাউজারে অফলাইন ডাউনলোড পাওয়া যাচ্ছে না। শান্ত হওয়ার ধাপ ও কল বোতাম তবুও কাজ করবে।',
      );
      return;
    }
    setOfflineBusy(true);
    try {
      // Chosen companion + chosen language + companion chunk;
      // stage-then-swap: a failed re-download keeps the old pack.
      await downloadPack(packUrls(choice, language));
      setPackReady(true);
      setNoticePair(
        `${name}'s offline pack is downloaded: picture, greeting, panic-guide and crisis lines, and library text. New AI replies still need internet. You can delete this download any time below.`,
        `${name}-এর অফলাইন প্যাক ডাউনলোড হয়েছে: ছবি, শুভেচ্ছা, প্যানিক-গাইড আর সংকটের লাইন, আর লাইব্রেরির লেখা। নতুন এআই উত্তরের জন্য তবু ইন্টারনেট লাগবে। আপনি যেকোনো সময় নিচে থেকে এই ডাউনলোড মুছে ফেলতে পারবেন।`,
      );
    } catch {
      setNoticePair(
        'The offline download could not finish. Any pack you already had is unchanged. Please check your connection and try again.',
        'অফলাইন ডাউনলোড শেষ হয়নি। আগের প্যাক থাকলে তা আগের মতোই আছে। অনুগ্রহ করে ইন্টারনেট দেখে আবার চেষ্টা করুন।',
      );
    } finally {
      setOfflineBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!choice || !('caches' in window)) return;
    void packIsComplete(packUrls(choice, language))
      .then((complete) => {
        if (!cancelled) setPackReady(complete);
      })
      .catch(() => {
        if (!cancelled) setPackReady(false);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [choice, language, offlineBusy]);
  const deleteOffline = async () => {
    try {
      await deletePack();
      setPackReady(false);
      setNoticePair(
        'Offline download deleted.',
        'অফলাইন ডাউনলোড মুছে ফেলা হয়েছে।',
      );
    } catch {
      /* cache API unavailable: nothing stored */
    }
  };

  const chipClass =
    'min-h-[44px] shrink-0 whitespace-nowrap rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)] shadow-sm lg:flex-1';
  const statePill = (on: boolean) => (
    <span aria-hidden className="cp-state">
      {on ? tr('On', 'চালু') : tr('Off', 'বন্ধ')}
    </span>
  );
  const exitLabel =
    exitKind === 'guest'
      ? tr('Continue as guest', 'অতিথি হিসেবে চালিয়ে যান')
      : exitKind === 'verify'
        ? tr('Back to email verification', 'ইমেইল যাচাইয়ে ফিরুন')
        : tr('Back', 'ফিরুন');
  const backButton = onClose ? (
    <button
      type="button"
      onClick={onClose}
      className="mb-2 inline-flex min-h-[44px] items-center rounded-full border border-white/25 bg-[rgba(7,19,15,.72)] px-4 text-sm font-semibold text-[#f4efe4] ring-1 ring-white/25 backdrop-blur"
    >
      ← {exitLabel}
    </button>
  ) : null;
  const helpToggle = (
    <button
      type="button"
      aria-expanded={showHelp}
      onClick={() => setShowHelp((v) => !v)}
      className={chipClass}
    >
      {tr('About & help', 'সম্পর্কে ও সাহায্য')}
    </button>
  );

  /* ---------------- Chooser (nothing pre-selected) ---------------- */
  if (!choice || !profile || showChooser) {
    return (
      <main
        className={`companion-root cp-root ${prefs.reducedMotion ? 'cp-calm' : ''} ${lowEnd ? 'cp-lowend' : ''}`}
      >
        <style>{THEME_CSS}</style>
        <div
          aria-hidden
          className="cp-ambient"
          style={{ '--cp-wall': '#3d5a48' } as React.CSSProperties}
        >
          {!prefs.lowData && online && (
            <img
              src={COMPANIONS.joya.portraits.neutral.replace(
                '.webp',
                '-360w.webp',
              )}
              alt=""
              draggable={false}
            />
          )}
        </div>
        <div className="relative z-10 mx-auto h-full w-full max-w-[1440px] overflow-y-auto px-3 pb-10 pt-3 sm:px-6 lg:pt-6">
          {backButton}
          {choice && (
            <button
              type="button"
              onClick={() => setShowChooser(false)}
              className="mb-2 inline-flex min-h-[44px] items-center rounded-full border border-white/25 bg-[rgba(7,19,15,.72)] px-4 text-sm font-semibold text-[#f4efe4] ring-1 ring-white/25 backdrop-blur"
            >
              ← {tr('Back to chat', 'চ্যাটে ফিরুন')}
            </button>
          )}
          <CrisisPills tr={tr} />
          <LanguageToggle
            language={language}
            setLanguage={setLanguage}
            tr={tr}
          />
          {!betaAck && (
            <section
              aria-label={tr('Beta notice', 'বেটা বিজ্ঞপ্তি')}
              className="mx-auto mt-4 max-w-xl rounded-3xl bg-[var(--cp-glass-strong)] p-4 ring-1 ring-[var(--cp-border)] backdrop-blur"
            >
              <p className="flex gap-2 text-sm leading-relaxed text-[var(--cp-ink)]">
                <span aria-hidden className="cp-notice-dot mt-2" />
                <span>
                  {tr(
                    'You are trying an early beta. Joya and Joy are AI, with synthetic voices — not real people. Urgent-help buttons stay pinned at the top.',
                    'আপনি একটি প্রাথমিক বেটা সংস্করণ ব্যবহার করছেন। জয়া ও জয় এআই, কণ্ঠ কৃত্রিম — তাঁরা প্রকৃত মানুষ নন। জরুরি সাহায্যের বোতাম উপরে সবসময় থাকবে।',
                  )}
                </span>
              </p>
              <button
                type="button"
                onClick={() => {
                  writeCompanionBetaAck();
                  setBetaAck(true);
                }}
                className="mt-3 min-h-[44px] rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)]"
              >
                {tr('I understand', 'বুঝেছি')}
              </button>
            </section>
          )}
          <section
            aria-label={tr('Choose your companion', 'আপনার সঙ্গী বেছে নিন')}
            className="mx-auto mt-5 max-w-[980px] lg:mt-6"
          >
            <h1
              className={`font-display text-center text-white [text-shadow:0_2px_16px_rgba(0,0,0,.5)] ${language === 'bn' ? 'text-[28px]' : 'text-3xl'}`}
            >
              {tr('Who would you like to sit with?', 'কার সঙ্গে বসতে চান?')}
            </h1>
            <p className="mx-auto mt-2 max-w-[52ch] text-center text-[15px] leading-relaxed text-[#d8e6dc] [text-wrap:balance]">
              {tr(
                'Pick Joya or Joy. No account needed. You can change or clear this any time — it is kept only on this device and never sent to the AI service.',
                'জয়া বা জয়কে বেছে নিন। অ্যাকাউন্ট লাগবে না। যেকোনো সময় বদলাতে বা মুছতে পারেন — এটা শুধু এই ডিভাইসেই থাকে, এআই সেবার কাছে কখনো পাঠানো হয় না।',
              )}
            </p>
            <div
              className="mt-4 grid grid-cols-2 gap-3 sm:gap-5"
              onKeyDown={(e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                const next = pending === 'joya' ? 'joy' : 'joya';
                setPending(next);
                document
                  .querySelector<HTMLElement>(`[data-companion="${next}"]`)
                  ?.focus();
              }}
              role="radiogroup"
              aria-label={tr('Choose your companion', 'আপনার সঙ্গী বেছে নিন')}
            >
              {COMPANION_ORDER.map((id) => {
                const p = COMPANIONS[id];
                const selected = pending === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-companion={id}
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setPending(id)}
                    aria-label={tr(
                      `Sit with ${p.name.en}, an original AI companion — illustrated portrait, not a real person`,
                      `${p.name.bn}-এর সঙ্গে বসুন — মূল এআই সঙ্গীর আঁকা ছবি, প্রকৃত মানুষ নন`,
                    )}
                    aria-describedby={`companion-tagline-${id}`}
                    className={`cp-enter relative overflow-hidden rounded-t-[7rem] rounded-b-3xl bg-[var(--cp-stage)] text-left shadow-lg ring-1 ring-black/40 transition ${
                      selected
                        ? 'ring-4 ring-[var(--cp-focus)]'
                        : pending
                          ? 'opacity-75 saturate-[.85]'
                          : ''
                    }`}
                  >
                    {selected && (
                      <span
                        aria-hidden
                        className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cp-primary)] font-bold text-[var(--cp-on-primary)]"
                      >
                        ✓
                      </span>
                    )}
                    <span className="block aspect-[4/5] w-full overflow-hidden lg:aspect-[4/2.9]">
                      <img
                        src={p.portraits.neutral.replace('.webp', '-360w.webp')}
                        srcSet={`${p.portraits.neutral.replace('.webp', '-360w.webp')} 360w, ${p.portraits.neutral.replace('.webp', '-480w.webp')} 480w`}
                        sizes="(max-width: 480px) 45vw, 520px"
                        width={480}
                        height={600}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        style={{
                          transform: PERSONA_FRAMING[id].chooser,
                          transformOrigin: '50% 50%',
                          ...(darkTheme
                            ? {
                                filter:
                                  'brightness(.84) saturate(.92) contrast(1.02)',
                              }
                            : {}),
                        }}
                        className="h-full w-full object-cover object-[50%_50%]"
                      />
                    </span>
                    <span className="block px-4 pb-4 pt-3 text-center">
                      <span className="font-display flex items-center justify-center gap-2 text-xl text-[#f4efe4]">
                        {p.name[language]}
                        <span className="rounded-full border border-white/35 px-2 py-0.5 font-sans text-[11px] font-semibold text-[#d8e6dc]">
                          {tr('AI', 'এআই')}
                        </span>
                      </span>
                      <span
                        id={`companion-tagline-${id}`}
                        className="mt-1 block min-h-[2.45rem] text-xs leading-relaxed text-[#c9d8c6]"
                      >
                        {p.tagline[language]}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p
              role="status"
              className="mt-3 text-center text-sm font-medium text-[#d8e6dc]"
            >
              {pending
                ? tr(
                    `${COMPANIONS[pending].name.en} selected.`,
                    `${COMPANIONS[pending].name.bn} বেছে নেওয়া হয়েছে।`,
                  )
                : tr('Nothing is selected yet.', 'এখনো কিছু বেছে নেওয়া হয়নি।')}
            </p>
            {!hasStoredPrefs && (
              <section
                aria-label={tr('Voice', 'কণ্ঠ')}
                className="mx-auto mt-4 max-w-xl rounded-3xl bg-[var(--cp-glass-strong)] p-4 text-left ring-1 ring-[var(--cp-border)] backdrop-blur"
              >
                <p className="text-sm leading-relaxed text-[var(--cp-ink)]">
                  {language === 'bn'
                    ? 'কণ্ঠ চালু থাকবে: উত্তরগুলো শোনানো হবে। এই ডিভাইসে বাংলা বা ইংরেজি কণ্ঠ না থাকলে, উত্তর শোনাতে লেখাটি Google বা আপনার ব্রাউজার নির্মাতার কাছে পাঠানো হতে পারে। সংকট ও চিকিৎসা-সংক্রান্ত উত্তর কখনো এই ডিভাইস ছাড়ে না। নিয়ন্ত্রণ থেকে যেকোনো সময় বন্ধ করতে পারবেন।'
                    : VOICE_AUTO_ON_CONSENT_COPY_EN}
                </p>
                <div
                  role="radiogroup"
                  aria-label={tr('Voice', 'কণ্ঠ')}
                  className="mt-3 grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={voiceStartChoice === 'start-with-voice'}
                    onClick={() => setVoiceStartChoice('start-with-voice')}
                    className={`min-h-[52px] rounded-full px-3 text-sm font-bold ${voiceStartChoice === 'start-with-voice' ? 'bg-[var(--cp-primary)] text-[var(--cp-on-primary)]' : 'bg-[var(--cp-chip)] text-[var(--cp-ink)] ring-1 ring-[var(--cp-border)]'}`}
                  >
                    {tr('Start with voice', 'কণ্ঠসহ শুরু করুন')}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={voiceStartChoice === 'device-only'}
                    onClick={() => setVoiceStartChoice('device-only')}
                    className={`min-h-[52px] rounded-full px-3 text-sm font-bold ${voiceStartChoice === 'device-only' ? 'bg-[var(--cp-primary)] text-[var(--cp-on-primary)]' : 'bg-[var(--cp-chip)] text-[var(--cp-ink)] ring-1 ring-[var(--cp-border)]'}`}
                  >
                    {tr('Device voice only', 'শুধু ডিভাইসের কণ্ঠ')}
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[var(--cp-muted)]">
                  {tr(
                    'The microphone stays off until you tap it and agree separately.',
                    'আপনি ট্যাপ করে আলাদাভাবে সম্মতি না দেওয়া পর্যন্ত মাইক্রোফোন বন্ধ থাকবে।',
                  )}
                </p>
              </section>
            )}
            <button
              type="button"
              disabled={!pending}
              onClick={() => pending && pickCompanion(pending)}
              className="mt-2 min-h-[56px] w-full rounded-full bg-[var(--cp-primary)] text-base font-bold text-[var(--cp-on-primary)] shadow-sm disabled:bg-[var(--cp-chip)] disabled:text-[var(--cp-muted)] disabled:ring-1 disabled:ring-[var(--cp-border)]"
            >
              {pending
                ? tr('Continue', 'এগিয়ে যান')
                : tr('Choose one to continue', 'শুরু করতে একজনকে বেছে নিন')}
            </button>
            <div className="mx-auto mt-5 max-w-xl space-y-3 text-center">
              <AiDisclosure tr={tr} dark />
              {helpToggle}
            </div>
            {showHelp && <HelpSection tr={tr} language={language} />}
          </section>
        </div>
      </main>
    );
  }

  /* ---------------- Companion panel ---------------- */
  const journeyOffered = mayOfferDayJourney({
    crisisActive,
    medicalActive: crisisActive && crisisKind === 'medical',
    guideActive: guideMode,
  });
  const journeyViewing =
    journeyViewingDay !== null && journeyViewingDay <= journey.currentDay
      ? journeyViewingDay
      : null;
  const journeyVm = dayJourneyViewModel(
    journey,
    language,
    localDateKey(),
    journeyViewing ?? journey.currentDay,
  );
  const journeyRevisiting = journeyVm.availability === 'revisit';
  const journeyCopy = (text: { en: string; bn: string }) => text[language];
  // Starter chips (#567): EN/BN/Roman parity copy lives in starterChips.ts.
  const quickChips = COMPANION_STARTER_CHIPS;
  return (
    <main
      className={`companion-root cp-root ${kbOpen ? 'cp-kb' : ''} ${crisisActive ? 'cp-crisis-mode' : ''} ${transcriptOpen ? 'cp-transcript-open' : ''} ${chatScrolled && !kbOpen && !showControls && !crisisActive ? 'cp-scrolled' : ''} ${showControls ? 'cp-controls-open' : ''} ${speaking || listening || thinking ? 'cp-live' : ''} ${listening ? 'cp-listening-on' : ''} ${prefs.reducedMotion ? 'cp-calm' : ''} ${lowEnd ? 'cp-lowend' : ''}`}
    >
      <style>{THEME_CSS}</style>
      {/* Ambient room: blurred/darkened portrait extension fills every
          side — no cream void, no hard image edge. Decorative only;
          low-data skips the extra (small) image entirely. */}
      <div
        aria-hidden
        className="cp-ambient"
        style={
          {
            '--cp-wall': choice === 'joy' ? '#2e4234' : '#3d5a48',
          } as React.CSSProperties
        }
      >
        {!prefs.lowData && online && (
          <img
            src={profile.portraits.neutral.replace('.webp', '-360w.webp')}
            alt=""
            draggable={false}
            fetchPriority="low"
            decoding="async"
          />
        )}
      </div>
      <div className="cp-layout">
        {/* Stage: avatar fills the height, front centre of its zone,
          face/body uncropped (contain). Caption glass + quiet top
          bar overlay; conversation lives in the panel beside/below. */}
        <section className="cp-stage">
          {!crisisActive && (
            <a
              href="#companion-call-999"
              className="cp-skip-link sr-only focus:not-sr-only focus:rounded-full focus:bg-[#e8f2e7] focus:px-4 focus:py-2 focus:font-bold focus:text-[#12332e]"
            >
              {tr('Skip to emergency help', 'জরুরি সাহায্যে যান')}
            </a>
          )}
          <div ref={stageRef} className="cp-stage-avatar">
            {prefs.avatar3d && !prefs.lowData && online ? (
              <Suspense
                fallback={
                  <Avatar2D
                    companion={choice}
                    language={language}
                    expression={
                      crisisActive ||
                      emotion === 'concerned' ||
                      emotion === 'gentle-boundary'
                        ? 'concerned'
                        : activeExpressionState !== 'idle'
                          ? toAvatarExpression(activeExpressionState)
                          : expression
                    }
                    state={
                      speaking && !speechPaused && !crisisActive
                        ? 'speaking'
                        : 'idle'
                    }
                    paused={speechPaused}
                    expressionState={activeExpressionState}
                    mouthRef={mouthRef}
                    reducedMotion={prefs.reducedMotion}
                    lowData={prefs.lowData}
                    offline={!online}
                    darkTheme={darkTheme}
                    guideMode={crisisActive || guideMode}
                    listening={listening}
                    fit={crisisActive ? 'contain' : 'cover'}
                    thinking={thinking}
                    interrupted={interrupted}
                    spokenText={
                      speaking && !speechPaused && !crisisActive
                        ? (activeSpokenText ?? caption)
                        : undefined
                    }
                    speechStartedAt={crisisActive ? undefined : speechStartedAt}
                    progressRef={crisisActive ? undefined : segmentProgressRef}
                    ariaLabel={portraitAlt}
                  />
                }
              >
                <Avatar3D
                  key={`${choice}-${avatar3dAttempt}`}
                  enable3D
                  companion={choice}
                  language={language}
                  expression={
                    crisisActive ||
                    emotion === 'concerned' ||
                    emotion === 'gentle-boundary'
                      ? 'concerned'
                      : activeExpressionState !== 'idle'
                        ? toAvatarExpression(activeExpressionState)
                        : expression
                  }
                  state={
                    speaking && !speechPaused && !crisisActive
                      ? 'speaking'
                      : 'idle'
                  }
                  mouthRef={mouthRef}
                  reducedMotion={prefs.reducedMotion}
                  lowData={prefs.lowData}
                  offline={!online}
                  darkTheme={darkTheme}
                  guideMode={crisisActive || guideMode}
                  paused={speechPaused}
                  expressionState={activeExpressionState}
                  listening={listening}
                  fit="cover"
                  thinking={thinking}
                  interrupted={interrupted}
                  onReady3D={() => setAvatar3dStatus('ready')}
                  onError3D={() => setAvatar3dStatus('error')}
                  onStatus3D={(status) =>
                    setAvatar3dStatus(status === 'off' ? 'idle' : status)
                  }
                  spokenText={
                    speaking && !speechPaused && !crisisActive
                      ? (activeSpokenText ?? caption)
                      : undefined
                  }
                  speechStartedAt={crisisActive ? undefined : speechStartedAt}
                  progressRef={crisisActive ? undefined : segmentProgressRef}
                  ariaLabel={portraitAlt}
                />
              </Suspense>
            ) : (
              <Avatar2D
                companion={choice}
                language={language}
                expression={
                  crisisActive ||
                  emotion === 'concerned' ||
                  emotion === 'gentle-boundary'
                    ? 'concerned'
                    : activeExpressionState !== 'idle'
                      ? toAvatarExpression(activeExpressionState)
                      : expression
                }
                state={
                  speaking && !speechPaused && !crisisActive
                    ? 'speaking'
                    : 'idle'
                }
                paused={speechPaused}
                expressionState={activeExpressionState}
                mouthRef={mouthRef}
                reducedMotion={prefs.reducedMotion}
                lowData={prefs.lowData}
                offline={!online}
                darkTheme={darkTheme}
                guideMode={crisisActive || guideMode}
                listening={listening}
                fit={crisisActive ? 'contain' : 'cover'}
                thinking={thinking}
                interrupted={interrupted}
                spokenText={
                  speaking && !speechPaused && !crisisActive
                    ? (activeSpokenText ?? caption)
                    : undefined
                }
                speechStartedAt={crisisActive ? undefined : speechStartedAt}
                progressRef={crisisActive ? undefined : segmentProgressRef}
                ariaLabel={portraitAlt}
              />
            )}
          </div>
          {debugMode && (
            <Suspense fallback={null}>
              <CompanionDebugOverlay
                clockRef={timelineClockRef}
                mouthRef={mouthRef}
                audioProgressRef={audioProgressRef}
                driftMsRef={driftMsRef}
                avatarRootRef={stageRef}
              />
            </Suspense>
          )}

          {/* Quiet top bar: back · name + AI pill · language · controls.
            The single 999 + Kaan cluster lives bottom-left (desktop)
            / above the composer (mobile), never duplicated here. */}
          <div className="cp-topbar">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={exitLabel}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/60 text-lg text-white backdrop-blur ring-1 ring-white/35"
              >
                <span aria-hidden>←</span>
              </button>
            )}
            <p className="flex min-w-0 flex-1 items-center gap-2 text-white [text-shadow:0_1px_8px_rgba(0,0,0,.6)]">
              <span className="cp-topname font-display shrink-0 whitespace-nowrap">
                {name}
              </span>
              <button
                type="button"
                onClick={() => setShowControls(true)}
                aria-label={tr(
                  `${name}, AI companion. Not a real person. About this companion`,
                  `${name}, এআই সঙ্গী। আসল মানুষ নয়। এই সঙ্গী সম্পর্কে`,
                )}
                className="flex min-h-[44px] shrink-0 items-center rounded-full px-1"
              >
                <span className="whitespace-nowrap rounded-full border border-white/45 bg-black/60 px-2.5 py-[5px] text-[13px] font-semibold leading-[1.45] text-white backdrop-blur">
                  <span className="cp-ai-full">
                    {tr('AI companion', 'এআই সঙ্গী')}
                  </span>
                  <span className="cp-ai-short">{tr('AI', 'এআই')}</span>
                </span>
              </button>
            </p>
            <span className="cp-topbar-lang shrink-0">
              <LanguageToggle
                language={language}
                setLanguage={setLanguage}
                tr={tr}
                compact
              />
            </span>
            <button
              type="button"
              aria-expanded={showControls}
              aria-label={tr('More controls', 'আরও নিয়ন্ত্রণ')}
              onClick={() => setShowControls((v) => !v)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/60 text-lg text-white backdrop-blur ring-1 ring-white/35"
            >
              <span aria-hidden>⋯</span>
            </button>
          </div>

          {/* Stage tools: 3D/picture, switch, live talk and the day
            journey are one tap on the main screen — never only
            behind the ⋯ controls sheet. */}
          {!crisisActive && (
            <div className="cp-stage-tools">
              <span
                className="cp-segmented"
                role="group"
                aria-label={tr('Avatar view', 'অবতারের দৃশ্য')}
              >
                <button
                  type="button"
                  aria-pressed={prefs.avatar3d}
                  onClick={() => {
                    if (!prefs.avatar3d) {
                      setAvatar3dStatus('loading');
                      updatePrefs({ avatar3d: true });
                    }
                  }}
                >
                  3D
                </button>
                <button
                  type="button"
                  aria-pressed={!prefs.avatar3d}
                  onClick={() => updatePrefs({ avatar3d: false })}
                >
                  {tr('Picture', 'ছবি')}
                </button>
              </span>
              {prefs.avatar3d && prefs.lowData && (
                <p role="status" className="cp-stage-status">
                  {tr(
                    '3D is paused by Low data — showing the picture. Turn Low data off in controls for 3D.',
                    'কম ডেটা চালু থাকায় 3D বন্ধ আছে — ছবি দেখানো হচ্ছে। 3D-এর জন্য নিয়ন্ত্রণ থেকে কম ডেটা বন্ধ করুন।',
                  )}
                </p>
              )}
              {prefs.avatar3d && !prefs.lowData && !online && (
                <p role="status" className="cp-stage-status">
                  {tr(
                    '3D needs internet — showing the picture while offline.',
                    '3D-এর জন্য ইন্টারনেট লাগে — অফলাইনে ছবি দেখানো হচ্ছে।',
                  )}
                </p>
              )}
              {prefs.avatar3d &&
                !prefs.lowData &&
                online &&
                avatar3dStatus === 'loading' && (
                  <p role="status" className="cp-stage-status">
                    {tr('Loading 3D…', '3D লোড হচ্ছে…')}
                  </p>
                )}
              {prefs.avatar3d &&
                !prefs.lowData &&
                online &&
                avatar3dStatus === 'error' && (
                  <p role="alert" className="cp-stage-status">
                    <span>
                      {tr(
                        '3D could not start on this device — showing the picture.',
                        'এই ডিভাইসে 3D চালু করা যায়নি — ছবি দেখানো হচ্ছে।',
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAvatar3dStatus('loading');
                        setAvatar3dAttempt((v) => v + 1);
                      }}
                    >
                      {tr('Retry 3D', 'আবার 3D চেষ্টা করুন')}
                    </button>
                  </p>
                )}
              <span className="flex flex-nowrap gap-1.5">
                <button
                  type="button"
                  aria-label={tr(
                    `Switch companion to ${COMPANIONS[choice === 'joya' ? 'joy' : 'joya'].name.en}`,
                    `সঙ্গী বদলে ${COMPANIONS[choice === 'joya' ? 'joy' : 'joya'].name.bn}-তে যান`,
                  )}
                  onClick={() =>
                    pickCompanion(choice === 'joya' ? 'joy' : 'joya')
                  }
                  className="min-h-[44px] rounded-full border border-white/40 bg-black/60 px-3.5 text-[13px] font-semibold text-white backdrop-blur"
                >
                  ⇄{' '}
                  {
                    COMPANIONS[choice === 'joya' ? 'joy' : 'joya'].name[
                      language
                    ]
                  }
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPending(choice);
                    setShowChooser(true);
                  }}
                  className="min-h-[44px] rounded-full border border-white/40 bg-black/60 px-3.5 text-[13px] font-semibold text-white backdrop-blur"
                >
                  {tr('Choose companion', 'সঙ্গী বেছে নিন')}
                </button>
                {micSupported && (
                  <button
                    type="button"
                    aria-pressed={liveMicLive}
                    aria-label={
                      liveMicLive
                        ? tr('Stop live talk', 'লাইভ কথা থামান')
                        : tr('Start live talk', 'লাইভ কথা শুরু করুন')
                    }
                    onClick={toggleLiveMic}
                    className={`min-h-[44px] rounded-full border px-3.5 text-[13px] font-bold backdrop-blur ${liveMicLive ? 'border-transparent bg-[#e8f2e7] text-[#12332e]' : 'border-white/40 bg-black/60 text-white'}`}
                  >
                    {liveMicLive
                      ? tr(
                          'Live talk on · tap to stop',
                          'লাইভ কথা চালু · থামাতে ট্যাপ করুন',
                        )
                      : tr('Live talk', 'লাইভ কথা বলুন')}
                  </button>
                )}
                {journeyOffered && (
                  <button
                    type="button"
                    onClick={() => {
                      setJourneyCardOpen(true);
                      setShowControls(true);
                    }}
                    className="min-h-[44px] rounded-full border border-white/40 bg-black/60 px-3.5 text-[13px] font-semibold text-white backdrop-blur"
                  >
                    {journeyVm.dayLabel} · {journeyVm.theme}
                  </button>
                )}
              </span>
              {aecAbsent && liveMicLive && (
                <p role="status" className="cp-stage-status">
                  {tr(
                    'Headphones work best for live talk on this device.',
                    'এই ডিভাইসে লাইভ কথার জন্য হেডফোন সবচেয়ে ভালো হবে।',
                  )}
                </p>
              )}
            </div>
          )}

          {showControls && !crisisActive && (
            <div
              className="cp-enter cp-controls"
              role="group"
              aria-label={tr('Controls', 'নিয়ন্ত্রণ')}
            >
              <div className="cp-controls-head">
                <h2>{tr('Controls', 'নিয়ন্ত্রণ')}</h2>
                <button
                  type="button"
                  onClick={() => setShowControls(false)}
                  aria-label={tr('Close controls', 'নিয়ন্ত্রণ বন্ধ করুন')}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.14] text-lg text-white ring-1 ring-white/25"
                >
                  <span aria-hidden>×</span>
                </button>
              </div>
              <div className="pt-3">
                <AiDisclosure tr={tr} dark />
              </div>

              <section className="cp-group" aria-labelledby="cp-g-practice">
                <h3 id="cp-g-practice">
                  {tr('Guided practice', 'একসাথে অনুশীলন')}
                </h3>
                <div className="cp-group-rows">
                  {COMPANION_PRACTICE_SESSIONS.map((session) => (
                    <button
                      key={session.id}
                      type="button"
                      className="cp-action w-full justify-start text-left"
                      onClick={() => {
                        setShowControls(false);
                        setGuideMode(true);
                        setEmotion('calm-guide');
                        setExpression('concerned');
                        const text = session.script[language];
                        const practiceId = ++turnIdRef.current;
                        setMessages((prev) => [
                          ...prev,
                          {
                            uid: nextUid(),
                            id: practiceId,
                            role: 'assistant',
                            text,
                            source: 'local',
                            mode: 'panic-guide',
                            excludeFromProvider: true,
                          },
                        ]);
                        speakText(text, 'panic-guide', text, 'calm-guide');
                      }}
                    >
                      {session.title[language]}
                    </button>
                  ))}
                </div>
              </section>

              <section className="cp-group" aria-labelledby="cp-g-voice">
                <h3 id="cp-g-voice">{tr('Voice', 'কণ্ঠ')}</h3>
                <div className="cp-group-rows">
                  <div className="cp-action-row">
                    <button
                      type="button"
                      className="cp-action"
                      onClick={() => {
                        setShowControls(false);
                        speakFixed('greeting');
                      }}
                    >
                      {tr('Hear greeting', 'শুভেচ্ছা শুনুন')}
                    </button>
                    <button
                      type="button"
                      className="cp-action"
                      onClick={interruptTurn}
                      disabled={!speaking && !thinking && !listening}
                    >
                      {tr('Stop', 'থামান')}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="cp-action w-full"
                    disabled={!hasReplay}
                    onClick={() => {
                      setShowControls(false);
                      replayLastReply(prefs.onlineVoice, 'greeting');
                    }}
                  >
                    {tr('Replay last reply', 'সর্বশেষ উত্তর আবার শুনুন')}
                  </button>
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={!prefs.muted}
                    onClick={() => {
                      if (!prefs.muted) {
                        stopSpeech();
                        updatePrefs({
                          muted: true,
                          needsVoiceReconsent: false,
                          voiceChoiceRecorded: true,
                        });
                      } else {
                        // Unmute must not stay trapped by a stale
                        // low-data flag (which blocks MP3 + online
                        // voice): clear it and replay audibly.
                        setShowControls(false);
                        updatePrefs({
                          muted: false,
                          lowData: false,
                          needsVoiceReconsent: false,
                          voiceChoiceRecorded: true,
                        });
                        replayLastReply(prefs.onlineVoice, 'greeting', false);
                      }
                    }}
                  >
                    <span>
                      {prefs.muted
                        ? tr(
                            'Voice: OFF (captions only) · tap to turn voice on',
                            'কণ্ঠ: বন্ধ (শুধু ক্যাপশন) · চালু করতে ট্যাপ করুন',
                          )
                        : tr(
                            'Voice: ON · tap to mute (captions only)',
                            'কণ্ঠ: চালু · বন্ধ করতে ট্যাপ করুন (শুধু ক্যাপশন)',
                          )}
                    </span>
                    {statePill(!prefs.muted)}{' '}
                  </button>
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.captionsOn}
                    onClick={() =>
                      updatePrefs({ captionsOn: !prefs.captionsOn })
                    }
                  >
                    <span>
                      {tr('Subtitles (captions)', 'সাবটাইটেল (ক্যাপশন)')}
                    </span>
                    {statePill(prefs.captionsOn)}
                  </button>
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.captionSize === 'large'}
                    onClick={() =>
                      updatePrefs({
                        captionSize:
                          prefs.captionSize === 'large' ? 'normal' : 'large',
                      })
                    }
                  >
                    <span>
                      {prefs.captionSize === 'large'
                        ? tr('Subtitle size: Large', 'সাবটাইটেলের আকার: বড়')
                        : tr(
                            'Subtitle size: Normal',
                            'সাবটাইটেলের আকার: সাধারণ',
                          )}
                    </span>
                    {statePill(prefs.captionSize === 'large')}
                  </button>
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.captionHighlight}
                    onClick={() =>
                      updatePrefs({ captionHighlight: !prefs.captionHighlight })
                    }
                  >
                    <span>
                      {tr('Highlight spoken phrase', 'বলা অংশ হাইলাইট করুন')}
                    </span>
                    {statePill(prefs.captionHighlight)}
                  </button>
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.onlineVoice}
                    onClick={() => {
                      if (prefs.onlineVoice && !prefs.muted) {
                        // Turning online voice off stops current
                        // speech immediately; no further requests.
                        stopSpeech();
                        updatePrefs({
                          onlineVoice: false,
                          needsVoiceReconsent: false,
                          voiceChoiceRecorded: true,
                        });
                      } else {
                        // ON (or unmute while already on): unmutes
                        // and replays the last reply / test line.
                        enableOnlineVoiceAndListen();
                      }
                    }}
                  >
                    <span>
                      {prefs.onlineVoice && !prefs.muted
                        ? tr(
                            'Online voice: ON · tap to turn off (device voice only)',
                            'অনলাইন কণ্ঠ: চালু · বন্ধ করতে ট্যাপ করুন (শুধু ডিভাইসের কণ্ঠ)',
                          )
                        : prefs.onlineVoice
                          ? tr(
                              'Online voice: ON but muted · tap to unmute and listen',
                              'অনলাইন কণ্ঠ: চালু কিন্তু কণ্ঠ বন্ধ · শুনতে ট্যাপ করুন',
                            )
                          : tr(
                              'Online voice: OFF · tap to turn on and listen',
                              'অনলাইন কণ্ঠ: বন্ধ · চালু করে শুনতে ট্যাপ করুন',
                            )}
                    </span>
                    {statePill(prefs.onlineVoice && !prefs.muted)}{' '}
                  </button>
                </div>
              </section>

              <section className="cp-group" aria-labelledby="cp-g-ai">
                <h3 id="cp-g-ai">{tr('AI replies', 'এআই উত্তর')}</h3>
                <div className="cp-group-rows">
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.aiSending}
                    onClick={() =>
                      updatePrefs({
                        aiSending: !prefs.aiSending,
                        aiConsentSeen: true,
                      })
                    }
                  >
                    <span>
                      {prefs.aiSending
                        ? tr(
                            'AI replies: ON · my text goes to free AI services',
                            'এআই উত্তর: চালু · আমার লেখা ফ্রি এআই সেবায় যায়',
                          )
                        : tr(
                            'AI replies: OFF · on-device replies only',
                            'এআই উত্তর: বন্ধ · উত্তর শুধু এই ডিভাইসেই',
                          )}
                    </span>
                    {statePill(prefs.aiSending)}
                  </button>
                  <p className="text-xs leading-relaxed text-[var(--cp-muted)]">
                    {tr(
                      'Fixed crisis, medical and calming scripts never leave this device. Turning this off keeps every friend reply on device too; calling 999 and the calming steps still work.',
                      'নির্দিষ্ট সংকট, চিকিৎসা-জরুরি আর শান্ত করার স্ক্রিপ্ট কখনো এই ডিভাইস ছাড়ে না। এটি বন্ধ করলে বন্ধুর প্রতিটি উত্তরও ডিভাইসেই থাকে; ৯৯৯-এ কল আর শান্ত হওয়ার ধাপগুলো তবুও কাজ করে।',
                    )}
                  </p>
                </div>
              </section>

              <section className="cp-group" aria-labelledby="cp-g-avatar">
                <h3 id="cp-g-avatar">{tr('Avatar', 'অবতার')}</h3>
                <div className="cp-group-rows">
                  <div className="cp-action-row">
                    <button
                      type="button"
                      className="cp-action"
                      onClick={() =>
                        pickCompanion(choice === 'joya' ? 'joy' : 'joya')
                      }
                    >
                      {tr(
                        `Switch to ${COMPANIONS[choice === 'joya' ? 'joy' : 'joya'].name.en}`,
                        `${COMPANIONS[choice === 'joya' ? 'joy' : 'joya'].name.bn}-তে যান`,
                      )}
                    </button>
                    <button
                      type="button"
                      className="cp-action"
                      onClick={clearChoice}
                    >
                      {tr('Clear my choice', 'আমার পছন্দ মুছুন')}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.avatar3d}
                    onClick={() => updatePrefs({ avatar3d: !prefs.avatar3d })}
                  >
                    <span>
                      {prefs.avatar3d
                        ? tr(
                            '3D on · tap for picture',
                            '3D চালু · ছবির জন্য ট্যাপ করুন',
                          )
                        : tr(
                            'Picture · tap for 3D',
                            'ছবি · 3D-এর জন্য ট্যাপ করুন',
                          )}
                    </span>
                    {statePill(prefs.avatar3d)}
                  </button>
                  {prefs.avatar3d && (
                    <p
                      role="status"
                      className="text-xs leading-relaxed text-[var(--cp-muted)]"
                    >
                      {avatar3dStatus === 'error'
                        ? tr(
                            '3D could not start — picture showing. Retry is on the stage.',
                            '3D চলেনি — ছবি দেখানো হচ্ছে। স্টেজে আবার চেষ্টা করুন।',
                          )
                        : avatar3dStatus === 'loading'
                          ? tr('Loading 3D…', '3D লোড হচ্ছে…')
                          : avatar3dStatus === 'blocked-low-data'
                            ? tr(
                                '3D paused — Low data is on.',
                                'কম ডেটা চালু থাকায় 3D বন্ধ আছে।',
                              )
                            : avatar3dStatus === 'blocked-offline'
                              ? tr(
                                  '3D paused — offline.',
                                  'অফলাইন থাকায় 3D বন্ধ আছে।',
                                )
                              : avatar3dStatus === 'ready'
                                ? tr(
                                    '3D active: original fictional character built from CC0 MakeHuman/MPFB assets; the voice is AI-generated.',
                                    '3D চালু: CC0 MakeHuman/MPFB সম্পদ থেকে তৈরি মৌলিক কাল্পনিক চরিত্র; কণ্ঠ এআই-তৈরি।',
                                  )
                                : tr(
                                    '3D beta: an original fictional character built from CC0 MakeHuman/MPFB assets; the voice is AI-generated. Low data or offline returns to the picture.',
                                    '3D বেটা: CC0 MakeHuman/MPFB সম্পদ থেকে তৈরি মৌলিক কাল্পনিক চরিত্র; কণ্ঠ এআই-তৈরি। কম ডেটা বা অফলাইনে ছবিতে ফিরে যাবে।',
                                  )}
                    </p>
                  )}
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.reducedMotion}
                    onClick={() =>
                      updatePrefs({ reducedMotion: !prefs.reducedMotion })
                    }
                  >
                    <span>{tr('Calm motion', 'শান্ত গতি')}</span>
                    {statePill(prefs.reducedMotion)}
                  </button>
                  <button
                    type="button"
                    className="cp-toggle"
                    aria-pressed={prefs.lowData}
                    onClick={() => updatePrefs({ lowData: !prefs.lowData })}
                  >
                    <span>
                      {tr('Low data / still picture', 'কম ডেটা / স্থির ছবি')}
                    </span>
                    {statePill(prefs.lowData)}
                  </button>
                </div>
              </section>

              {micSupported && (
                <section className="cp-group" aria-labelledby="cp-g-mic">
                  <h3 id="cp-g-mic">{tr('Microphone', 'মাইক্রোফোন')}</h3>
                  <div className="cp-group-rows">
                    <button
                      type="button"
                      className="cp-toggle"
                      aria-pressed={liveMicLive}
                      onClick={toggleLiveMic}
                    >
                      <span>
                        {liveMicLive
                          ? tr(
                              'Live talk on · tap to stop',
                              'লাইভ কথা চালু · থামাতে ট্যাপ করুন',
                            )
                          : tr(
                              'Live talk off · tap to start live talk (beta)',
                              'লাইভ কথা বন্ধ · শুরু করতে ট্যাপ করুন (বেটা)',
                            )}
                      </span>
                      {statePill(liveMicLive)}
                    </button>
                    <div>
                      <span
                        id="companion-speech-lang-label"
                        className="cp-lang-label"
                      >
                        {tr('Speech language', 'কথা বলার ভাষা')}
                      </span>
                      <span
                        role="radiogroup"
                        aria-labelledby="companion-speech-lang-label"
                        className="cp-segment"
                      >
                        {(['en', 'bn'] as const).map((lang) => (
                          <button
                            key={lang}
                            type="button"
                            role="radio"
                            aria-checked={speechLang === lang}
                            onClick={() => setSpeechLang(lang)}
                          >
                            {lang === 'en' ? 'English' : 'বাংলা'}
                          </button>
                        ))}
                      </span>
                    </div>
                    {listening && (
                      <span
                        role="status"
                        className="min-w-0 break-words text-sm font-semibold"
                      >
                        {tr('Listening… tap to stop', 'শুনছি… থামাতে ট্যাপ করুন')}
                      </span>
                    )}
                  </div>
                </section>
              )}

              <section className="cp-group" aria-labelledby="cp-g-language">
                <h3 id="cp-g-language">{tr('Language', 'ভাষা')}</h3>
                <div className="cp-group-rows">
                  <div>
                    <span
                      id="companion-reply-lang-label"
                      className="cp-lang-label"
                    >
                      {tr('Reply language', 'উত্তরের ভাষা')}
                    </span>
                    <span
                      role="radiogroup"
                      aria-labelledby="companion-reply-lang-label"
                      className="cp-segment"
                    >
                      {(
                        [
                          ['auto', 'Auto', 'স্বয়ংক্রিয়'],
                          ['en', 'English', 'English'],
                          ['bn', 'বাংলা', 'বাংলা'],
                          ['rb', 'Roman Bangla', 'Roman Bangla'],
                        ] as const
                      ).map(([value, en, bn]) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-label={tr(
                            `Reply language: ${en}`,
                            `উত্তরের ভাষা: ${bn}`,
                          )}
                          aria-checked={prefs.replyLanguage === value}
                          onClick={() => updatePrefs({ replyLanguage: value })}
                        >
                          {tr(en, bn)}
                        </button>
                      ))}
                    </span>
                  </div>
                </div>
              </section>

              <section className="cp-group" aria-labelledby="cp-g-help">
                <h3 id="cp-g-help">{tr('Help', 'সাহায্য')}</h3>
                <div className="cp-help-toggle">{helpToggle}</div>
                {showHelp && <HelpSection tr={tr} language={language} />}
              </section>

              <h3>{tr('Day journey', 'দিনের যাত্রা')}</h3>
              {journeyOffered && (
                <section
                  aria-label={journeyVm.title}
                  className="cp-journey mt-3 w-full overflow-hidden rounded-3xl bg-[var(--cp-surface)] ring-1 ring-[var(--cp-border)]"
                >
                  <button
                    type="button"
                    aria-expanded={journeyCardOpen}
                    onClick={() => setJourneyCardOpen((v) => !v)}
                    className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-2 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-bold text-[var(--cp-ink)]">
                        {journeyVm.title}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs font-semibold text-[var(--cp-accent)]">
                        {journeyVm.dayLabel} · {journeyVm.theme}
                        <span
                          role="img"
                          aria-label={journeyVm.dayLabel}
                          className="flex shrink-0 gap-1"
                        >
                          {Array.from({ length: 7 }, (_, i) => (
                            <span
                              key={i}
                              aria-hidden
                              className={`h-2.5 w-2.5 rounded-full ring-1 ring-[var(--cp-accent)] ${i < journeyVm.cycleDay - 1 ? 'bg-[var(--cp-accent)]' : i === journeyVm.cycleDay - 1 ? 'bg-[var(--cp-ink)] ring-2' : 'bg-transparent'}`}
                            />
                          ))}
                        </span>
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className={`shrink-0 text-lg text-[var(--cp-muted)] transition-transform ${journeyCardOpen ? 'rotate-180' : ''}`}
                    >
                      ⌄
                    </span>
                  </button>
                  {journeyCardOpen && (
                    <div className="px-4 pb-4">
                      <p className="mt-2 text-sm leading-relaxed text-[var(--cp-muted)]">
                        {journeyVm.focus}
                      </p>
                      <p className="mt-2 text-xs leading-relaxed text-[var(--cp-muted)]">
                        {journeyVm.disclaimer}
                      </p>
                      {!journeyVm.paused &&
                        journey.completedDays.length > 0 && (
                          <div className="mt-3">
                            <p className="text-xs font-bold text-[var(--cp-muted)]">
                              {tr('Revisit a day', 'একটি দিন আবার দেখুন')}
                            </p>
                            <div className="mt-1 flex gap-2 overflow-x-auto pb-1">
                              {journey.completedDays.slice(-7).map((day) => (
                                <button
                                  key={day}
                                  type="button"
                                  aria-pressed={journeyViewing === day}
                                  onClick={() => {
                                    setJourneyViewingDay(day);
                                    setJourneyCardOpen(true);
                                    setJourneyOpen(true);
                                  }}
                                  className={`min-h-[44px] shrink-0 rounded-full px-3 text-xs font-bold ${journeyViewing === day ? 'bg-[var(--cp-primary)] text-[var(--cp-on-primary)]' : 'bg-[var(--cp-chip)] text-[var(--cp-ink)]'}`}
                                >
                                  {journeyCopy(DAY_JOURNEY_COPY.revisit)}{' '}
                                  {
                                    dayJourneyViewModel(
                                      journey,
                                      language,
                                      localDateKey(),
                                      day,
                                    ).dayLabel
                                  }
                                </button>
                              ))}
                              <button
                                type="button"
                                aria-pressed={journeyViewing === null}
                                onClick={() => setJourneyViewingDay(null)}
                                className={`min-h-[44px] shrink-0 rounded-full px-3 text-xs font-bold ${journeyViewing === null ? 'bg-[var(--cp-primary)] text-[var(--cp-on-primary)]' : 'bg-[var(--cp-chip)] text-[var(--cp-ink)]'}`}
                              >
                                {tr('Back to today', 'আজকের দিনে ফিরুন')}
                              </button>
                            </div>
                          </div>
                        )}
                      {journeyVm.paused ? (
                        <div className="mt-3">
                          <p className="text-sm leading-relaxed text-[var(--cp-ink)]">
                            {journeyCopy(DAY_JOURNEY_COPY.paused)}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              updateJourney(resumeDayJourney(journey))
                            }
                            className="mt-2 min-h-[44px] rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)]"
                          >
                            {journeyCopy(DAY_JOURNEY_COPY.resume)}
                          </button>
                        </div>
                      ) : (
                        <details
                          className="group mt-3"
                          open={journeyOpen}
                          onToggle={(e) => setJourneyOpen(e.currentTarget.open)}
                        >
                          <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between rounded-2xl bg-[var(--cp-chip)] px-4 text-sm font-bold text-[var(--cp-ink)] [&::-webkit-details-marker]:hidden">
                            {journeyRevisiting
                              ? tr(
                                  `Open ${journeyVm.dayLabel}`,
                                  `${journeyVm.dayLabel} খুলুন`,
                                )
                              : journeyVm.availability === 'tomorrow'
                                ? journeyCopy(DAY_JOURNEY_COPY.tomorrow)
                                : tr(
                                    `Open ${journeyVm.dayLabel}`,
                                    `${journeyVm.dayLabel} খুলুন`,
                                  )}
                            <span
                              aria-hidden
                              className="transition-transform group-open:rotate-180"
                            >
                              ⌄
                            </span>
                          </summary>
                          <div className="px-1 pt-3">
                            <p className="text-sm leading-relaxed text-[var(--cp-muted)]">
                              {journeyVm.subtitle}
                            </p>
                            <h3 className="mt-3 text-sm font-bold text-[var(--cp-ink)]">
                              {journeyCopy(DAY_JOURNEY_COPY.checkIn)}
                            </h3>
                            <p className="mt-1 text-sm leading-relaxed text-[var(--cp-muted)]">
                              {journeyVm.checkInPrompt}
                            </p>
                            {(
                              [
                                [
                                  'mood',
                                  DAY_JOURNEY_COPY.mood,
                                  DAY_JOURNEY_COPY.moodLow,
                                  DAY_JOURNEY_COPY.moodHigh,
                                ],
                                [
                                  'tension',
                                  DAY_JOURNEY_COPY.tension,
                                  DAY_JOURNEY_COPY.tensionLow,
                                  DAY_JOURNEY_COPY.tensionHigh,
                                ],
                                [
                                  'sleep',
                                  DAY_JOURNEY_COPY.sleep,
                                  DAY_JOURNEY_COPY.sleepLow,
                                  DAY_JOURNEY_COPY.sleepHigh,
                                ],
                              ] as const
                            ).map(([key, label, low, high]) => (
                              <label
                                key={key}
                                className="mt-2 block text-sm font-semibold text-[var(--cp-ink)]"
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span>{journeyCopy(label)}</span>
                                  {journeyVm.checkIn?.[key] !== undefined ? (
                                    <span className="text-xs font-normal text-[var(--cp-muted)]">
                                      {journeyVm.checkIn[key]}/10
                                    </span>
                                  ) : (
                                    <span className="text-xs font-normal text-[var(--cp-muted)]">
                                      {tr(
                                        'Not set — move to answer',
                                        'দেওয়া হয়নি — সরিয়ে উত্তর দিন',
                                      )}
                                    </span>
                                  )}
                                </span>
                                <span className="flex justify-between text-xs font-normal text-[var(--cp-muted)]">
                                  <span>{journeyCopy(low)}</span>
                                  <span>{journeyCopy(high)}</span>
                                </span>
                                <span className="flex items-center gap-2">
                                  <input
                                    type="range"
                                    min={0}
                                    max={10}
                                    step={1}
                                    value={journeyVm.checkIn?.[key] ?? 5}
                                    aria-label={journeyCopy(label)}
                                    aria-valuetext={
                                      journeyVm.checkIn?.[key] !== undefined
                                        ? `${journeyCopy(label)} ${journeyVm.checkIn[key]}/10`
                                        : tr('not set', 'দেওয়া হয়নি')
                                    }
                                    onChange={(e) => {
                                      const { mood, tension, sleep } =
                                        journeyVm.checkIn ?? {};
                                      updateJourney(
                                        recordDayCheckIn(
                                          journey,
                                          journeyVm.day,
                                          {
                                            mood,
                                            tension,
                                            sleep,
                                            [key]: Number(e.target.value),
                                          },
                                        ),
                                      );
                                    }}
                                    className={`min-h-[44px] flex-1 ${journeyVm.checkIn?.[key] === undefined ? 'opacity-40 grayscale accent-[#8aa396]' : 'accent-[var(--cp-primary)]'}`}
                                  />
                                </span>
                              </label>
                            ))}
                            <p className="text-xs leading-relaxed text-[var(--cp-muted)]">
                              {journeyCopy(DAY_JOURNEY_COPY.checkInNote)}
                            </p>
                            <h3 className="mt-4 text-sm font-bold text-[var(--cp-ink)]">
                              {journeyCopy(DAY_JOURNEY_COPY.exercise)} ·{' '}
                              {journeyVm.exercise.title} (
                              {journeyVm.exercise.minutes}{' '}
                              {journeyCopy(DAY_JOURNEY_COPY.minutes)})
                            </h3>
                            <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-[var(--cp-muted)]">
                              {journeyVm.exercise.steps.map((step, i) => (
                                <li key={i}>{step}</li>
                              ))}
                            </ol>
                            <h3 className="mt-4 text-sm font-bold text-[var(--cp-ink)]">
                              {journeyCopy(DAY_JOURNEY_COPY.homework)} ·{' '}
                              {journeyVm.homework.title} (
                              {journeyVm.homework.minutes}{' '}
                              {journeyCopy(DAY_JOURNEY_COPY.minutes)})
                            </h3>
                            <p className="mt-1 text-sm leading-relaxed text-[var(--cp-muted)]">
                              {journeyVm.homework.instruction}
                            </p>
                            <label className="mt-2 flex min-h-[48px] cursor-pointer items-center gap-3 rounded-2xl bg-[var(--cp-chip)] px-4 text-sm font-semibold text-[var(--cp-ink)]">
                              <input
                                type="checkbox"
                                checked={journeyVm.homework.done}
                                onChange={(e) =>
                                  updateJourney(
                                    setDayHomeworkDone(
                                      journey,
                                      journeyVm.day,
                                      e.target.checked,
                                    ),
                                  )
                                }
                                className="h-5 w-5 accent-[var(--cp-primary)]"
                              />
                              {journeyCopy(DAY_JOURNEY_COPY.homeworkDone)}
                            </label>
                            <p className="mt-3 text-sm italic leading-relaxed text-[var(--cp-muted)]">
                              {journeyVm.closing}
                            </p>
                            {journeyVm.isOngoing && (
                              <p className="mt-1 text-xs leading-relaxed text-[var(--cp-muted)]">
                                {journeyVm.ongoingNote}
                              </p>
                            )}
                            <div className="mt-3 flex flex-wrap gap-2">
                              {!journeyRevisiting && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateJourney(
                                      completeJourneyDay(
                                        startDayJourney(journey),
                                        journeyVm.day,
                                      ),
                                    );
                                    setJourneyOpen(false);
                                    setJourneyViewingDay(null);
                                  }}
                                  className="min-h-[48px] flex-1 rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)]"
                                >
                                  {journeyVm.availability === 'tomorrow'
                                    ? journeyCopy(
                                        DAY_JOURNEY_COPY.continueAnyway,
                                      )
                                    : journeyCopy(DAY_JOURNEY_COPY.completeDay)}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  updateJourney(pauseDayJourney(journey));
                                  setJourneyOpen(false);
                                }}
                                className="min-h-[48px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                              >
                                {journeyCopy(DAY_JOURNEY_COPY.pause)}
                              </button>
                            </div>
                          </div>
                        </details>
                      )}
                      {(journey.completedDays.length > 0 ||
                        Object.keys(journey.checkIns).length > 0 ||
                        Object.keys(journey.homeworkDone).length > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!journeyDeleteArm) {
                              setJourneyDeleteArm(true);
                              return;
                            }
                            // Scope write-guard: never delete a previous
                            // scope's journey after an identity flip.
                            if (getActiveDataScope() !== journeyScope) {
                              setJourneyDeleteArm(false);
                              return;
                            }
                            clearDayJourneyProgress(journeyScope);
                            setJourney(emptyDayJourneyProgress());
                            setJourneyViewingDay(null);
                            setJourneyOpen(false);
                            setJourneyDeleteArm(false);
                          }}
                          className="mt-3 min-h-[44px] rounded-full px-3 text-xs font-semibold text-[#f3b8c0] underline-offset-4 hover:underline focus-visible:underline"
                        >
                          {journeyDeleteArm
                            ? tr(
                                'Tap again to delete journey progress',
                                'যাত্রার অগ্রগতি মুছতে আবার ট্যাপ করুন',
                              )
                            : tr(
                                'Delete journey progress',
                                'যাত্রার অগ্রগতি মুছে ফেলুন',
                              )}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}

              <h3>{tr('Calming lines', 'শান্ত হওয়ার লাইন')}</h3>
              {!crisisActive && (
                <details className="group mt-3 w-full">
                  <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between rounded-2xl bg-[var(--cp-surface)] px-4 text-sm font-bold text-[var(--cp-ink)] ring-1 ring-[var(--cp-border)] [&::-webkit-details-marker]:hidden">
                    {tr('Say it with me', 'আমার সঙ্গে বলুন')}
                    <span
                      aria-hidden
                      className="text-[var(--cp-muted)] transition-transform group-open:rotate-180"
                    >
                      ⌄
                    </span>
                  </summary>
                  <ul className="mt-2 space-y-2">
                    {SCRIPT_LINES.map((line) => (
                      <li key={line.id}>
                        <button
                          type="button"
                          onClick={() => speakScript(line)}
                          className={`min-h-[44px] w-full rounded-2xl px-4 py-3 text-left text-[15px] leading-relaxed shadow-sm ring-1 ${
                            line.category === 'crisis'
                              ? 'bg-[var(--cp-crisis-bg)] text-[var(--cp-crisis-ink)] ring-[var(--cp-red)]'
                              : 'bg-[var(--cp-surface)] text-[var(--cp-ink)] ring-[var(--cp-border)]'
                          }`}
                        >
                          {lineText(line, language, choice)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {/* Settings: offline pack + local-only note */}
              <details className="cp-settings group mt-3 w-full rounded-3xl bg-[var(--cp-surface)] px-4 py-1 ring-1 ring-[var(--cp-border)]">
                <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between text-sm font-bold text-[var(--cp-ink)] [&::-webkit-details-marker]:hidden">
                  {tr('Settings', 'সেটিংস')}
                  <span
                    aria-hidden
                    className="transition-transform group-open:rotate-180"
                  >
                    ⌄
                  </span>
                </summary>
                <p className="mt-1 text-sm leading-relaxed text-[var(--cp-muted)]">
                  {tr(
                    `Download about 0.4 MB (about 0.8 MB stored, including the companion code) for ${name} in your chosen language: the still picture, greeting, panic-guide and crisis voice lines, and the library text. Other script lines are not in this pack — offline they show as captions or use a device voice. This downloads only when you tap, replaces any older pack, and you can delete it any time.`,
                    `আপনার বেছে নেওয়া ভাষায় ${name}-এর জন্য প্রায় ০.৪ MB ডাউনলোড করুন (সঙ্গীর কোডসহ প্রায় ০.৮ MB সংরক্ষিত থাকবে): স্থির ছবি, শুভেচ্ছা, প্যানিক-গাইড আর সংকটের ভয়েস লাইন, আর লাইব্রেরির লেখা। অন্য স্ক্রিপ্ট লাইন এই প্যাকে নেই — অফলাইনে সেগুলো ক্যাপশন হিসেবে দেখাবে বা ডিভাইসের কণ্ঠ ব্যবহার করবে। আপনি ট্যাপ করলেই কেবল ডাউনলোড হবে, পুরনো প্যাক বদলে যাবে, আর যেকোনো সময় মুছে ফেলতে পারবেন।`,
                  )}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={offlineBusy || !online}
                    onClick={() => void downloadOffline()}
                    className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-sm font-semibold text-[var(--cp-on-primary)] disabled:bg-[var(--cp-chip)] disabled:text-[var(--cp-muted)]"
                  >
                    {packReady
                      ? tr(
                          `${name} pack downloaded · download again (~0.4 MB)`,
                          `${name}-এর প্যাক ডাউনলোড হয়েছে · আবার ডাউনলোড করুন (~০.৪ MB)`,
                        )
                      : tr(
                          `Download ${name} for offline (~0.4 MB)`,
                          `অফলাইনের জন্য ${name} ডাউনলোড করুন (~০.৪ MB)`,
                        )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteOffline()}
                    className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                  >
                    {tr('Delete offline download', 'অফলাইন ডাউনলোড মুছে ফেলুন')}
                  </button>
                  {micConsented && (
                    <button
                      type="button"
                      onClick={() => {
                        stopLiveMic('user');
                        updatePrefs({ liveMic: false });
                        stopMic();
                        writeCompanionMicConsent(false);
                        writeCompanionLiveConsent(false);
                        setMicConsented(false);
                        setNoticePair(
                          'Microphone permission withdrawn. Typing works the same; voice will ask again before listening.',
                          'মাইক্রোফোনের অনুমতি তুলে নেওয়া হয়েছে। টাইপ করে একইভাবে কথা বলতে পারবেন; ভয়েস আবার শোনার আগে অনুমতি চাইবে।',
                        );
                      }}
                      className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                    >
                      {tr(
                        'Withdraw microphone permission',
                        'মাইক্রোফোনের অনুমতি তুলে নিন',
                      )}
                    </button>
                  )}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[var(--cp-muted)]">
                  {tr(
                    'Guest-friendly. Your companion choice and settings stay on this device only; this chat is not stored.',
                    'অতিথিদের জন্য। আপনার সঙ্গী-পছন্দ ও সেটিংস শুধু এই ডিভাইসেই থাকে; এই চ্যাট সংরক্ষিত হয় না।',
                  )}
                </p>
              </details>
            </div>
          )}

          {/* Live state + glass caption overlay + barge-in. The mic is
            always reachable: here while speaking (interrupt), and in
            the composer at all times. */}
          {!crisisActive && (
            <div className="cp-caption-wrap">
              {liveMicLive && (
                <p
                  role="status"
                  className="cp-caption-glass flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-bold text-white"
                >
                  <span
                    aria-hidden
                    className="cp-listening-ring h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--cp-red)]"
                  />
                  {tr('Live talk on', 'লাইভ কথা চালু')}
                </p>
              )}
              {(listening || speaking || thinking || interrupted) && (
                <LiveStatePill
                  state={
                    listening
                      ? 'listening'
                      : speaking
                        ? 'speaking'
                        : thinking
                          ? 'thinking'
                          : 'interrupted'
                  }
                  name={name}
                  tr={tr}
                />
              )}
              {listening && interim && (
                <p
                  role="status"
                  lang={isRomanBangla(interim) ? 'bn-Latn' : language}
                  className="cp-caption-glass max-w-[92%] rounded-2xl px-4 py-2 text-center text-sm italic leading-relaxed text-white/90"
                >
                  {tr('You: ', 'আপনি: ')}
                  {interim}
                </p>
              )}
              {prefs.captionsOn && caption && !listening && speaking && (
                <div
                  className={`cp-caption-card cp-caption-glass w-[min(560px,100%)] rounded-full px-5 py-2.5 text-center lg:hidden ${
                    prefs.captionSize === 'large' ? 'cp-caption-large' : ''
                  }`}
                >
                  <p
                    lang={isRomanBangla(caption) ? 'bn-Latn' : language}
                    className="cp-caption-text text-white"
                  >
                    <StreamingCaption
                      fallbackText={caption}
                      clockRef={timelineClockRef}
                      highlightOn={prefs.captionHighlight}
                      reducedMotion={prefs.reducedMotion}
                    />
                  </p>
                </div>
              )}
              {speaking &&
                !crisisActive &&
                activeExpressionState === 'speaking-guide' && (
                  <BreathCountCue language={language} paused={speechPaused} />
                )}
              {(speaking || thinking) && (
                <div className="cp-barge-in pointer-events-auto flex items-center justify-center gap-2">
                  {speaking && (
                    <button
                      type="button"
                      onClick={togglePauseSpeech}
                      aria-pressed={speechPaused}
                      className="min-h-[48px] min-w-[88px] rounded-full border border-white/45 bg-black/60 px-4 text-sm font-semibold text-white backdrop-blur"
                    >
                      {speechPaused
                        ? tr('Resume', 'চালিয়ে যান')
                        : tr('Pause', 'বিরতি')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={interruptTurn}
                    className="min-h-[48px] min-w-[96px] rounded-full bg-[#e8f2e7] px-5 text-sm font-extrabold text-[#12332e] shadow-lg"
                  >
                    {tr('Stop', 'থামান')}
                  </button>
                  <button
                    type="button"
                    onPointerDown={micPointerDown}
                    onPointerUp={micPointerUp}
                    onPointerCancel={micPointerUp}
                    onClick={micClick}
                    aria-label={tr('Interrupt and talk', 'থামিয়ে কথা বলুন')}
                    className="flex min-h-[48px] min-w-[96px] items-center justify-center gap-2 rounded-full border border-white/45 bg-black/60 px-5 text-sm font-semibold text-white backdrop-blur"
                  >
                    {tr('Talk', 'কথা বলুন')}
                  </button>
                </div>
              )}
              <p role="status" className="sr-only">
                {speaking
                  ? tr(`${name} is speaking`, `${name} বলছে`)
                  : thinking
                    ? tr(`${name} is thinking`, `${name} ভাবছে`)
                    : listening
                      ? tr('Listening… tap to stop', 'শুনছি… থামাতে ট্যাপ করুন')
                      : interrupted
                        ? tr(
                            `${name} paused — go ahead`,
                            `${name} থেমেছে — বলুন`,
                          )
                        : ''}
              </p>
            </div>
          )}
        </section>

        {/* Conversation panel: floating glass right (desktop), bottom
          sheet (mobile). Scroll area + pinned footer so chips,
          transcript, safety row and composer are one integrated
          surface — composer/mic never scroll away. */}
        <aside
          aria-label={tr(`Chat with ${name}`, `${name}-এর সঙ্গে চ্যাট`)}
          className="cp-panel"
        >
          <div
            className="cp-panel-scroll"
            ref={panelScrollRef}
            onScroll={onPanelScroll}
          >
            {!crisisActive && (
              <div className="cp-chips mb-3">
                <div
                  className="cp-chips-row flex w-full gap-2 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible"
                  role="group"
                  aria-label={tr('Quick help', 'দ্রুত সাহায্য')}
                >
                  {quickChips.map((chip) => (
                    <button
                      key={chip.label.en}
                      type="button"
                      aria-pressed={activeChip === chip.label.en}
                      className={`${chipClass} ${activeChip === chip.label.en ? 'bg-[#e8f2e7] font-bold text-[#12332e]' : ''}`}
                      onClick={() => {
                        setActiveChip(chip.label.en);
                        void send(starterChipCopy(chip, language, roman).text);
                      }}
                    >
                      {starterChipCopy(chip, language, roman).label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* Session-only chat: transcript is the panel's one job */}
            <section
              aria-label={tr(`Chat with ${name}`, `${name}-এর সঙ্গে চ্যাট`)}
              className="cp-transcript-wrap mt-2 w-full"
            >
              {!crisisActive && messages.some((m) => m.role === 'user') && (
                <div className="flex items-center justify-end px-1 lg:hidden">
                  <button
                    type="button"
                    aria-expanded={transcriptOpen}
                    onClick={() => setTranscriptOpen((v) => !v)}
                    className="min-h-[44px] rounded-full px-3 text-xs font-bold text-[var(--cp-accent)]"
                  >
                    {transcriptOpen
                      ? tr('Show less ↑', 'কম দেখান ↑')
                      : tr('Show all ↓', 'সব দেখান ↓')}
                  </button>
                </div>
              )}
              {historyLangNote && historyLangNote !== language && (
                <p
                  role="status"
                  className="px-1 pb-1 text-xs font-medium text-[var(--cp-muted)]"
                >
                  {tr(
                    'Earlier messages stay as written in Bangla; new replies use English.',
                    'আগের বার্তাগুলো ইংরেজিতে যেমন লেখা ছিল তেমনই আছে; নতুন উত্তর বাংলায় হবে।',
                  )}
                </p>
              )}
              <div
                ref={logRef}
                onScroll={(e) => onChatScroll(e.currentTarget.scrollTop)}
                role="log"
                aria-live="polite"
                aria-label={tr('Conversation', 'কথোপকথন')}
                className="cp-transcript space-y-3 px-1 py-1"
              >
                {messages.map((m) => (
                  <div
                    key={m.uid}
                    className={
                      m.kind === 'divider' || m.kind === 'language'
                        ? 'py-1 text-center text-[13px] font-medium text-[var(--cp-muted)]'
                        : m.role === 'user'
                          ? 'ml-auto w-fit max-w-[85%] rounded-[20px] rounded-br-md bg-[var(--cp-user-bubble)] px-4 py-3 text-white'
                          : 'w-full max-w-[62ch] px-1 py-0.5 text-[var(--cp-ink)]'
                    }
                  >
                    <p className="whitespace-pre-wrap">
                      {m.kind === 'language' ? (
                        m.text === 'bn' ? (
                          'ভাষা বাংলায় বদলানো হয়েছে — আগের বার্তাগুলো যেমন লেখা ছিল তেমনই আছে।'
                        ) : (
                          'Language switched to English — earlier messages stay as written.'
                        )
                      ) : m.kind === 'greeting' && m.companion ? (
                        fixedLineText('greeting', language, m.companion)
                      ) : m.kind === 'divider' && m.companion ? (
                        tr(
                          `You're now with ${COMPANIONS[m.companion].name.en}`,
                          `আপনি এখন ${m.companion === 'joy' ? 'জয়ের' : 'জয়ার'} সঙ্গে আছেন`,
                        )
                      ) : speaking &&
                        transcriptOpen &&
                        !crisisActive &&
                        prefs.captionHighlight &&
                        m.role === 'assistant' &&
                        m.uid ===
                          [...messages]
                            .reverse()
                            .find((item) => item.role === 'assistant')?.uid ? (
                        <StreamingCaption
                          fallbackText={m.text}
                          clockRef={timelineClockRef}
                          highlightOn={prefs.captionHighlight}
                          reducedMotion={prefs.reducedMotion}
                        />
                      ) : (
                        m.text
                      )}
                    </p>
                    {m.kind === 'greeting' && (
                      <p className="mt-1.5 text-[13px] text-[var(--cp-muted)]">
                        {tr(
                          'This chat stays in this session only.',
                          'এই চ্যাট শুধু এই সেশনেই থাকে।',
                        )}
                      </p>
                    )}
                    {m.role === 'assistant' && m.source && (
                      <p className="mt-1 text-[11px] font-semibold text-[var(--cp-muted)]">
                        {replySourceLabel(m.source, m.mode, language)}
                      </p>
                    )}
                    {m.citations && m.citations.length > 0 && (
                      <div className="mt-2">
                        <p className="text-xs font-semibold text-[var(--cp-muted)]">
                          {tr('From the app library', 'অ্যাপের লাইব্রেরি থেকে')}
                        </p>
                        <p className="mt-1 flex flex-wrap gap-1">
                          {m.citations.slice(0, 2).map((c, j) => (
                            <button
                              key={j}
                              type="button"
                              aria-haspopup="dialog"
                              onClick={() => setCitationSheet(c)}
                              className="flex min-h-[44px] min-w-0 max-w-full items-center gap-1 rounded-full bg-[var(--cp-chip)] px-3 py-1 text-left text-xs font-medium text-[var(--cp-ink)]"
                            >
                              <span aria-hidden>📖</span>
                              <span className="min-w-0 break-words">
                                {c.title}
                              </span>
                              <span className="shrink-0 rounded-full bg-[var(--cp-surface)] px-2 py-0.5 text-xs font-bold">
                                {c.language === 'bn' ? 'বাংলা' : 'EN'}
                              </span>
                              <span aria-hidden>›</span>
                            </button>
                          ))}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
                {thinking && (
                  <p
                    aria-hidden
                    className="px-2 py-1 text-sm text-[var(--cp-muted)]"
                  >
                    {thinkingLong
                      ? tr(
                          'Still thinking — you can keep breathing with the steps below.',
                          'এখনও ভাবছে — আপনি নিচের ধাপগুলোর সঙ্গে শ্বাস চালিয়ে যেতে পারেন।',
                        )
                      : tr(`${name} is thinking…`, `${name} ভাবছে…`)}
                  </p>
                )}
              </div>
              {input.length > COMPANION_MESSAGE_CHAR_CAP - 200 && (
                <p
                  role="status"
                  className="mt-2 text-xs text-[var(--cp-muted)]"
                >
                  {tr(
                    `Messages are capped at ${COMPANION_MESSAGE_CHAR_CAP} characters so a long paste is never sent whole. ${input.length}/${COMPANION_MESSAGE_CHAR_CAP}`,
                    `বার্তা সর্বোচ্চ ${COMPANION_MESSAGE_CHAR_CAP} অক্ষরে সীমাবদ্ধ, যাতে লম্বা লেখা পুরোটা পাঠানো না হয়। ${input.length}/${COMPANION_MESSAGE_CHAR_CAP}`,
                  )}
                </p>
              )}
              {newBelow && !crisisActive && (
                <div className="pointer-events-none sticky bottom-2 z-30 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setNewBelow(false);
                      const panel = panelScrollRef.current;
                      panel?.scrollTo({
                        top: panel.scrollHeight,
                        behavior: prefs.reducedMotion ? 'auto' : 'smooth',
                      });
                    }}
                    className="pointer-events-auto min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-xs font-bold text-[var(--cp-on-primary)] shadow-lg"
                  >
                    {tr('New message ↓', 'নতুন বার্তা ↓')}
                  </button>
                </div>
              )}
            </section>
          </div>
          {!crisisActive && <SafetyCluster tr={tr} />}
          <div className="cp-panel-footer">
            {(prefs.needsVoiceReconsent || noDeviceVoice) && !crisisActive && (
              <section
                aria-label={tr('Voice choice', 'কণ্ঠের পছন্দ')}
                className="mb-2 rounded-2xl bg-[var(--cp-surface)] p-3 text-sm leading-relaxed text-[var(--cp-ink)] ring-1 ring-[var(--cp-border)]"
              >
                <p>
                  {tr(
                    'Voice was off from before. Would you like replies spoken now? With online voice, if this device has no Bangla or English voice, the reply text may go to Google or your browser maker to speak it. Crisis and medical replies never leave this device.',
                    'আগে থেকে কণ্ঠ বন্ধ ছিল। এখন কি উত্তরগুলো শুনতে চান? অনলাইন কণ্ঠে, এই ডিভাইসে বাংলা বা ইংরেজি কণ্ঠ না থাকলে, উত্তর শোনাতে লেখাটি Google বা আপনার ব্রাউজার নির্মাতার কাছে পাঠানো হতে পারে। সংকট ও চিকিৎসা-সংক্রান্ত উত্তর কখনো এই ডিভাইস ছাড়ে না।',
                  )}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-sm font-bold text-[var(--cp-on-primary)]"
                    onClick={() => answerVoiceReconsent('start-with-voice')}
                  >
                    {tr('Start with voice', 'কণ্ঠসহ শুরু করুন')}
                  </button>
                  <button
                    type="button"
                    className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                    onClick={() => answerVoiceReconsent('device-only')}
                  >
                    {tr('Device voice only', 'শুধু ডিভাইসের কণ্ঠ')}
                  </button>
                  <button
                    type="button"
                    className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                    onClick={() => answerVoiceReconsent('captions-only')}
                  >
                    {tr('Keep captions only', 'শুধু ক্যাপশন রাখুন')}
                  </button>
                </div>
              </section>
            )}
            {micConsentOpen && !listening && (
              <div
                role="group"
                aria-label={tr('Microphone consent', 'মাইক্রোফোনের অনুমতি')}
                className="mb-2 rounded-2xl bg-[var(--cp-surface)] p-3 text-sm leading-relaxed text-[var(--cp-ink)] ring-1 ring-[var(--cp-border)]"
              >
                <p>
                  {micConsentLive
                    ? tr(
                        'Live talk (beta) listens continuously until you tap Live talk to stop, or after 10 minutes. Each turn is sent automatically when you finish speaking — there is no review step, so check the heard text in the chat. Crisis words stop live talk and show the fixed help panel instead of sending to AI. Your browser speech recognition sends audio to the browser maker — in Chrome, to Google; in Safari, to Apple. This app does not record or store your audio. You can withdraw this any time in settings, and typing always works instead.',
                        'লাইভ কথা বলা (বেটা) আপনি থামাতে ট্যাপ না করা পর্যন্ত, অথবা ১০ মিনিট পর্যন্ত, অবিরামভাবে শুনতে থাকে। কথা শেষ হলেই প্রতিটি বার্তা স্বয়ংক্রিয়ভাবে পাঠানো হয় — দেখে নেওয়ার ধাপ নেই, তাই চ্যাটে শোনা লেখাটি দেখুন। সংকটের কথা লাইভ কথা থামিয়ে এআই-এর কাছে না পাঠিয়ে নির্দিষ্ট সাহায্যের প্যানেল দেখায়। আপনার ব্রাউজারের স্পিচ রিকগনিশন অডিও ব্রাউজার নির্মাতার কাছে পাঠায় — Chrome-এ Google-এর কাছে; Safari-তে Apple-এর কাছে। এই অ্যাপ আপনার অডিও রেকর্ড বা সংরক্ষণ করে না। সেটিংস থেকে যেকোনো সময় অনুমতি তুলে নিতে পারেন, আর টাইপ করা সবসময় চলবে।',
                      )
                    : tr(
                        "Voice input uses your browser's speech recognition. In most browsers (including Chrome) your voice is sent to the browser maker — in Chrome, to Google — to turn it into text; it does not stay only on your phone. This app does not record or store your voice, and you will see and can edit the text before anything is sent. The microphone listens after you tap or hold the talk button and stops when you tap again, after a short silence, or after 30 seconds. We will remember this choice on this device for this account; you can withdraw it any time in the companion settings below. You can always type instead.",
                        'ভয়েস ইনপুটে আপনার ব্রাউজারের স্পিচ রিকগনিশন ব্যবহার হয়। বেশিরভাগ ব্রাউজারে (Chrome-সহ) আপনার কণ্ঠ লেখায় রূপান্তরের জন্য ব্রাউজার নির্মাতার কাছে — Chrome-এ Google-এর কাছে — পাঠানো হয়; এটি শুধু আপনার ফোনেই থাকে না। এই অ্যাপ আপনার কণ্ঠ রেকর্ড বা সংরক্ষণ করে না, আর কিছু পাঠানোর আগে আপনি লেখাটি দেখতে ও বদলাতে পারবেন। কথা বলার বোতামে ট্যাপ বা চেপে ধরলে মাইক্রোফোন শোনে, আর আবার ট্যাপ করলে, কিছুক্ষণ নীরবতা থাকলে, বা ৩০ সেকেন্ড পর থামে। এই পছন্দটি এই ডিভাইসে এই অ্যাকাউন্টের জন্য মনে রাখা হবে; নিচের সঙ্গী সেটিংস থেকে যেকোনো সময় অনুমতি তুলে নিতে পারবেন। আপনি চাইলে সবসময় টাইপ করে লিখতে পারেন।',
                      )}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-sm font-semibold text-[var(--cp-on-primary)]"
                    onClick={() => {
                      writeCompanionMicConsent(true);
                      setMicConsented(true);
                      setMicConsentOpen(false);
                      if (liveMicPendingRef.current) {
                        liveMicPendingRef.current = false;
                        writeCompanionLiveConsent(true);
                        setMicConsentLive(false);
                        updatePrefs({ liveMic: true });
                        void startLiveMicSession();
                      } else {
                        startMic();
                      }
                    }}
                  >
                    {tr('Use voice', 'ভয়েস ব্যবহার করি')}
                  </button>
                  <button
                    type="button"
                    className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                    onClick={() => {
                      setMicConsentOpen(false);
                      setMicConsentLive(false);
                      liveMicPendingRef.current = false;
                    }}
                  >
                    {tr('Type instead', 'টাইপ করব')}
                  </button>
                </div>
              </div>
            )}

            {review !== null && (
              <div
                role="group"
                aria-label={tr(
                  'Check the text before sending',
                  'পাঠানোর আগে লেখাটা দেখে নিন',
                )}
                className="mt-3 rounded-2xl bg-[var(--cp-surface)] p-3 ring-1 ring-[var(--cp-border)]"
              >
                <p className="text-sm font-semibold text-[var(--cp-ink)]">
                  {tr(
                    'Check the text before sending — speech recognition can mishear.',
                    'পাঠানোর আগে লেখাটা দেখে নিন — স্পিচ রিকগনিশন ভুল শুনতে পারে।',
                  )}
                </p>
                <label className="sr-only" htmlFor="companion-review-input">
                  {tr('Heard text, editable', 'শোনা লেখা, বদলানো যাবে')}
                </label>
                <textarea
                  id="companion-review-input"
                  value={review}
                  onChange={(e) => setReview(e.target.value)}
                  rows={2}
                  className="mt-2 w-full rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-surface-solid)] px-3 py-2 text-base text-[var(--cp-ink)]"
                />
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={!review.trim()}
                    onClick={() => void send(review)}
                    className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)] disabled:bg-[var(--cp-chip)] disabled:text-[var(--cp-muted)]"
                  >
                    {tr('Send', 'পাঠান')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReview(null)}
                    className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                  >
                    {tr('Clear', 'মুছুন')}
                  </button>
                </div>
              </div>
            )}

            {listening ? (
              <div role="status" className="cp-notice">
                <span
                  aria-hidden
                  className="cp-listening-ring h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--cp-red)]"
                />
                <span className="cp-notice-text font-semibold text-[var(--cp-ink)]">
                  {tr('Listening… tap to stop', 'শুনছি… থামাতে ট্যাপ করুন')}
                </span>
                <button
                  type="button"
                  onClick={() => stopMic()}
                  className="bg-[var(--cp-red)] px-4 font-bold text-white"
                >
                  {tr('Stop', 'থামান')}
                </button>
              </div>
            ) : !online ? (
              <p role="status" className="cp-notice">
                <span aria-hidden className="cp-notice-dot" />
                <span className="cp-notice-text">
                  {tr(
                    `You are offline. ${name} can still do the calming steps with you. New AI replies need internet.`,
                    `আপনি এখন অফলাইনে আছেন। আপনি এখনও ${name}-এর সঙ্গে শান্ত হওয়ার ধাপগুলো করতে পারবেন। নতুন এআই উত্তরের জন্য ইন্টারনেট লাগবে।`,
                  )}
                </span>
              </p>
            ) : notice &&
              !crisisActive &&
              !(
                notice.kind === 'voice' &&
                voiceNoticeDismissed.includes(language)
              ) ? (
              <p role="status" className="cp-notice">
                <span aria-hidden className="cp-notice-dot" />
                <span className="cp-notice-text">{notice[language]}</span>
                {notice.kind === 'voice' && (
                  <button
                    type="button"
                    className="cp-notice-action"
                    onClick={() => enableOnlineVoiceAndListen('greeting')}
                  >
                    {prefs.onlineVoice
                      ? tr('Listen to the greeting', 'শুভেচ্ছাটি শুনুন')
                      : tr(
                          'Turn on online voice and listen',
                          'অনলাইন কণ্ঠ চালু করে শুনুন',
                        )}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={tr('Dismiss notice', 'বিজ্ঞপ্তি বন্ধ করুন')}
                  onClick={dismissNotice}
                  className="cp-notice-x"
                >
                  <span aria-hidden>×</span>
                </button>
              </p>
            ) : null}
            {aiConsentOpen && (
              <div
                role="group"
                aria-labelledby="cp-ai-consent-title"
                className="mb-2 rounded-2xl bg-[var(--cp-surface)] p-3 ring-1 ring-[var(--cp-border)]"
              >
                <h3
                  id="cp-ai-consent-title"
                  className="text-sm font-bold text-[var(--cp-ink)]"
                >
                  {AI_CONSENT_COPY[language].title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--cp-ink)]">
                  {AI_CONSENT_COPY[language].body}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--cp-muted)]">
                  {AI_CONSENT_COPY[language].note}
                </p>
                <div className="mt-2.5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => answerAiConsent(true)}
                    className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-sm font-bold text-[var(--cp-on-primary)]"
                  >
                    {AI_CONSENT_COPY[language].accept}
                  </button>
                  <button
                    type="button"
                    onClick={() => answerAiConsent(false)}
                    className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                  >
                    {AI_CONSENT_COPY[language].decline}
                  </button>
                </div>
              </div>
            )}
            <form
              data-companion-composer
              style={{ bottom: 'var(--keyboard-height, 0px)' }}
              className="relative flex w-full items-end gap-2 rounded-[28px] bg-[var(--cp-surface-solid)] px-2 py-2 shadow-lg ring-1 ring-[var(--cp-border)]"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              {micSupported ? (
                <button
                  type="button"
                  aria-label={tr(
                    'Hold to talk (or tap)',
                    'চেপে ধরে কথা বলুন (অথবা ট্যাপ করুন)',
                  )}
                  aria-pressed={listening}
                  onPointerDown={micPointerDown}
                  onPointerUp={micPointerUp}
                  onPointerCancel={micPointerUp}
                  onClick={micClick}
                  className={`flex h-[52px] min-h-[52px] w-[52px] shrink-0 touch-none items-center justify-center rounded-full border text-xl shadow-sm ${
                    listening
                      ? 'cp-listening-ring border-[var(--cp-red)] bg-[var(--cp-red)] text-white'
                      : 'border-[var(--cp-border)] bg-[var(--cp-surface)] text-[var(--cp-ink)]'
                  }`}
                >
                  <IconMic />
                </button>
              ) : (
                <span className="min-w-0 text-xs text-[var(--cp-muted)]">
                  {tr(
                    'Voice input is not available in this browser. Typing works the same.',
                    'এই ব্রাউজারে ভয়েস ইনপুট পাওয়া যাচ্ছে না। টাইপ করে একইভাবে কথা বলতে পারবেন।',
                  )}
                </span>
              )}
              <label className="sr-only" htmlFor="companion-chat-input">
                {tr(`Message ${name}`, `${name}-কে বার্তা`)}
              </label>
              <textarea
                id="companion-chat-input"
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  // Bangla IME composing-safe: never send mid-composition.
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    e.nativeEvent.keyCode !== 229
                  ) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                onFocus={() => {
                  // No scrollIntoView: the user's reading place is never
                  // yanked on focus. Hero shrinks only while typing.
                  window.setTimeout(() => {
                    if (document.activeElement === inputRef.current)
                      setKbOpen(true);
                  }, 250);
                }}
                onBlur={() => window.setTimeout(() => setKbOpen(false), 200)}
                placeholder={tr('Type how you feel…', 'কেমন লাগছে লিখুন…')}
                maxLength={COMPANION_MESSAGE_CHAR_CAP}
                autoComplete="off"
                enterKeyHint="send"
                rows={1}
                className="max-h-28 min-h-[52px] min-w-0 flex-1 resize-none rounded-3xl border border-[var(--cp-border)] bg-[var(--cp-surface-solid)] px-3.5 py-3 text-base text-[var(--cp-ink)] placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap"
              />
              <button
                type="submit"
                aria-label={tr('Send', 'পাঠান')}
                disabled={!input.trim()}
                className="flex h-[52px] min-h-[52px] shrink-0 items-center justify-center rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)] shadow-sm disabled:bg-transparent disabled:text-[var(--cp-ink)] disabled:opacity-70 disabled:ring-1 disabled:ring-[var(--cp-border)]"
              >
                {tr('Send', 'পাঠান')}
              </button>
            </form>
          </div>
        </aside>
      </div>

      {crisisActive && (
        <>
          <div aria-hidden className="cp-crisis-scrim" />
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cp-crisis-title"
            aria-describedby="cp-crisis-desc"
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                const els = Array.from(
                  e.currentTarget.querySelectorAll<HTMLElement>(
                    'a[href],button:not([disabled])',
                  ),
                );
                const first = els[0];
                const last = els[els.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault();
                  last?.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault();
                  first?.focus();
                }
              }
            }}
            className="cp-enter cp-crisis fixed inset-x-3 mx-auto flex w-auto max-w-xl flex-col rounded-[28px] bg-[var(--cp-crisis-bg)] p-5 shadow-2xl ring-2 ring-[var(--cp-red)]"
          >
            <header className="cp-crisis-head">
              <h2
                id="cp-crisis-title"
                tabIndex={-1}
                className="text-[17px] font-bold leading-snug text-[var(--cp-crisis-ink)] outline-none"
              >
                {tr(
                  'Please get help from a person now',
                  'এখনই একজন মানুষের সাহায্য নিন',
                )}
              </h2>
            </header>
            <div className="cp-crisis-actions mt-3">
              <a
                ref={crisisHeadingRef as React.Ref<HTMLAnchorElement>}
                href="tel:999"
                aria-label={tr(
                  'Call 999 now, Bangladesh emergency number, free, 24 hours',
                  'এখনই ৯৯৯-এ কল করুন, বাংলাদেশের জরুরি নম্বর, ফ্রি, ২৪ ঘণ্টা',
                )}
                className="flex min-h-[56px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--cp-red)] px-4 text-lg font-extrabold text-white shadow-lg"
              >
                <span aria-hidden>☎</span>
                {tr('Call 999', '৯৯৯-এ কল করুন')}
              </a>
              <a
                href="tel:+8809612119911"
                aria-label={tr(
                  'Kaan Pete Roi 09612-119911, available daily from 3pm to 3am, call charges may apply',
                  'কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত, কল চার্জ প্রযোজ্য হতে পারে',
                )}
                className="flex min-h-[52px] w-full min-w-0 flex-col items-center justify-center rounded-2xl border border-[var(--cp-red)] bg-[var(--cp-surface)] px-3 py-1.5 text-center text-[var(--cp-crisis-ink)]"
              >
                <span className="text-sm font-semibold leading-tight">
                  <span aria-hidden>☎ </span>
                  {tr('Call Kaan Pete Roi', 'কান পেতে রই-তে কল করুন')}{' '}
                  <span className="whitespace-nowrap text-[17px] font-extrabold">
                    09612-119911
                  </span>
                </span>
                <span className="text-xs leading-tight">
                  {tr('daily 3pm–3am', 'প্রতিদিন বিকেল ৩টা–রাত ৩টা')}
                </span>
              </a>
              <div className="cp-crisis-exit">
                <button
                  type="button"
                  onClick={exitCrisis}
                  className="min-h-[48px] flex-1 rounded-full border border-[var(--cp-crisis-ink)]/40 bg-transparent px-3.5 text-[13px] font-semibold text-[var(--cp-crisis-ink)] sm:text-sm"
                >
                  {tr("I'm safe — back to chat", 'আমি নিরাপদ আছি — চ্যাটে ফিরুন')}
                </button>
                {(speaking || thinking || listening) && (
                  <button
                    type="button"
                    onClick={stopAll}
                    className="min-h-[48px] shrink-0 rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-[13px] font-semibold text-[var(--cp-ink)] sm:text-sm"
                  >
                    {tr('Stop', 'থামান')}
                  </button>
                )}
              </div>
            </div>
            <div className="cp-crisis-scroll">
              <p
                id="cp-crisis-desc"
                className="text-sm leading-relaxed text-[var(--cp-crisis-ink)]"
              >
                {crisisKind === 'medical'
                  ? tr(
                      'Urgent physical symptoms: go to the nearest hospital now. Ask someone nearby to stay.',
                      'জরুরি শারীরিক লক্ষণ: এখনই কাছের হাসপাতালে যান। কাউকে পাশে থাকতে বলুন।',
                    )
                  : tr(
                      'Emergency line is free, 24h. Kaan Pete Roi: call charges may apply, not 24/7.',
                      'জরুরি নম্বর ফ্রি, ২৪ ঘণ্টা। কান পেতে রই: কল চার্জ লাগতে পারে, ২৪ ঘণ্টা নয়।',
                    )}
              </p>
              {caption && (
                <p
                  aria-live="polite"
                  className="mt-2 text-[15px] font-medium leading-relaxed text-[var(--cp-crisis-ink)]"
                >
                  {caption}
                </p>
              )}
              {notice && (
                <p
                  role="status"
                  className="mt-2 rounded-2xl border border-[var(--cp-red)] px-3 py-2 text-sm leading-relaxed text-[var(--cp-crisis-ink)]"
                >
                  {notice[language]}
                </p>
              )}
              <p className="mt-2 text-xs leading-relaxed text-[var(--cp-crisis-ink)]/80">
                {tr(
                  'Your chat below is kept — you can type there, or come back to it when you are ready.',
                  'নিচে আপনার চ্যাট রাখা আছে — আপনি সেখানে লিখতে পারেন, অথবা প্রস্তুত হলে ফিরে আসতে পারেন।',
                )}
              </p>
            </div>
          </section>
        </>
      )}

      {citationSheet && (
        <CitationSheet
          citation={citationSheet}
          name={name}
          tr={tr}
          onClose={() => setCitationSheet(null)}
        />
      )}
    </main>
  );
}
