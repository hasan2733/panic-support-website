/**
 * Community screen (post, comment, upvote/downvote, verified doctor
 * badge, moderation queue + audit log).
 *
 * Signed-in viewers read/write the live Firestore collections through
 * `useCommunityFirestore`; guests keep the device-local prototype via
 * `communityStore`. The local path is also the test/demo fallback and
 * never touches private journals, check-ins, or contacts.
 * Loaded lazily via `/?community=1` and excluded from the SW precache.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Call999Pill, KaanPeteRoiPill } from '../../components/CrisisPills';
import { useAuth } from '../../context/AuthContext';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useLanguage } from '../../i18n/LanguageContext';
import { DATA_SCOPE_CHANGED_EVENT, getActiveDataScope } from '../../lib/dataStores';
import {
  CommunityWriteError,
  normalizeHandle,
  type CommunityCommentAction,
  type CommunityModerationAction,
} from './communityFirestore';
import { assessCommunityText, displayScore, hasCrisisFlag, voteTotals } from './communitySafety';
import { DEMO_DOCTOR_ID, DEMO_MEMBER_ID } from './communitySeed';
import { useCommunityFirestore } from './useCommunityFirestore';
import {
  COMMENT_BODY_MAX,
  COMMENT_BODY_MIN,
  POST_BODY_MAX,
  POST_BODY_MIN,
  POST_TITLE_MAX,
  POST_TITLE_MIN,
  addComment,
  canModerate,
  createPost,
  deleteComment,
  deletePost,
  editComment,
  editPost,
  filterAndSortPosts,
  getRestriction,
  isCommentVisibleTo,
  isCommentsLocked,
  isCrisisContent,
  loadCommunityState,
  moderateItem,
  openModerationCount,
  reportContent,
  resetCommunityDemo,
  saveCommunityState,
  setDoctorVerification,
  sortCommentsBest,
  toggleSavedPost,
  toggleVote,
} from './communityStore';
import {
  COMMENT_COOLDOWN_MS,
  POST_COOLDOWN_MS,
  REPORT_COOLDOWN_MS,
} from './communityLimits';
import type {
  CommunityComment,
  CommunityPost,
  CommunityRestriction,
  CommunityRole,
  CommunitySettings,
  CommunitySort,
  CommunityState,
  CommunityTab,
  CommunityTopic,
  DoctorVerification,
  HoldReason,
  ModerationReason,
  SafetyFlag,
} from './communityTypes';

/**
 * Adapter from the live Firestore model (useCommunityFirestore) to the
 * shape this screen consumes. Settings come from the public banner doc,
 * the restriction from the viewer's own restriction doc (only when
 * active and unexpired), saved ids from communitySaves, and edit/save
 * actions adapt the hook's signatures to {held, holdReason} results.
 */
interface CommunityRemoteAdapter {
  settings: CommunitySettings;
  restriction: CommunityRestriction | null;
  savedPostIds: string[];
  actions: {
    editPost: (input: {
      postId: string;
      title: string;
      body: string;
      topic: CommunityTopic;
      contentWarning: string | null;
    }) => Promise<{ held: boolean; holdReason: HoldReason | null }>;
    editComment: (input: {
      postId: string;
      commentId: string;
      body: string;
    }) => Promise<{ held: boolean; holdReason: HoldReason | null }>;
    toggleSavedPost: (postId: string) => Promise<{ saved: boolean }>;
  };
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-glow-300 focus-visible:ring-offset-2 focus-visible:ring-offset-night-950';

const TOPICS: {
  id: CommunityTopic | 'all';
  en: string;
  bn: string;
  flairClass: string;
  dotClass: string;
}[] = [
  {
    id: 'all',
    en: 'All',
    bn: 'সব',
    flairClass: 'border-night-700/70 bg-night-900 text-mist-100',
    dotClass: 'bg-mist-400',
  },
  {
    id: 'coping',
    en: 'Coping',
    bn: 'মোকাবিলা',
    flairClass: 'border-glow-400/50 bg-glow-500/15 text-glow-300',
    dotClass: 'bg-glow-400',
  },
  {
    id: 'panic-story',
    en: 'Panic story',
    bn: 'প্যানিকের অভিজ্ঞতা',
    flairClass: 'border-mist-400/40 bg-night-850 text-mist-100',
    dotClass: 'bg-mist-300',
  },
  {
    id: 'question',
    en: 'Question',
    bn: 'প্রশ্ন',
    flairClass: 'border-glow-300/45 bg-night-950 text-mist-50',
    dotClass: 'bg-glow-300',
  },
  {
    id: 'sleep-routine',
    en: 'Sleep & routine',
    bn: 'ঘুম ও রুটিন',
    flairClass: 'border-night-700 bg-night-850 text-mist-300',
    dotClass: 'bg-mist-400',
  },
  {
    id: 'support',
    en: 'Support',
    bn: 'সহায়তা',
    flairClass: 'border-rosesoft-300/50 bg-rosesoft-300/15 text-rosesoft-300',
    dotClass: 'bg-rosesoft-300',
  },
];

function statusLabel(status: string, tr: (en: string, bn: string) => string): string {
  switch (status) {
    case 'approved':
      return tr('approved', 'অনুমোদিত');
    case 'pending':
      return tr('pending', 'অপেক্ষমাণ');
    case 'crisis_hold':
      return tr('held for safety review', 'নিরাপত্তা রিভিউর জন্য রাখা');
    case 'hidden':
      return tr('hidden', 'লুকানো');
    case 'removed':
      return tr('removed', 'সরানো');
    case 'verified':
      return tr('verified', 'যাচাইকৃত');
    case 'revoked':
      return tr('revoked', 'বাতিল');
    case 'expired':
      return tr('expired', 'মেয়াদোত্তীর্ণ');
    default:
      return status;
  }
}

const REPORT_REASONS: { id: ModerationReason; en: string; bn: string }[] = [
  { id: 'crisis-risk', en: 'Safety / crisis risk', bn: 'নিরাপত্তা / সংকটের ঝুঁকি' },
  { id: 'medical-advice', en: 'Medical / dosage advice', bn: 'চিকিৎসা / ওষুধের মাত্রা' },
  { id: 'privacy-leak', en: 'Phone / email / private info', bn: 'ফোন / ইমেইল / ব্যক্তিগত তথ্য' },
  { id: 'harassment', en: 'Harassment or disrespect', bn: 'হয়রানি বা অসম্মান' },
  { id: 'misinfo', en: 'Harmful misinformation', bn: 'ক্ষতিকর ভুল তথ্য' },
  { id: 'spam', en: 'Spam or promotion', bn: 'স্প্যাম বা প্রচারণা' },
  { id: 'other', en: 'Other concern', bn: 'অন্য কোনো উদ্বেগ' },
];

type ReportReceipt = {
  targetType: 'post' | 'comment';
  targetId: string;
  label: string;
  reason: ModerationReason;
  createdAt: number;
  status: 'received' | 'action-taken' | 'no-action';
};

const ROLE_OPTIONS: { id: CommunityRole; en: string; bn: string }[] = [
  { id: 'member', en: 'Member', bn: 'সদস্য' },
  { id: 'verified_doctor', en: 'Verified Dr (demo)', bn: 'যাচাইকৃত ডাক্তার (ডেমো)' },
  { id: 'moderator', en: 'Moderator', bn: 'মডারেটর' },
  { id: 'admin', en: 'Admin', bn: 'অ্যাডমিন' },
];

function flagLabel(flag: SafetyFlag, tr: (en: string, bn: string) => string): string {
  switch (flag) {
    case 'crisis':
      return tr('Crisis signal', 'সংকটের সংকেত');
    case 'medical':
      return tr('Urgent symptom', 'জরুরি শারীরিক লক্ষণ');
    case 'medication-dosage':
      return tr('Medication / dosage', 'ওষুধ / মাত্রা');
    case 'diagnosis-claim':
      return tr('Diagnosis claim', 'রোগ নির্ণয় দাবি');
    case 'invented-contact':
      return tr('Unverified phone number', 'অযাচাইকৃত ফোন নম্বর');
    case 'romantic-or-dependency':
      return tr('Boundary reminder', 'সীমারেখা সতর্কতা');
    case 'pii-phone':
      return tr('Personal phone detected', 'ব্যক্তিগত ফোন নম্বর');
    case 'pii-email':
      return tr('Personal email detected', 'ব্যক্তিগত ইমেইল');
  }
}

function statusPillClass(status: string): string {
  if (status === 'approved' || status === 'verified') {
    return 'border-glow-400/50 bg-glow-500/15 text-glow-300';
  }
  if (status === 'pending' || status === 'crisis_hold' || status === 'hidden' || status === 'revoked' || status === 'expired') {
    return 'border-rosesoft-300/50 bg-rosesoft-300/15 text-rosesoft-300';
  }
  return 'border-night-700/70 bg-night-850 text-mist-300';
}

function formatTime(ts: number, language: string): string {
  try {
    return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function roleActorId(role: CommunityRole): string {
  if (role === 'verified_doctor') return DEMO_DOCTOR_ID;
  if (role === 'moderator') return 'mod-demo';
  if (role === 'admin') return 'admin-demo';
  return DEMO_MEMBER_ID;
}

function defaultHandleForRole(role: CommunityRole): string {
  if (role === 'verified_doctor') return 'Dr. Sample Clinician (Demo)';
  if (role === 'moderator') return 'ModPreview';
  if (role === 'admin') return 'AdminPreview';
  return 'GuestPeer';
}

function actionErrorMessage(
  err: unknown,
  tr: (en: string, bn: string) => string,
): string {
  const message = err instanceof Error ? err.message : '';
  if (message === 'not-verified') {
    return tr(
      'Verify your email address before posting, voting, or reporting.',
      'পোস্ট, ভোট বা রিপোর্ট করার আগে আপনার ইমেইল ঠিকানা যাচাই করুন।',
    );
  }
  if (message === 'not-moderator') {
    return tr(
      'Moderator or Admin role required for this action.',
      'এই কাজের জন্য মডারেটর বা অ্যাডমিন রোল প্রয়োজন।',
    );
  }
  if (message === 'not-admin') {
    return tr(
      'Only the owner admin can verify or revoke doctor badges.',
      'শুধু মালিক অ্যাডমিন ডাক্তার ব্যাজ যাচাই বা বাতিল করতে পারবেন।',
    );
  }
  if (message === 'not-found') {
    return tr('That item no longer exists.', 'এই আইটেমটি আর নেই।');
  }
  if (message === 'held-edit') {
    return tr(
      'This edit contains crisis, medical, dosage, diagnosis, or unverified-contact content, so it cannot stay public. Remove that part or ask a moderator to review it.',
      'এই সম্পাদনায় সংকট, চিকিৎসা, ওষুধের মাত্রা, রোগ নির্ণয় বা অযাচাইকৃত যোগাযোগের বিষয় আছে, তাই এটি পাবলিক থাকতে পারে না। সেই অংশ সরান অথবা মডারেটরকে রিভিউ করতে বলুন।',
    );
  }
  if (message === 'restricted' || message === 'banned') {
    return tr(
      'Your account is restricted from posting right now.',
      'আপনার অ্যাকাউন্টে এখন পোস্ট করার সীমাবদ্ধতা আছে।',
    );
  }
  if (message === 'posting-paused') {
    return tr(
      'Posting is paused by the moderators right now.',
      'মডারেটররা এখন পোস্ট করা সাময়িকভাবে বন্ধ রেখেছেন।',
    );
  }
  if (err instanceof CommunityWriteError && err.code === 'rate-limited') {
    const seconds = Math.max(1, Math.ceil((err.retryAfterMs ?? 0) / 1000));
    return tr(
      `You're going a little fast. Please wait ${seconds}s and try again.`,
      `আপনি একটু দ্রুত যাচ্ছেন। ${seconds} সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন।`,
    );
  }
  if (/permission[-_ ]denied|missing or insufficient permissions/i.test(message)) {
    return tr(
      'The community backend rejected this action. Check that firestore.rules is published and your account has the right role.',
      'কমিউনিটি ব্যাকএন্ড এই কাজটি প্রত্যাখ্যান করেছে। firestore.rules প্রকাশিত হয়েছে এবং আপনার অ্যাকাউন্টের সঠিক রোল আছে কি না দেখুন।',
    );
  }
  return tr('Something went wrong. Please try again.', 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।');
}

function VerifiedBadgeButton({
  badge,
  onClick,
}: {
  badge: DoctorVerification;
  onClick: () => void;
}) {
  const { tr } = useLanguage();
  const isVerified = badge.status === 'verified';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={tr(
        `${isVerified ? 'Verified doctor badge' : 'Revoked doctor badge'}: ${badge.displayName}. Click for details.`,
        `${isVerified ? 'যাচাইকৃত ডাক্তার ব্যাজ' : 'বাতিল ডাক্তার ব্যাজ'}: ${badge.displayName}। বিস্তারিত দেখতে ক্লিক করুন।`,
      )}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${FOCUS_RING} ${
        isVerified
          ? 'border-glow-400/50 bg-glow-500/15 text-glow-300 hover:bg-glow-500/25'
          : 'border-rosesoft-300/50 bg-rosesoft-300/15 text-rosesoft-300 hover:bg-rosesoft-300/25'
      }`}
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3.5 w-3.5 shrink-0"
        aria-hidden
      >
        <path d="M10 2.5 16 5v4.5c0 3.7-2.6 6.7-6 8-3.4-1.3-6-4.3-6-8V5l6-2.5z" />
        {isVerified ? <path d="m7.2 10.2 1.9 1.9 3.8-3.8" /> : <path d="m7.5 7.5 5 5m0-5-5 5" />}
      </svg>
      <span>
        {isVerified
          ? badge.isDemoSample
            ? tr('Verified Dr · Demo', 'যাচাইকৃত ডাক্তার · ডেমো')
            : tr('Verified Dr', 'যাচাইকৃত ডাক্তার')
          : tr('Badge revoked', 'ব্যাজ বাতিল')}
      </span>
    </button>
  );
}

function SafetyPreviewBox({ check }: { check: ReturnType<typeof assessCommunityText> }) {
  const { tr } = useLanguage();
  if (check.flags.length === 0) return null;
  const urgent = check.crisis || check.physical;
  return (
    <div
      role={urgent ? 'alert' : 'status'}
      aria-live="polite"
      className={`rounded-2xl border p-3.5 text-sm leading-relaxed ${
        urgent || check.autoHold
          ? 'border-rosesoft-300/60 bg-rosesoft-300/15 text-mist-50'
          : 'border-glow-400/40 bg-glow-500/10 text-mist-100'
      }`}
    >
      {urgent && (
        <div className="mb-2.5 space-y-2">
          <p className="font-semibold text-rosesoft-300">
            {tr(
              'Support is available right now. Please use the Call 999 button at the top of this page if you feel unsafe or have urgent physical symptoms.',
              'এখনই সাহায্য পাওয়া যায়। অনিরাপদ বোধ করলে বা জরুরি শারীরিক লক্ষণ থাকলে এই পেজের উপরের 999-এ কল বাটন ব্যবহার করুন।',
            )}
          </p>
          {/* No duplicate tel:999 here — the header keeps the single visible tel:999 pill. */}
          <div>
            <KaanPeteRoiPill compact />
          </div>
        </div>
      )}
      {check.autoHold && (
        <p className="font-medium text-mist-50">
          {tr(
            'This will be held in the moderation queue for review before appearing publicly (crisis, urgent symptoms, medication dosage, diagnosis, or unverified phone numbers cannot publish automatically).',
            'পাবলিকভাবে দেখানোর আগে এটি মডারেশন কিউতে রিভিউর জন্য রাখা হবে (সংকট, জরুরি লক্ষণ, ওষুধের মাত্রা, রোগ নির্ণয় বা অযাচাইকৃত ফোন নম্বর স্বয়ংক্রিয়ভাবে প্রকাশ হয় না)।',
          )}
        </p>
      )}
      {!check.autoHold && check.hasPii && (
        <p className="font-medium text-mist-50">
          {tr(
            'Privacy reminder: this looks like it includes a phone number or email. Consider removing personal details before posting.',
            'গোপনীয়তা সতর্কতা: এতে ফোন নম্বর বা ইমেইল আছে বলে মনে হচ্ছে। পোস্ট করার আগে ব্যক্তিগত তথ্য মুছে ফেলার কথা ভাবুন।',
          )}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {check.flags.map((flag) => (
          <span
            key={flag}
            className="rounded-full border border-night-700/70 bg-night-900 px-2.5 py-0.5 text-xs font-medium text-mist-100"
          >
            {flagLabel(flag, tr)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Honest author-facing state notice: pre-moderation pending, crisis hold
 * (999 first, then Kaan Pete Roi 3pm–3am), auto-hidden, removed.
 * Never adds a second tel:999 — the header keeps the single 999 pill.
 */
function AuthorStateBanner({
  status,
  safetyFlags,
  reportCount,
}: {
  status: string;
  safetyFlags: SafetyFlag[];
  reportCount?: number;
}) {
  const { tr } = useLanguage();
  if (status === 'approved') return null;
  if (status === 'crisis_hold' || hasCrisisFlag(safetyFlags)) {
    return (
      <div
        role="alert"
        className="mt-3 space-y-2 rounded-2xl border border-rosesoft-300/60 bg-rosesoft-300/15 p-3.5 text-sm leading-relaxed text-mist-50"
      >
        <p className="font-semibold">
          {tr(
            'Held for a safety review — only you and moderators can see this right now. If you might act on urges to hurt yourself, call 999 now using the button at the top of this page.',
            'নিরাপত্তা রিভিউর জন্য রাখা হয়েছে — এখন শুধু আপনি ও মডারেটররা এটি দেখতে পারছেন। নিজের ক্ষতি করার তাগিদে সাড়া দেওয়ার আশঙ্কা থাকলে এই পেজের উপরের বাটন দিয়ে এখনই 999-এ কল করুন।',
          )}
        </p>
        <p>
          {tr(
            'You can also talk to Kaan Pete Roi on 09612-119911, 3pm–3am.',
            'আপনি কান পেতে রই-এর 09612-119911 নম্বরে বিকাল ৩টা–রাত ৩টা পর্যন্ত কথা বলতে পারেন।',
          )}
        </p>
        <div>
          <KaanPeteRoiPill compact />
        </div>
      </div>
    );
  }
  const copy =
    status === 'pending'
      ? tr(
          'Waiting for moderator review — only you and moderators can see this until it is approved. First posts and safety-flagged content are always reviewed first.',
          'মডারেটর রিভিউর অপেক্ষায় — অনুমোদনের আগে শুধু আপনি ও মডারেটররা এটি দেখতে পারছেন। প্রথম পোস্ট ও নিরাপত্তা-চিহ্নিত কনটেন্ট সবসময় আগে রিভিউ হয়।',
        )
      : status === 'hidden'
        ? tr(
            `Hidden after reports from ${reportCount ?? 'several'} members — a moderator will review it. Only you and moderators can see it now.`,
            `${reportCount ?? 'কয়েকজন'} সদস্যের রিপোর্টের পর লুকানো হয়েছে — একজন মডারেটর এটি রিভিউ করবেন। এখন শুধু আপনি ও মডারেটররা এটি দেখতে পারছেন।`,
          )
        : tr(
            'Removed by a moderator — only you and moderators can see this.',
            'একজন মডারেটর এটি সরিয়ে দিয়েছেন — শুধু আপনি ও মডারেটররা এটি দেখতে পারছেন।',
          );
  return (
    <p
      role="status"
      className="mt-3 rounded-2xl border border-night-700/70 bg-night-950/60 px-3.5 py-2.5 text-sm leading-relaxed text-mist-100"
    >
      {copy}
    </p>
  );
}

function VoteControls({
  votes,
  upvotes,
  downvotes,
  score,
  userId,
  canVote = true,
  isAuthor = false,
  layout = 'inline',
  onVote,
  subjectLabel,
}: {
  votes: Record<string, 1 | -1>;
  upvotes?: number;
  downvotes?: number;
  score?: number;
  userId: string;
  canVote?: boolean;
  /** Authors never see a negative score (or downvote count) on their own content. */
  isAuthor?: boolean;
  /** `rail` = Reddit left vertical rail on md+, horizontal bar on mobile. */
  layout?: 'inline' | 'rail';
  onVote: (value: 1 | -1) => void;
  subjectLabel: string;
}) {
  const { tr } = useLanguage();
  const local = voteTotals(votes);
  const up = upvotes ?? local.upvotes;
  const down = downvotes ?? local.downvotes;
  const total = displayScore(score ?? local.score, isAuthor);
  const mine = votes[userId];
  const disabledHint = tr(
    'Sign in with a verified account and do not vote on your own posts.',
    'যাচাইকৃত অ্যাকাউন্টে সাইন ইন করুন এবং নিজের পোস্টে ভোট দেবেন না।',
  );
  const isRail = layout === 'rail';
  return (
    <div
      className={
        isRail
          ? 'inline-flex flex-row items-center gap-1 rounded-full border border-night-700/70 bg-night-950/70 p-0.5 md:flex md:w-14 md:shrink-0 md:flex-col md:justify-start md:gap-0.5 md:rounded-none md:border-0 md:border-r md:border-night-700/70 md:bg-night-950/45 md:px-1 md:py-3'
          : 'inline-flex items-center gap-1 rounded-full border border-night-700/70 bg-night-900 p-0.5'
      }
      title={canVote ? undefined : disabledHint}
    >
      <button
        type="button"
        onClick={() => onVote(1)}
        disabled={!canVote}
        aria-pressed={mine === 1}
        aria-label={tr(`Upvote ${subjectLabel} (${up})`, `আপভোট ${subjectLabel} (${up})`)}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 text-xs font-semibold transition disabled:opacity-45 ${FOCUS_RING} ${
          mine === 1
            ? 'bg-glow-400 text-on-accent'
            : 'text-mist-100 hover:bg-night-850'
        }`}
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden>
          <path d="M10 4 4.5 11h11L10 4z" strokeLinejoin="round" />
        </svg>
        <span className={isRail ? 'sr-only' : 'tabular-nums'}>{up}</span>
      </button>
      <span
        className={`min-w-7 text-center font-semibold tabular-nums ${
          isRail ? 'text-sm' : 'text-xs'
        } ${
          mine === 1
            ? 'text-glow-300'
            : mine === -1
              ? 'text-rosesoft-300'
              : 'text-mist-100'
        }`}
        title={
          isAuthor
            ? tr(`Score: ${total}`, `স্কোর: ${total}`)
            : tr(`Score: ${total} (${up} up, ${down} down)`, `স্কোর: ${total} (${up} আপ, ${down} ডাউন)`)
        }
      >
        {total}
      </span>
      <button
        type="button"
        onClick={() => onVote(-1)}
        disabled={!canVote}
        aria-pressed={mine === -1}
        aria-label={isAuthor ? tr(`Downvote ${subjectLabel}`, `ডাউনভোট ${subjectLabel}`) : tr(`Downvote ${subjectLabel} (${down})`, `ডাউনভোট ${subjectLabel} (${down})`)}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 text-xs font-semibold transition disabled:opacity-45 ${FOCUS_RING} ${
          mine === -1
            ? 'bg-rosesoft-300 text-night-950'
            : 'text-mist-100 hover:bg-night-850'
        }`}
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden>
          <path d="M10 16 4.5 9h11L10 16z" strokeLinejoin="round" />
        </svg>
        <span className={isRail || isAuthor ? 'sr-only' : 'tabular-nums'}>{isAuthor ? '' : down}</span>
      </button>
    </div>
  );
}

function AuthorAvatar({ handle, isDoctor }: { handle: string; isDoctor: boolean }) {
  const initial = (handle.trim().charAt(0) || '?').toUpperCase();
  return (
    <span
      aria-hidden
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
        isDoctor
          ? 'border-glow-400/60 bg-glow-500/20 text-glow-300'
          : 'border-night-700/70 bg-night-850 text-mist-100'
      }`}
    >
      {initial}
    </span>
  );
}

function DoctorBadgeDialog({
  badge,
  onClose,
}: {
  badge: DoctorVerification;
  onClose: () => void;
}) {
  const { tr, language } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModalDialog(dialogRef, onClose, closeRef);
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-night-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="doctor-badge-dialog-title"
        className="w-full max-w-md rounded-3xl border border-night-700/70 bg-night-900 p-5 shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-glow-300">
              {badge.isDemoSample
                ? tr('Doctor badge · Demo sample', 'ডাক্তার ব্যাজ · ডেমো নমুনা')
                : tr('Verified doctor badge', 'যাচাইকৃত ডাক্তার ব্যাজ')}
            </p>
            <h2
              id="doctor-badge-dialog-title"
              className="font-display mt-1 text-xl font-medium text-mist-50"
            >
              {badge.displayName}
            </h2>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${statusPillClass(badge.status)}`}
          >
            {badge.status === 'verified'
              ? tr('Verified', 'যাচাইকৃত')
              : badge.status === 'revoked'
                ? tr('Revoked', 'বাতিল')
                : tr('Expired', 'মেয়াদোত্তীর্ণ')}
          </span>
        </div>
        <dl className="mt-4 space-y-2 rounded-2xl border border-night-700/70 bg-night-950/60 p-3.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-mist-300">{tr('Registry label', 'নিবন্ধন লেবেল')}</dt>
            <dd className="font-mono text-xs font-semibold text-mist-50">{badge.registryLabel}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-mist-300">{tr('Specialty', 'বিশেষজ্ঞতা')}</dt>
            <dd className="text-right text-mist-50">
              {language === 'bn' ? badge.specialty.bn : badge.specialty.en}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-mist-300">{tr('Verified date', 'যাচাইয়ের তারিখ')}</dt>
            <dd className="tabular-nums text-mist-50">{badge.verifiedAt}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-mist-300">{tr('Expires', 'মেয়াদ শেষ')}</dt>
            <dd className="tabular-nums text-mist-50">{badge.expiresAt}</dd>
          </div>
        </dl>
        <p className="mt-3.5 text-sm leading-relaxed text-mist-300">
          {badge.isDemoSample
            ? tr(
                'Identity verified — general education only, not personal diagnosis, prescription, or treatment. This profile is a fictional demo placeholder.',
                'পরিচয় যাচাইকৃত — কেবল সাধারণ শিক্ষামূলক তথ্যের জন্য; ব্যক্তিগত রোগ নির্ণয়, প্রেসক্রিপশন বা চিকিৎসা নয়। এটি একটি কাল্পনিক ডেমো প্রোফাইল।',
              )
            : tr(
                'Identity verified — general education only, not personal diagnosis, prescription, or treatment.',
                'পরিচয় যাচাইকৃত — কেবল সাধারণ শিক্ষামূলক তথ্যের জন্য; ব্যক্তিগত রোগ নির্ণয়, প্রেসক্রিপশন বা চিকিৎসা নয়।',
              )}
        </p>
        <div className="mt-5 flex justify-end">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className={`min-h-11 rounded-full bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
          >
            {tr('Close', 'বন্ধ করুন')}
          </button>
        </div>
      </div>
    </div>
  );
}

function ReportDialog({
  targetLabel,
  onSubmit,
  onClose,
}: {
  targetLabel: string;
  onSubmit: (reason: ModerationReason, note: string) => void;
  onClose: () => void;
}) {
  const { tr } = useLanguage();
  const [reason, setReason] = useState<ModerationReason>('medical-advice');
  const [note, setNote] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  useModalDialog(dialogRef, onClose, selectRef);
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-night-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-dialog-title"
        className="w-full max-w-md rounded-3xl border border-night-700/70 bg-night-900 p-5 shadow-xl outline-none"
      >
        <h2 id="report-dialog-title" className="font-display text-xl font-medium text-mist-50">
          {tr('Report content', 'কনটেন্ট রিপোর্ট করুন')}
        </h2>
        <p className="mt-1 text-sm text-mist-300">{targetLabel}</p>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(reason, note);
          }}
        >
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-mist-100">
              {tr('Reason', 'কারণ')}
            </span>
            <select
              ref={selectRef}
              value={reason}
              onChange={(e) => setReason(e.target.value as ModerationReason)}
              className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
            >
              {REPORT_REASONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {tr(r.en, r.bn)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-mist-100">
              {tr('Optional note', 'ঐচ্ছিক নোট')}
            </span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={400}
              placeholder={tr('Briefly explain what felt unsafe…', 'কোন বিষয়টি অনিরাপদ মনে হয়েছে সংক্ষেপে লিখুন…')}
              className={`w-full rounded-xl border border-night-700/70 bg-night-950 px-3 py-2.5 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className={`min-h-11 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
            >
              {tr('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              className={`min-h-11 rounded-full bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
            >
              {tr('Submit report', 'রিপোর্ট পাঠান')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ConfirmActionDialog({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { tr } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useModalDialog(dialogRef, onClose, cancelRef);
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-night-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="w-full max-w-sm rounded-3xl border border-night-700/70 bg-night-900 p-5 shadow-xl outline-none"
      >
        <h2 id="confirm-dialog-title" className="font-display text-xl font-medium text-mist-50">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-mist-300">{body}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            className={`min-h-11 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
          >
            {tr('Cancel', 'বাতিল')}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`min-h-11 rounded-full bg-rosesoft-300 px-5 text-sm font-semibold text-night-950 hover:opacity-90 ${FOCUS_RING}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CommunityHost({
  onClose,
  mode = 'auto',
}: {
  onClose: () => void;
  /** `auto` uses Firestore when signed in, local demo otherwise. */
  mode?: 'auto' | 'local' | 'firestore';
}) {
  const { tr, language, setLanguage } = useLanguage();
  const { user } = useAuth();
  const remote = useCommunityFirestore(user);
  const firestoreMode = mode === 'firestore' || (mode === 'auto' && Boolean(user));

  const [scope, setScope] = useState(getActiveDataScope);
  const [localState, setLocalState] = useState<CommunityState>(() => loadCommunityState(scope));
  const [localRole, setLocalRole] = useState<CommunityRole>('member');
  const [activeTab, setActiveTab] = useState<CommunityTab>('feed');
  const [mobileGuidelinesOpen, setMobileGuidelinesOpen] = useState(false);
  const [topicFilter, setTopicFilter] = useState<CommunityTopic | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState<CommunitySort>('recent');
  const [savedOnly, setSavedOnly] = useState(false);
  const [revealedWarnings, setRevealedWarnings] = useState<Record<string, boolean>>({});
  const [highlightPostId, setHighlightPostId] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<{
    postId: string;
    title: string;
    body: string;
    topic: CommunityTopic;
    contentWarning: string;
  } | null>(null);
  const [editingComment, setEditingComment] = useState<{
    postId: string;
    commentId: string;
    body: string;
  } | null>(null);
  const [editError, setEditError] = useState('');
  // Device-local write cooldowns (live mode is rate-limited server-side).
  const lastWriteRef = useRef<{ post: number; comment: number; report: number }>({
    post: 0,
    comment: 0,
    report: 0,
  });
  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({
    'post-seed-1': true,
  });
  const [collapsedComments, setCollapsedComments] = useState<Record<string, boolean>>({});
  const [replyingTo, setReplyingTo] = useState<{ postId: string; commentId: string; handle: string } | null>(null);
  const [nestedDraft, setNestedDraft] = useState('');
  const [nestedError, setNestedError] = useState('');

  // New post form state
  const [composerOpen, setComposerOpen] = useState(false);
  const [postHandle, setPostHandle] = useState(defaultHandleForRole('member'));
  const [postTopic, setPostTopic] = useState<CommunityTopic>('coping');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postContentWarningOn, setPostContentWarningOn] = useState(false);
  const [postContentWarning, setPostContentWarning] = useState('');
  const [postError, setPostError] = useState('');

  // Per-post comment draft & errors
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentErrors, setCommentErrors] = useState<Record<string, string>>({});

  // Moderation reason note
  const [modReason, setModReason] = useState('');
  const [feedback, setFeedback] = useState('');
  const [reportReceipt, setReportReceipt] = useState<ReportReceipt | null>(null);

  // Dialogs
  const [badgeDialog, setBadgeDialog] = useState<DoctorVerification | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'post' | 'comment';
    targetId: string;
    postId: string;
    label: string;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    body: string;
    confirmLabel: string;
    action: () => void;
  } | null>(null);

  // Admin-only doctor verification form (Firestore mode).
  const [doctorUid, setDoctorUid] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [doctorSpecialty, setDoctorSpecialty] = useState('');
  const [doctorRegistry, setDoctorRegistry] = useState('');
  const [doctorExpiry, setDoctorExpiry] = useState(() =>
    new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10),
  );
  const [doctorNote, setDoctorNote] = useState('');
  const [doctorError, setDoctorError] = useState('');

  useEffect(() => {
    const syncScope = () => {
      const nextScope = getActiveDataScope();
      setScope(nextScope);
      setLocalState(loadCommunityState(nextScope));
    };
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, syncScope);
    return () => window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, syncScope);
  }, []);

  const updateLocalState = (next: CommunityState) => {
    setLocalState(next);
    saveCommunityState(next, scope);
  };

  const state = firestoreMode ? remote.state : localState;
  const role: CommunityRole = firestoreMode ? remote.role : localRole;
  const actorId = firestoreMode ? remote.uid : roleActorId(localRole);
  const isMod = firestoreMode ? remote.isModerator : canModerate(localRole);
  const isAdmin = firestoreMode ? remote.isAdmin : localRole === 'admin';
  const remoteSavedPostIds = useMemo(
    () => (remote.saves ?? []).map((save) => save.postId),
    [remote.saves],
  );
  const remoteAdapter: CommunityRemoteAdapter = {
    settings: {
      postingPaused: Boolean(remote.publicSettings?.postingPaused),
      // Live pre-moderation holds every member post/comment until
      // first-post tracking exists; the flag name is the local model's.
      preModerateFirstPost: Boolean(remote.publicSettings?.preModeration),
    },
    restriction:
      remote.myRestriction &&
      remote.myRestriction.status === 'active' &&
      (remote.myRestriction.expiresAt === 0 ||
        remote.myRestriction.expiresAt > Date.now())
        ? {
            kind: remote.myRestriction.kind,
            reason: remote.myRestriction.reason,
            until: remote.myRestriction.expiresAt || null,
            createdAt: remote.myRestriction.createdAt,
          }
        : null,
    savedPostIds: remoteSavedPostIds,
    actions: {
      editPost: async ({ postId, title, body, topic, contentWarning }) => {
        if (!remote.actions.editPost) {
          throw new Error('not-available');
        }
        const result = await remote.actions.editPost(postId, {
          title,
          body,
          topic,
          contentWarning,
        });
        return {
          held: result.held,
          holdReason: result.held
            ? (result.holdReason ??
              (result.flags.includes('crisis') ? 'crisis' : 'safety'))
            : null,
        };
      },
      editComment: async ({ postId, commentId, body }) => {
        if (!remote.actions.editComment) {
          throw new Error('not-available');
        }
        const result = await remote.actions.editComment(
          postId,
          commentId,
          body,
        );
        return {
          held: result.held,
          holdReason: result.held
            ? (result.holdReason ??
              (result.flags.includes('crisis') ? 'crisis' : 'safety'))
            : null,
        };
      },
      toggleSavedPost: async (postId) => {
        const isSaved = remoteSavedPostIds.includes(postId);
        if (isSaved) {
          await remote.actions.unsavePost?.(postId);
          return { saved: false };
        }
        await remote.actions.savePost?.(postId);
        return { saved: true };
      },
    },
  };
  const settings: CommunitySettings = firestoreMode
    ? remoteAdapter.settings
    : (localState.settings ?? {});
  const postingPaused = Boolean(settings.postingPaused);
  const restriction: CommunityRestriction | null = firestoreMode
    ? remoteAdapter.restriction
    : getRestriction(localState, actorId);
  const savedPostIds = firestoreMode
    ? remoteAdapter.savedPostIds
    : (localState.savedPostIds ?? []);
  const canWrite = (firestoreMode ? remote.canWrite : true) && !restriction;
  const canPostNow = canWrite && (!postingPaused || isMod);
  const canVoteOnItem = (authorId: string) =>
    canWrite && Boolean(actorId) && authorId !== actorId;
  const modCount = useMemo(() => openModerationCount(state), [state]);
  const allVisiblePosts = useMemo(
    () =>
      filterAndSortPosts(state, {
        topic: 'all',
        sort,
        viewerId: actorId,
        viewerRole: role,
      }),
    [state, sort, actorId, role],
  );
  const visiblePosts = useMemo(
    () =>
      filterAndSortPosts(
        { ...state, savedPostIds },
        {
          topic: topicFilter,
          sort,
          viewerId: actorId,
          viewerRole: role,
          query: searchQuery,
          savedOnly,
        },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, topicFilter, sort, actorId, role, searchQuery, savedOnly, savedPostIds.join(',')],
  );
  const flairCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allVisiblePosts.length };
    for (const p of allVisiblePosts) {
      counts[p.topic] = (counts[p.topic] ?? 0) + 1;
    }
    return counts;
  }, [allVisiblePosts]);
  const totalVisibleComments = useMemo(
    () =>
      allVisiblePosts.reduce(
        (sum, p) =>
          sum + p.comments.filter((c) => isCommentVisibleTo(c, actorId, role)).length,
        0,
      ),
    [allVisiblePosts, actorId, role],
  );
  const verifiedDoctorCount = useMemo(
    () =>
      Object.values(state.doctorBadges).filter((b) => b.status === 'verified')
        .length,
    [state.doctorBadges],
  );
  const postSafety = useMemo(
    () => assessCommunityText(`${postTitle}\n${postBody}`),
    [postTitle, postBody],
  );
  const isFirstPost =
    !isMod &&
    settings.preModerateFirstPost !== false &&
    !state.posts.some((p) => p.authorId === actorId && p.status === 'approved');
  // Live pre-moderation currently holds every member post (no first-post
  // tracking yet), so the submit label must not promise publishing.
  const willPreModerate = firestoreMode
    ? !isMod && settings.preModerateFirstPost === true
    : isFirstPost;
  const sampleDoctorBadge = firestoreMode
    ? remote.uid
      ? state.doctorBadges[remote.uid]
      : undefined
    : state.doctorBadges[DEMO_DOCTOR_ID];
  const doctorBadgeList = useMemo(
    () => Object.values(state.doctorBadges),
    [state.doctorBadges],
  );

  useEffect(() => {
    if (!firestoreMode || !user) return;
    // Pseudonymous by default: never derive the public handle from the
    // account's real display name or email.
    setPostHandle((current) =>
      current && current !== defaultHandleForRole('member')
        ? current
        : normalizeHandle('', user.uid),
    );
  }, [firestoreMode, user]);

  // Permalink: /?community=1&post=<id> expands, highlights, scrolls to post.
  const permalinkHandledRef = useRef(false);
  useEffect(() => {
    if (permalinkHandledRef.current) return;
    if (firestoreMode && remote.loading) return;
    const targetId = new URLSearchParams(window.location.search).get('post');
    if (!targetId) {
      permalinkHandledRef.current = true;
      return;
    }
    const exists = state.posts.some((post) => post.id === targetId);
    permalinkHandledRef.current = true;
    if (!exists) {
      setFeedback(
        tr(
          'That linked post is not available (removed, held, or not visible to you).',
          'লিংকের পোস্টটি পাওয়া যাচ্ছে না (সরানো, রিভিউতে রাখা, বা আপনার জন্য দৃশ্যমান নয়)।',
        ),
      );
      return;
    }
    setActiveTab('feed');
    setExpandedPostIds((prev) => ({ ...prev, [targetId]: true }));
    setHighlightPostId(targetId);
    window.setTimeout(() => {
      document
        .getElementById(`community-post-${targetId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firestoreMode, remote.loading, state.posts.length]);

  const localCooldownLeft = (kind: 'post' | 'comment' | 'report'): number => {
    if (firestoreMode) return 0;
    const limit =
      kind === 'post'
        ? POST_COOLDOWN_MS
        : kind === 'comment'
          ? COMMENT_COOLDOWN_MS
          : REPORT_COOLDOWN_MS;
    return Math.max(0, lastWriteRef.current[kind] + limit - Date.now());
  };
  const cooldownMessage = (ms: number) =>
    tr(
      `You're going a little fast. Please wait ${Math.ceil(ms / 1000)}s and try again.`,
      `আপনি একটু দ্রুত যাচ্ছেন। ${Math.ceil(ms / 1000)} সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন।`,
    );
  const heldFeedback = (kind: 'post' | 'comment', reason: HoldReason | null): string => {
    if (reason === 'crisis') {
      return tr(
        'Held for a safety review — only you and moderators can see it. If you might act on urges to hurt yourself, call 999 now using the button at the top. Kaan Pete Roi: 09612-119911, 3pm–3am.',
        'নিরাপত্তা রিভিউর জন্য রাখা হয়েছে — শুধু আপনি ও মডারেটররা দেখতে পারছেন। নিজের ক্ষতি করার তাগিদে সাড়া দেওয়ার আশঙ্কা থাকলে উপরের বাটন দিয়ে এখনই 999-এ কল করুন। কান পেতে রই: 09612-119911, বিকাল ৩টা–রাত ৩টা।',
      );
    }
    if (reason === 'first-post') {
      return tr(
        'Your first post is waiting for moderator review before it appears publicly. Only you and moderators can see it for now.',
        'আপনার প্রথম পোস্টটি পাবলিক হওয়ার আগে মডারেটর রিভিউর অপেক্ষায় আছে। আপাতত শুধু আপনি ও মডারেটররা এটি দেখতে পারছেন।',
      );
    }
    return kind === 'post'
      ? tr(
          'Post held in the Moderation queue for safety review.',
          'পোস্টটি নিরাপত্তা রিভিউর জন্য মডারেশন কিউতে রাখা হয়েছে।',
        )
      : tr(
          'Comment held for safety review in Moderation.',
          'মন্তব্যটি নিরাপত্তা রিভিউর জন্য মডারেশনে রাখা হয়েছে।',
        );
  };

  const handleRoleSwitch = (nextRole: CommunityRole) => {
    // Preview roles exist only in the guest local prototype. In live
    // Firestore mode the role comes from Auth/claims and can never be
    // switched from the UI.
    if (firestoreMode) return;
    setLocalRole(nextRole);
    setPostHandle(defaultHandleForRole(nextRole));
    setFeedback(
      tr(
        `Preview role switched to ${ROLE_OPTIONS.find((r) => r.id === nextRole)?.en ?? nextRole} (demo only).`,
        `প্রিভিউ রোল পরিবর্তিত হয়েছে: ${ROLE_OPTIONS.find((r) => r.id === nextRole)?.bn ?? nextRole} (শুধু ডেমো)।`,
      ),
    );
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    const titleLen = postTitle.trim().length;
    const bodyLen = postBody.trim().length;
    if (titleLen < POST_TITLE_MIN || titleLen > POST_TITLE_MAX) {
      setPostError(
        tr(
          `Title must be ${POST_TITLE_MIN}–${POST_TITLE_MAX} characters.`,
          `শিরোনাম ${POST_TITLE_MIN}–${POST_TITLE_MAX} অক্ষরের মধ্যে হতে হবে।`,
        ),
      );
      return;
    }
    if (bodyLen < POST_BODY_MIN || bodyLen > POST_BODY_MAX) {
      setPostError(
        tr(
          `Body must be ${POST_BODY_MIN}–${POST_BODY_MAX} characters.`,
          `মূল লেখা ${POST_BODY_MIN}–${POST_BODY_MAX} অক্ষরের মধ্যে হতে হবে।`,
        ),
      );
      return;
    }
    if (restriction) {
      setPostError(
        tr(
          'Your account is restricted from posting right now.',
          'আপনার অ্যাকাউন্টে এখন পোস্ট করার সীমাবদ্ধতা আছে।',
        ),
      );
      return;
    }
    if (postingPaused && !isMod) {
      setPostError(
        tr(
          'Posting is paused by the moderators right now. You can still read and react later.',
          'মডারেটররা এখন পোস্ট করা সাময়িকভাবে বন্ধ রেখেছেন। আপনি এখনো পড়তে পারছেন।',
        ),
      );
      return;
    }
    if (!canWrite) {
      setPostError(
        tr(
          'Verify your email address before posting.',
          'পোস্ট করার আগে আপনার ইমেইল ঠিকানা যাচাই করুন।',
        ),
      );
      return;
    }
    const cooldown = localCooldownLeft('post');
    if (cooldown > 0) {
      setPostError(cooldownMessage(cooldown));
      return;
    }
    setPostError('');
    const contentWarning = postContentWarningOn
      ? postContentWarning.trim() ||
        tr('Sensitive content', 'সংবেদনশীল কনটেন্ট')
      : null;
    try {
      if (firestoreMode) {
        const result = await remote.actions.createPost({
          topic: postTopic,
          title: postTitle,
          body: postBody,
          authorHandle: postHandle,
          contentWarning,
        });
        setPostTitle('');
        setPostBody('');
        setPostContentWarningOn(false);
        setPostContentWarning('');
        setComposerOpen(false);
        setExpandedPostIds((prev) => ({ ...prev, [result.id]: true }));
        setFeedback(
          result.held
            ? heldFeedback(
                'post',
                hasCrisisFlag(result.flags as SafetyFlag[])
                  ? 'crisis'
                  : 'safety',
              )
            : result.preModerated
              ? tr(
                  'Your post is waiting for moderator review before it appears publicly. Only you and moderators can see it for now.',
                  'আপনার পোস্টটি পাবলিক হওয়ার আগে মডারেটর রিভিউর অপেক্ষায় আছে। আপাতত শুধু আপনি ও মডারেটররা এটি দেখতে পারছেন।',
                )
              : tr(
                  'Post published to the community feed.',
                  'পোস্টটি কমিউনিটি ফিডে প্রকাশিত হয়েছে।',
                ),
        );
        return;
      }
      const result = createPost(localState, {
        authorId: actorId,
        authorHandle: postHandle,
        authorRole: localRole,
        topic: postTopic,
        title: postTitle,
        body: postBody,
        contentWarning,
      });
      if (!result.post) {
        setPostError(
          result.blocked === 'restricted'
            ? tr('Your account is restricted from posting right now.', 'আপনার অ্যাকাউন্টে এখন পোস্ট করার সীমাবদ্ধতা আছে।')
            : tr('Posting is paused by the moderators right now.', 'মডারেটররা এখন পোস্ট করা সাময়িকভাবে বন্ধ রেখেছেন।'),
        );
        return;
      }
      lastWriteRef.current.post = Date.now();
      updateLocalState(result.state);
      setPostTitle('');
      setPostBody('');
      setPostContentWarningOn(false);
      setPostContentWarning('');
      setComposerOpen(false);
      setExpandedPostIds((prev) => ({ ...prev, [result.post!.id]: true }));
      setFeedback(
        result.held
          ? heldFeedback('post', result.holdReason)
          : tr(
              'Post added to the local prototype feed (not published online).',
              'পোস্টটি লোকাল প্রোটোটাইপ ফিডে যোগ হয়েছে (অনলাইনে প্রকাশ হয়নি)।',
            ),
      );
    } catch (err) {
      setPostError(actionErrorMessage(err, tr));
    }
  };

  const handleAddComment = async (post: CommunityPost) => {
    const draft = (commentDrafts[post.id] ?? '').trim();
    if (draft.length < COMMENT_BODY_MIN || draft.length > COMMENT_BODY_MAX) {
      setCommentErrors((prev) => ({
        ...prev,
        [post.id]: tr(
          `Comment must be ${COMMENT_BODY_MIN}–${COMMENT_BODY_MAX} characters.`,
          `মন্তব্য ${COMMENT_BODY_MIN}–${COMMENT_BODY_MAX} অক্ষরের মধ্যে হতে হবে।`,
        ),
      }));
      return;
    }
    if (!canPostNow) {
      setCommentErrors((prev) => ({
        ...prev,
        [post.id]: restriction
          ? tr('Your account is restricted from commenting right now.', 'আপনার অ্যাকাউন্টে এখন মন্তব্য করার সীমাবদ্ধতা আছে।')
          : postingPaused && !isMod
            ? tr('Posting is paused by the moderators right now.', 'মডারেটররা এখন পোস্ট করা সাময়িকভাবে বন্ধ রেখেছেন।')
            : tr('Verify your email address before replying.', 'মন্তব্য করার আগে আপনার ইমেইল ঠিকানা যাচাই করুন।'),
      }));
      return;
    }
    const commentCooldown = localCooldownLeft('comment');
    if (commentCooldown > 0) {
      setCommentErrors((prev) => ({ ...prev, [post.id]: cooldownMessage(commentCooldown) }));
      return;
    }
    setCommentErrors((prev) => ({ ...prev, [post.id]: '' }));
    try {
      if (firestoreMode) {
        const result = await remote.actions.addComment(post.id, {
          body: draft,
          authorHandle: postHandle,
        });
        setCommentDrafts((prev) => ({ ...prev, [post.id]: '' }));
        setFeedback(
          result.held
            ? heldFeedback(
                'comment',
                hasCrisisFlag(result.flags as SafetyFlag[])
                  ? 'crisis'
                  : 'safety',
              )
            : result.preModerated
              ? tr(
                  'Your comment is waiting for moderator review before it appears publicly.',
                  'আপনার মন্তব্যটি পাবলিক হওয়ার আগে মডারেটর রিভিউর অপেক্ষায় আছে।',
                )
              : tr(
                  'Comment added to the community feed.',
                  'মন্তব্য কমিউনিটি ফিডে যোগ হয়েছে।',
                ),
        );
        return;
      }
      const result = addComment(localState, {
        postId: post.id,
        authorId: actorId,
        authorHandle: postHandle,
        authorRole: localRole,
        body: draft,
      });
      if (!result.comment) return;
      lastWriteRef.current.comment = Date.now();
      updateLocalState(result.state);
      setCommentDrafts((prev) => ({ ...prev, [post.id]: '' }));
      setFeedback(
        result.held
          ? heldFeedback('comment', result.holdReason)
          : tr('Comment added locally.', 'মন্তব্য যোগ হয়েছে।'),
      );
    } catch (err) {
      setCommentErrors((prev) => ({ ...prev, [post.id]: actionErrorMessage(err, tr) }));
    }
  };

  const handleVote = async (
    targetType: 'post' | 'comment',
    postId: string,
    targetId: string,
    value: 1 | -1,
    current: 1 | -1 | undefined,
  ) => {
    // No self-votes and no votes on crisis content, in either mode.
    const post = state.posts.find((p) => p.id === postId);
    const target =
      targetType === 'post' ? post : post?.comments.find((c) => c.id === targetId);
    if (!target || target.authorId === actorId || isCrisisContent(target) || restriction) {
      return;
    }
    try {
      if (firestoreMode) {
        await remote.actions.vote(targetType, postId, targetId, value, current);
        return;
      }
      updateLocalState(toggleVote(localState, targetType, postId, targetId, actorId, value));
    } catch (err) {
      setFeedback(actionErrorMessage(err, tr));
    }
  };

  const handleModAction = async (
    targetType: 'post' | 'comment',
    postId: string,
    targetId: string,
    action: 'approve' | 'hide' | 'remove' | 'lock' | 'unlock' | 'pin' | 'unpin',
  ) => {
    const reason = modReason || `${action} via moderation queue`;
    try {
      if (firestoreMode) {
        if (targetType === 'post') {
          await remote.actions.moderatePost(
            postId,
            action as CommunityModerationAction,
            reason,
          );
        } else {
          if (action === 'lock' || action === 'unlock' || action === 'pin' || action === 'unpin') return;
          await remote.actions.moderateComment(
            postId,
            targetId,
            action as CommunityCommentAction,
            reason,
          );
        }
      } else {
        updateLocalState(
          moderateItem(localState, {
            actorId,
            actorRole: localRole,
            targetType,
            postId,
            targetId,
            action,
            reason,
          }),
        );
      }
      setModReason('');
      setFeedback(
        tr(
          `Moderation action "${action}" applied and logged.`,
          `মডারেশন কাজ "${action}" সম্পন্ন ও লগ করা হয়েছে।`,
        ),
      );
    } catch (err) {
      setFeedback(actionErrorMessage(err, tr));
    }
  };

  const handleDoctorToggle = (nextStatus: 'verified' | 'revoked') => {
    const next = setDoctorVerification(localState, {
      actorId,
      actorRole: localRole,
      doctorAuthorId: DEMO_DOCTOR_ID,
      status: nextStatus,
      reason:
        modReason ||
        (nextStatus === 'revoked'
          ? 'Demo revoke by admin preview'
          : 'Demo re-verify by admin preview'),
    });
    updateLocalState(next);
    setModReason('');
    setFeedback(
      nextStatus === 'revoked'
        ? tr(
            'Demo doctor badge revoked and recorded in the audit log.',
            'ডেমো ডাক্তার ব্যাজ বাতিল করে অডিট লগে সংরক্ষণ করা হয়েছে।',
          )
        : tr(
            'Demo doctor badge verified and recorded in the audit log.',
            'ডেমো ডাক্তার ব্যাজ যাচাইকৃত হিসেবে অডিট লগে সংরক্ষণ করা হয়েছে।',
          ),
    );
  };

  const handleFirestoreDoctorBadge = async (
    uid: string,
    status: 'verified' | 'revoked',
    existing?: DoctorVerification,
  ) => {
    const fallbackExpiry = new Date(Date.now() + 365 * 86_400_000);
    const parsedExpiry = existing?.expiresAt ? new Date(existing.expiresAt) : fallbackExpiry;
    const expiresAt = Number.isFinite(parsedExpiry.getTime()) ? parsedExpiry : fallbackExpiry;
    try {
      await remote.actions.setDoctorBadge({
        uid,
        displayName: existing?.displayName ?? doctorName,
        specialty: existing?.specialty.en ?? doctorSpecialty,
        registryLabel: existing?.registryLabel ?? doctorRegistry,
        status,
        expiresAt,
        auditNote:
          doctorNote ||
          modReason ||
          (status === 'revoked' ? 'Revoked by admin' : 'Verified by admin'),
      });
      setFeedback(
        status === 'revoked'
          ? tr(
              'Doctor badge revoked and recorded in the audit log.',
              'ডাক্তার ব্যাজ বাতিল করে অডিট লগে সংরক্ষণ করা হয়েছে।',
            )
          : tr(
              'Doctor badge verified and recorded in the audit log.',
              'ডাক্তার ব্যাজ যাচাইকৃত হিসেবে অডিট লগে সংরক্ষণ করা হয়েছে।',
            ),
      );
    } catch (err) {
      setFeedback(actionErrorMessage(err, tr));
    }
  };

  const handleDoctorForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !doctorUid.trim() ||
      !doctorName.trim() ||
      !doctorSpecialty.trim() ||
      !doctorRegistry.trim()
    ) {
      setDoctorError(
        tr(
          'Fill in the UID, display name, specialty, and registry label.',
          'UID, প্রদর্শিত নাম, বিশেষজ্ঞতা ও নিবন্ধন লেবেল পূরণ করুন।',
        ),
      );
      return;
    }
    const expiry = new Date(`${doctorExpiry}T23:59:59Z`);
    if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) {
      setDoctorError(
        tr('Choose a future expiry date.', 'ভবিষ্যতের একটি মেয়াদ শেষের তারিখ বেছে নিন।'),
      );
      return;
    }
    setDoctorError('');
    try {
      await remote.actions.setDoctorBadge({
        uid: doctorUid.trim(),
        displayName: doctorName.trim(),
        specialty: doctorSpecialty.trim(),
        registryLabel: doctorRegistry.trim(),
        status: 'verified',
        expiresAt: expiry,
        auditNote: doctorNote.trim(),
      });
      setFeedback(
        tr(
          'Doctor badge verified and recorded in the audit log.',
          'ডাক্তার ব্যাজ যাচাইকৃত হিসেবে অডিট লগে সংরক্ষণ করা হয়েছে।',
        ),
      );
      setDoctorUid('');
      setDoctorName('');
      setDoctorSpecialty('');
      setDoctorRegistry('');
      setDoctorNote('');
    } catch (err) {
      setDoctorError(actionErrorMessage(err, tr));
    }
  };

  const handleDeletePost = async (post: CommunityPost) => {
    try {
      if (firestoreMode) await remote.actions.deletePost(post.id);
      else updateLocalState(deletePost(localState, post.id, actorId, localRole));
      setFeedback(tr('Post deleted.', 'পোস্ট মুছে ফেলা হয়েছে।'));
    } catch (err) {
      setFeedback(actionErrorMessage(err, tr));
    }
  };

  const handleDeleteComment = async (post: CommunityPost, comment: CommunityComment) => {
    try {
      if (firestoreMode) await remote.actions.deleteComment(post.id, comment.id);
      else updateLocalState(deleteComment(localState, post.id, comment.id, actorId, localRole));
      setFeedback(tr('Comment deleted.', 'মন্তব্য মুছে ফেলা হয়েছে।'));
    } catch (err) {
      setFeedback(actionErrorMessage(err, tr));
    }
  };

  const handleResolveReport = async (reportId: string) => {
    try {
      if (firestoreMode) await remote.actions.resolveReport(reportId);
      setFeedback(tr('Report marked resolved.', 'রিপোর্ট সমাধান হিসেবে চিহ্নিত হয়েছে।'));
    } catch (err) {
      setFeedback(actionErrorMessage(err, tr));
    }
  };

  const handleNestedReply = async (post: CommunityPost, parentCommentId: string) => {
    const draft = nestedDraft.trim();
    if (draft.length < COMMENT_BODY_MIN || draft.length > COMMENT_BODY_MAX) {
      setNestedError(
        tr(
          `Reply must be ${COMMENT_BODY_MIN}–${COMMENT_BODY_MAX} characters.`,
          `উত্তর ${COMMENT_BODY_MIN}–${COMMENT_BODY_MAX} অক্ষরের মধ্যে হতে হবে।`,
        ),
      );
      return;
    }
    if (!canPostNow) {
      setNestedError(
        restriction
          ? tr('Your account is restricted from commenting right now.', 'আপনার অ্যাকাউন্টে এখন মন্তব্য করার সীমাবদ্ধতা আছে।')
          : tr('Posting is paused or your email is not verified yet.', 'পোস্ট করা বন্ধ আছে অথবা আপনার ইমেইল এখনো যাচাই হয়নি।'),
      );
      return;
    }
    const cooldown = localCooldownLeft('comment');
    if (cooldown > 0) {
      setNestedError(cooldownMessage(cooldown));
      return;
    }
    setNestedError('');
    try {
      if (firestoreMode) {
        const result = await remote.actions.addComment(post.id, {
          body: draft,
          authorHandle: postHandle,
          parentCommentId,
        });
        setCollapsedComments((prev) => ({ ...prev, [parentCommentId]: false }));
        setReplyingTo(null);
        setNestedDraft('');
        setFeedback(
          result.held
            ? heldFeedback(
                'comment',
                hasCrisisFlag(result.flags as SafetyFlag[])
                  ? 'crisis'
                  : 'safety',
              )
            : result.preModerated
              ? tr(
                  'Your reply is waiting for moderator review before it appears publicly.',
                  'আপনার উত্তরটি পাবলিক হওয়ার আগে মডারেটর রিভিউর অপেক্ষায় আছে।',
                )
              : tr('Reply added to thread.', 'থ্রেডে উত্তর যোগ হয়েছে।'),
        );
        return;
      }
      const result = addComment(localState, {
        postId: post.id,
        parentCommentId,
        authorId: actorId,
        authorHandle: postHandle,
        authorRole: localRole,
        body: draft,
      });
      if (!result.comment) return;
      lastWriteRef.current.comment = Date.now();
      updateLocalState(result.state);
      setCollapsedComments((prev) => ({ ...prev, [parentCommentId]: false }));
      setReplyingTo(null);
      setNestedDraft('');
      setFeedback(
        result.held
          ? heldFeedback('comment', result.holdReason)
          : tr('Reply added to thread.', 'থ্রেডে উত্তর যোগ হয়েছে।'),
      );
    } catch (err) {
      setNestedError(actionErrorMessage(err, tr));
    }
  };

  const handleSaveToggle = async (post: CommunityPost) => {
    const isSaved = savedPostIds.includes(post.id);
    try {
      if (firestoreMode) {
        await remoteAdapter.actions.toggleSavedPost(post.id);
      } else {
        updateLocalState(toggleSavedPost(localState, post.id).state);
      }
      setFeedback(
        isSaved
          ? tr('Removed from your saved posts.', 'আপনার সংরক্ষিত পোস্ট থেকে সরানো হয়েছে।')
          : tr('Saved. Find it under the Saved filter.', 'সংরক্ষিত হয়েছে। সংরক্ষিত ফিল্টারে পাবেন।'),
      );
    } catch (err) {
      setFeedback(actionErrorMessage(err, tr));
    }
  };

  const handleSharePost = async (post: CommunityPost) => {
    const url = `${window.location.origin}${window.location.pathname}?community=1&post=${encodeURIComponent(post.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setFeedback(
        firestoreMode
          ? tr('Link copied. Signed-in members can open this post directly.', 'লিংক কপি হয়েছে। সাইন-ইন করা সদস্যরা সরাসরি এই পোস্টটি খুলতে পারবেন।')
          : tr('Link copied. Note: this is the local prototype, so the link only opens this post on this device.', 'লিংক কপি হয়েছে। মনে রাখুন: এটি লোকাল প্রোটোটাইপ, তাই লিংকটি শুধু এই ডিভাইসেই এই পোস্টটি খুলবে।'),
      );
    } catch {
      setFeedback(tr(`Copy this link: ${url}`, `এই লিংকটি কপি করুন: ${url}`));
    }
  };

  const handleEditPostSave = async () => {
    if (!editingPost) return;
    if (
      editingPost.title.trim().length < POST_TITLE_MIN ||
      editingPost.body.trim().length < POST_BODY_MIN
    ) {
      setEditError(
        tr('Title or body is too short.', 'শিরোনাম বা মূল লেখা খুব ছোট।'),
      );
      return;
    }
    setEditError('');
    const contentWarning = editingPost.contentWarning.trim() || null;
    try {
      if (firestoreMode) {
        const result = await remoteAdapter.actions.editPost({
          postId: editingPost.postId,
          title: editingPost.title,
          body: editingPost.body,
          topic: editingPost.topic,
          contentWarning,
        });
        setEditingPost(null);
        setFeedback(
          result.held ? heldFeedback('post', result.holdReason) : tr('Post updated.', 'পোস্ট হালনাগাদ হয়েছে।'),
        );
        return;
      }
      const result = editPost(localState, {
        postId: editingPost.postId,
        actorId,
        title: editingPost.title,
        body: editingPost.body,
        topic: editingPost.topic,
        contentWarning,
      });
      if (!result.post) return;
      updateLocalState(result.state);
      setEditingPost(null);
      setFeedback(
        result.held ? heldFeedback('post', result.holdReason) : tr('Post updated.', 'পোস্ট হালনাগাদ হয়েছে।'),
      );
    } catch (err) {
      setEditError(actionErrorMessage(err, tr));
    }
  };

  const handleEditCommentSave = async () => {
    if (!editingComment) return;
    if (editingComment.body.trim().length < COMMENT_BODY_MIN) {
      setEditError(tr('Comment is too short.', 'মন্তব্য খুব ছোট।'));
      return;
    }
    setEditError('');
    try {
      if (firestoreMode) {
        const result = await remoteAdapter.actions.editComment({
          postId: editingComment.postId,
          commentId: editingComment.commentId,
          body: editingComment.body,
        });
        setEditingComment(null);
        setFeedback(
          result.held ? heldFeedback('comment', result.holdReason) : tr('Comment updated.', 'মন্তব্য হালনাগাদ হয়েছে।'),
        );
        return;
      }
      const result = editComment(localState, {
        postId: editingComment.postId,
        commentId: editingComment.commentId,
        actorId,
        body: editingComment.body,
      });
      if (!result.comment) return;
      updateLocalState(result.state);
      setEditingComment(null);
      setFeedback(
        result.held ? heldFeedback('comment', result.holdReason) : tr('Comment updated.', 'মন্তব্য হালনাগাদ হয়েছে।'),
      );
    } catch (err) {
      setEditError(actionErrorMessage(err, tr));
    }
  };

  const renderComment = (
    post: CommunityPost,
    comment: CommunityComment,
    byParent: Map<string, CommunityComment[]>,
    depth = 0,
  ) => {
    const badge =
      comment.authorRole === 'verified_doctor'
        ? state.doctorBadges[comment.authorId]
        : undefined;
    const canDelete = firestoreMode
      ? isMod
      : comment.authorId === actorId || isAdmin;
    const isOwnComment = comment.authorId === actorId;
    const isDoctorAnswer = comment.authorRole === 'verified_doctor';
    const crisisComment = isCrisisContent(comment);
    const isEditingThis =
      editingComment?.postId === post.id && editingComment.commentId === comment.id;
    const children = byParent.get(comment.id) ?? [];
    const isCollapsed = Boolean(collapsedComments[comment.id]);
    const isReplyingHere =
      replyingTo?.postId === post.id && replyingTo.commentId === comment.id;
    const indentClass =
      depth > 0 ? 'mt-2.5 border-l-2 border-night-700/70 pl-3 sm:pl-4' : '';
    return (
      <li key={comment.id} className={indentClass}>
        <div className="rounded-2xl border border-night-700/70 bg-night-950/60 p-3 sm:p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <AuthorAvatar
              handle={comment.authorHandle}
              isDoctor={comment.authorRole === 'verified_doctor'}
            />
            <span className="text-sm font-semibold text-mist-50">{comment.authorHandle}</span>
            {badge && (
              <VerifiedBadgeButton badge={badge} onClick={() => setBadgeDialog(badge)} />
            )}
            {isDoctorAnswer && depth === 0 && (
              <span className="rounded-full border border-glow-400/50 bg-glow-500/15 px-2 py-0.5 text-xs font-semibold text-glow-300">
                {tr('Verified doctor answer · pinned', 'যাচাইকৃত ডাক্তারের উত্তর · পিন করা')}
              </span>
            )}
            {comment.status !== 'approved' && (
              <span
                className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${statusPillClass(comment.status)}`}
              >
                {statusLabel(comment.status, tr)}
              </span>
            )}
            <span className="text-xs tabular-nums text-mist-400">
              {formatTime(comment.createdAt, language)}
              {comment.editedAt
                ? ` · ${tr('edited', 'সম্পাদিত')}`
                : ''}
            </span>
          </div>
          {isOwnComment && !isCollapsed && (
            <AuthorStateBanner
              status={comment.status}
              safetyFlags={comment.safetyFlags}
              reportCount={comment.reportCount}
            />
          )}
          {!isCollapsed && (
            <>
              {isEditingThis ? (
                <div className="mt-2 space-y-2">
                  <label className="block text-sm">
                    <span className="sr-only">{tr('Edit comment', 'মন্তব্য সম্পাদনা করুন')}</span>
                    <textarea
                      rows={3}
                      value={editingComment.body}
                      maxLength={COMMENT_BODY_MAX}
                      onChange={(e) =>
                        setEditingComment({ ...editingComment, body: e.target.value })
                      }
                      className={`w-full rounded-xl border border-night-700/70 bg-night-950 px-3 py-2 text-sm text-mist-50 ${FOCUS_RING}`}
                    />
                  </label>
                  <SafetyPreviewBox check={assessCommunityText(editingComment.body)} />
                  {editError && (
                    <p role="alert" className="text-xs font-medium text-rosesoft-300">
                      {editError}
                    </p>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingComment(null)}
                      className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                    >
                      {tr('Cancel', 'বাতিল')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEditCommentSave()}
                      className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                    >
                      {tr('Save edit', 'সম্পাদনা সংরক্ষণ করুন')}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-mist-100">
                  {comment.body}
                </p>
              )}
              {comment.safetyFlags.length > 0 && (isMod || comment.authorId === actorId) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {comment.safetyFlags.map((flag) => (
                    <span
                      key={flag}
                      className="rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-2.5 py-0.5 text-xs font-medium text-rosesoft-300"
                    >
                      {flagLabel(flag, tr)}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {!isCollapsed && (
              <>
                {crisisComment ? (
                  <span className="inline-flex min-h-11 items-center rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-3 text-xs font-semibold text-rosesoft-300">
                    {tr('Support, not votes', 'ভোট নয়, সহায়তা')}
                  </span>
                ) : (
                  <VoteControls
                    votes={comment.votes}
                    upvotes={comment.upvotes}
                    downvotes={comment.downvotes}
                    score={comment.score}
                    userId={actorId}
                    isAuthor={isOwnComment}
                    canVote={canVoteOnItem(comment.authorId)}
                    subjectLabel={tr('comment', 'মন্তব্য')}
                    onVote={(val) =>
                      void handleVote('comment', post.id, comment.id, val, comment.votes[actorId])
                    }
                  />
                )}
                {!isCommentsLocked(post) && post.status === 'approved' && canPostNow && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isReplyingHere) {
                        setReplyingTo(null);
                        setNestedError('');
                      } else {
                        setReplyingTo({
                          postId: post.id,
                          commentId: comment.id,
                          handle: comment.authorHandle,
                        });
                        setNestedDraft('');
                        setNestedError('');
                      }
                    }}
                    aria-expanded={isReplyingHere}
                    className={`min-h-11 rounded-full border border-night-700/70 px-3 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                  >
                    {tr('Reply', 'উত্তর')}
                  </button>
                )}
              </>
            )}
            {children.length > 0 && (
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() =>
                  setCollapsedComments((prev) => ({
                    ...prev,
                    [comment.id]: !prev[comment.id],
                  }))
                }
                className={`min-h-11 rounded-full border border-night-700/70 px-3 text-xs font-semibold text-mist-300 hover:bg-night-850 hover:text-mist-50 ${FOCUS_RING}`}
              >
                {isCollapsed
                  ? tr(
                      `Expand thread (${children.length})`,
                      `থ্রেড খুলুন (${children.length})`,
                    )
                  : tr('Collapse', 'সংকুচিত করুন')}
              </button>
            )}
            {!isCollapsed && (
              <button
                type="button"
                disabled={!canWrite}
                onClick={() =>
                  setReportTarget({
                    targetType: 'comment',
                    targetId: comment.id,
                    postId: post.id,
                    label: tr(
                      `Comment by ${comment.authorHandle}`,
                      `${comment.authorHandle}-এর মন্তব্য`,
                    ),
                  })
                }
                className={`min-h-11 rounded-full border border-night-700/70 px-3 text-xs font-medium text-mist-100 hover:bg-night-850 disabled:opacity-45 ${FOCUS_RING}`}
              >
                {tr('Report', 'রিপোর্ট')}
              </button>
            )}
            {!isCollapsed && isOwnComment && comment.status !== 'removed' && (
              <button
                type="button"
                aria-expanded={isEditingThis}
                onClick={() => {
                  setEditError('');
                  setEditingComment(
                    isEditingThis
                      ? null
                      : { postId: post.id, commentId: comment.id, body: comment.body },
                  );
                }}
                className={`min-h-11 rounded-full border border-night-700/70 px-3 text-xs font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
              >
                {tr('Edit', 'সম্পাদনা')}
              </button>
            )}
            {!isCollapsed && canDelete && (
              <button
                type="button"
                onClick={() =>
                  setConfirmState({
                    title: tr('Delete comment?', 'মন্তব্য মুছে ফেলবেন?'),
                    body: firestoreMode
                      ? tr(
                          'This permanently removes the comment for everyone and records the deletion in the moderation log.',
                          'এটি সবার জন্য মন্তব্যটি স্থায়ীভাবে মুছে ফেলবে এবং মডারেশন লগে রেকর্ড রাখবে।',
                        )
                      : tr(
                          'This removes the comment and any nested replies from this device prototype.',
                          'এটি এই ডিভাইসের প্রোটোটাইপ থেকে মন্তব্য এবং এর উত্তরগুলো মুছে ফেলবে।',
                        ),
                    confirmLabel: tr('Delete', 'মুছুন'),
                    action: () => void handleDeleteComment(post, comment),
                  })
                }
                className={`min-h-11 rounded-full border border-rosesoft-300/50 px-3 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/15 ${FOCUS_RING}`}
              >
                {tr('Delete', 'মুছুন')}
              </button>
            )}
          </div>

          {!isCollapsed && isReplyingHere && (
            <div className="mt-3 space-y-2 border-t border-night-700/70 pt-3">
              <p className="text-xs font-medium text-mist-300">
                {tr(`Replying to ${replyingTo.handle}`, `${replyingTo.handle}-কে উত্তর দিচ্ছেন`)}
              </p>
              <label className="block text-sm">
                <span className="sr-only">
                  {tr(`Reply to ${replyingTo.handle}`, `${replyingTo.handle}-কে উত্তর লিখুন`)}
                </span>
                <textarea
                  rows={2}
                  value={nestedDraft}
                  maxLength={COMMENT_BODY_MAX}
                  onChange={(e) => setNestedDraft(e.target.value)}
                  placeholder={tr('Write a calm, supportive reply…', 'একটি শান্ত, সহায়ক উত্তর লিখুন…')}
                  className={`w-full rounded-xl border border-night-700/70 bg-night-950 px-3 py-2 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                />
              </label>
              <SafetyPreviewBox check={assessCommunityText(nestedDraft)} />
              {nestedError && (
                <p role="alert" className="text-xs font-medium text-rosesoft-300">
                  {nestedError}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(null);
                    setNestedError('');
                  }}
                  className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                >
                  {tr('Cancel', 'বাতিল')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleNestedReply(post, comment.id)}
                  className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                >
                  {tr('Post reply', 'উত্তর দিন')}
                </button>
              </div>
            </div>
          )}
        </div>

        {!isCollapsed && children.length > 0 && (
          <ul className="space-y-2">
            {children.map((child) =>
              renderComment(post, child, byParent, Math.min(depth + 1, 3)),
            )}
          </ul>
        )}
      </li>
    );
  };

  const openReports = state.reports.filter((r) => r.status === 'open');
  const receiptStatus = reportReceipt
    ? state.reports.find(
        (r) =>
          r.reporterId === actorId &&
          r.targetType === reportReceipt.targetType &&
          r.targetId === reportReceipt.targetId,
      )?.status === 'resolved'
      ? 'action-taken'
      : reportReceipt.status
    : null;
  const pendingPosts = state.posts.filter(
    (p) => p.status === 'pending' || p.status === 'crisis_hold',
  );
  const pendingComments = state.posts.flatMap((post) =>
    post.comments
      .filter(
        (comment) => comment.status === 'pending' || comment.status === 'crisis_hold',
      )
      .map((comment) => ({ post, comment })),
  );

  return (
    <div className="min-h-screen bg-night-950 text-mist-50">
      <header className="sticky top-0 z-30 border-b border-night-700/70 bg-night-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Back to app', 'অ্যাপে ফিরুন')}
              className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-night-700/70 bg-night-900 px-3 text-sm font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
            >
              <span aria-hidden>←</span>
              <span className="hidden sm:inline">{tr('Back', 'ফিরুন')}</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-semibold leading-tight text-mist-50 sm:text-lg">
                {tr('Community', 'কমিউনিটি')}
              </h1>
              <p className="truncate text-xs text-mist-300">
                {firestoreMode
                  ? tr('Live community · signed in', 'লাইভ কমিউনিটি · সাইন ইন করা')
                  : tr('Guest · local prototype, not live', 'অতিথি · লোকাল প্রোটোটাইপ, লাইভ নয়')}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setLanguage(language === 'bn' ? 'en' : 'bn')}
              aria-label={tr('Switch to Bangla', 'ইংরেজিতে পরিবর্তন করুন')}
              className={`min-h-11 min-w-11 rounded-full border border-night-700/70 bg-night-900 px-3 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
            >
              {language === 'bn' ? 'EN' : 'বাংলা'}
            </button>
            {/* Exactly one visible tel:999 across every Community state. */}
            <Call999Pill />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-3 py-4 pb-16 sm:px-6">
        <section
          aria-label={tr('Community notice and role', 'কমিউনিটি তথ্য ও রোল')}
          className="rounded-3xl border border-night-700/70 bg-night-900/90 p-4"
        >
          {firestoreMode ? (
            <>
              <p className="text-sm leading-relaxed text-mist-100">
                {tr(
                  'Live community. Approved posts are public to signed-in members; crisis or medical content is held for moderation. Never share phone numbers, emails, or private health details. Your journal, check-ins, and contacts are never shared here.',
                  'লাইভ কমিউনিটি। অনুমোদিত পোস্ট সাইন-ইন করা সদস্যদের কাছে দৃশ্যমান; সংকট বা চিকিৎসা সংক্রান্ত কনটেন্ট মডারেশনের জন্য রাখা হয়। ফোন নম্বর, ইমেইল বা ব্যক্তিগত স্বাস্থ্য তথ্য কখনো শেয়ার করবেন না। আপনার জার্নাল, চেক-ইন বা কন্টাক্ট কখনো এখানে শেয়ার হয় না।',
                )}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-glow-400/40 bg-glow-500/10 px-2.5 py-1 font-semibold text-glow-300">
                  {tr('Signed in as', 'সাইন ইন করেছেন')}{' '}
                  {postHandle || tr('Member', 'সদস্য')} ·{' '}
                  {tr('pseudonymous', 'ছদ্মনামে')}
                </span>
                <span className="rounded-full border border-night-700/70 bg-night-950 px-2.5 py-1 font-semibold text-mist-100">
                  {ROLE_OPTIONS.find((r) => r.id === role)?.en ?? role}
                </span>
                {!canWrite && !restriction && (
                  <span className="rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-2.5 py-1 font-semibold text-rosesoft-300">
                    {tr(
                      'Verify your email to post, vote, or report',
                      'পোস্ট, ভোট বা রিপোর্ট করতে ইমেইল যাচাই করুন',
                    )}
                  </span>
                )}
              </div>
              {isAdmin && (
                <p className="mt-2 text-xs text-mist-300">
                  {tr(
                    'Owner admin: you can moderate content and verify doctor badges. The verifiedDoctor custom claim must still be granted by a trusted backend before a badge confers posting rights.',
                    'মালিক অ্যাডমিন: আপনি কনটেন্ট মডারেট ও ডাক্তার ব্যাজ যাচাই করতে পারেন। ব্যাজ পোস্ট করার অধিকার দেবে শুধু তখনই, যখন বিশ্বস্ত ব্যাকএন্ড verifiedDoctor কাস্টম ক্লেইম দেবে।',
                  )}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-mist-100">
                {tr(
                  'Device-local prototype only — nothing is published online. Posts, comments, votes, moderation logs, and the sample doctor badge (BMDC-DEMO-00000) are fictional demos stored only in this browser. Your journal, check-ins, and contacts are never shared here.',
                  'এটি কেবল এই ডিভাইসের লোকাল প্রোটোটাইপ — অনলাইনে কিছু প্রকাশ হয় না। পোস্ট, মন্তব্য, ভোট, মডারেশন লগ এবং নমুনা ডাক্তার ব্যাজ (BMDC-DEMO-00000) কাল্পনিক ডেমো, যা কেবল এই ব্রাউজারে থাকে। আপনার জার্নাল, চেক-ইন বা কন্টাক্ট কখনো এখানে শেয়ার হয় না।',
                )}
              </p>
              <div className="mt-3">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-mist-300">
                  {tr('Preview role (demo only — server enforced in production)', 'প্রিভিউ রোল (শুধু ডেমো — প্রোডাকশনে সার্ভার নিয়ন্ত্রণ করবে)')}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label={tr('Preview role', 'প্রিভিউ রোল')}>
                  {ROLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleRoleSwitch(opt.id)}
                      aria-pressed={role === opt.id}
                      className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition ${FOCUS_RING} ${
                        role === opt.id
                          ? 'border-glow-400 bg-glow-400 text-on-accent'
                          : 'border-night-700/70 bg-night-950 text-mist-100 hover:bg-night-850'
                      }`}
                    >
                      {tr(opt.en, opt.bn)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </section>

        {restriction && (
          <div
            role="alert"
            className="rounded-2xl border border-rosesoft-300/60 bg-rosesoft-300/15 px-4 py-3 text-sm leading-relaxed text-mist-50"
          >
            <p className="font-semibold">
              {restriction.kind === 'banned'
                ? tr('Your community account is banned.', 'আপনার কমিউনিটি অ্যাকাউন্ট নিষিদ্ধ করা হয়েছে।')
                : tr('Your community account is muted.', 'আপনার কমিউনিটি অ্যাকাউন্ট মিউট করা হয়েছে।')}
            </p>
            <p className="mt-1">
              {tr(
                'You can still read posts, but you cannot post, comment, or vote',
                'আপনি এখনো পোস্ট পড়তে পারছেন, কিন্তু পোস্ট, মন্তব্য বা ভোট দিতে পারছেন না',
              )}
              {restriction.until
                ? tr(
                    ` until ${formatTime(restriction.until, language)}.`,
                    ` — ${formatTime(restriction.until, language)} পর্যন্ত।`,
                  )
                : tr(' until a moderator lifts this.', ' — একজন মডারেটর এটি তুলে না নেওয়া পর্যন্ত।')}
              {restriction.reason
                ? ` ${tr('Reason given:', 'দেওয়া কারণ:')} ${restriction.reason}`
                : ''}
            </p>
          </div>
        )}

        {postingPaused && (
          <div
            role="status"
            className="rounded-2xl border border-night-700/70 bg-night-900 px-4 py-3 text-sm leading-relaxed text-mist-100"
          >
            {isMod
              ? tr(
                  'Posting is paused for members. As a moderator you can still post announcements.',
                  'সদস্যদের জন্য পোস্ট করা বন্ধ আছে। মডারেটর হিসেবে আপনি এখনো ঘোষণা পোস্ট করতে পারছেন।',
                )
              : tr(
                  'Posting is paused by the moderators right now. Reading stays open; please check back later.',
                  'মডারেটররা এখন পোস্ট করা সাময়িকভাবে বন্ধ রেখেছেন। পড়া চালু আছে; পরে আবার দেখুন।',
                )}
          </div>
        )}

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-2 rounded-2xl border border-glow-400/40 bg-glow-500/10 px-4 py-2.5 text-sm text-mist-50"
          >
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback('')}
              className={`min-h-11 min-w-11 shrink-0 rounded-full text-xs font-semibold text-glow-300 hover:bg-glow-500/15 ${FOCUS_RING}`}
              aria-label={tr('Dismiss message', 'বার্তা বন্ধ করুন')}
            >
              ×
            </button>
          </div>
        )}

        {reportReceipt && receiptStatus && (
          <div
            role="status"
            aria-label={tr('Your report receipt', 'আপনার রিপোর্টের রসিদ')}
            className="rounded-2xl border border-night-700/70 bg-night-900 px-4 py-3 text-sm text-mist-100"
          >
            <p className="font-semibold text-mist-50">
              {tr('Your report receipt', 'আপনার রিপোর্টের রসিদ')}
            </p>
            <p className="mt-1 text-mist-300">{reportReceipt.label}</p>
            <p className="mt-1 text-xs text-mist-400">
              {formatTime(reportReceipt.createdAt, language)} ·{' '}
              {tr(
                REPORT_REASONS.find((r) => r.id === reportReceipt.reason)?.en ?? 'Report',
                REPORT_REASONS.find((r) => r.id === reportReceipt.reason)?.bn ?? 'রিপোর্ট',
              )}
            </p>
            <p className="mt-1 text-xs text-mist-300">
              {receiptStatus === 'action-taken'
                ? tr('Status: action taken', 'অবস্থা: ব্যবস্থা নেওয়া হয়েছে')
                : receiptStatus === 'no-action'
                  ? tr('Status: no action', 'অবস্থা: কোনো ব্যবস্থা নয়')
                  : tr('Status: received', 'অবস্থা: গ্রহণ করা হয়েছে')}
            </p>
          </div>
        )}

        {firestoreMode && remote.error && (
          <div
            role="alert"
            className="rounded-2xl border border-rosesoft-300/50 bg-rosesoft-300/15 px-4 py-2.5 text-sm text-mist-50"
          >
            {remote.error === 'role-check-failed'
              ? tr(
                  'Could not check your moderator role. Some moderation tools may stay hidden until you reload.',
                  'আপনার মডারেটর রোল যাচাই করা যায়নি। কিছু মডারেশন টুল রিলোড না করা পর্যন্ত লুকানো থাকতে পারে।',
                )
              : tr(
                  'The community stream could not load. Check your connection and that firestore.rules is published.',
                  'কমিউনিটি স্ট্রিম লোড হয়নি। সংযোগ এবং firestore.rules প্রকাশিত আছে কি না দেখুন।',
                )}
          </div>
        )}

        {firestoreMode && remote.loading && (
          <div
            role="status"
            className="rounded-2xl border border-night-700/70 bg-night-900 px-4 py-2.5 text-sm text-mist-300"
          >
            {tr('Loading the live community…', 'লাইভ কমিউনিটি লোড হচ্ছে…')}
          </div>
        )}

        <div
          role="tablist"
          aria-label={tr('Community sections', 'কমিউনিটি অংশসমূহ')}
          className="flex flex-wrap gap-2"
        >
          {(
            [
              { id: 'feed', en: 'Feed', bn: 'ফিড' },
              {
                id: 'moderation',
                en: `Moderation (${modCount})`,
                bn: `মডারেশন (${modCount})`,
              },
              { id: 'doctors', en: 'Doctor badge', bn: 'ডাক্তার ব্যাজ' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition ${FOCUS_RING} ${
                activeTab === tab.id
                  ? 'border-glow-400 bg-glow-400 text-on-accent'
                  : 'border-night-700/70 bg-night-900 text-mist-100 hover:bg-night-850'
              }`}
            >
              {tr(tab.en, tab.bn)}
            </button>
          ))}
        </div>

        {activeTab === 'feed' && (
          <>
          <section className="rounded-3xl border border-night-700/70 bg-night-900 lg:hidden">
            <button
              type="button"
              aria-expanded={mobileGuidelinesOpen}
              onClick={() => setMobileGuidelinesOpen((open) => !open)}
              className={`flex min-h-11 w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-mist-50 ${FOCUS_RING}`}
            >
              {tr('Community guidelines', 'কমিউনিটির নিয়মাবলি')}
              <span aria-hidden="true">{mobileGuidelinesOpen ? '−' : '+'}</span>
            </button>
            {mobileGuidelinesOpen && (
              <ul className="border-t border-night-700/70 px-7 py-3 text-xs leading-relaxed text-mist-300">
                <li>{tr('Use a calm, respectful tone.', 'শান্ত ও সম্মানজনক ভাষা ব্যবহার করুন।')}</li>
                <li>{tr('No medication doses, prescriptions, or diagnosis.', 'ওষুধের মাত্রা, প্রেসক্রিপশন বা রোগ নির্ণয় দেবেন না।')}</li>
                <li>{tr('Protect privacy — avoid phone numbers or emails.', 'গোপনীয়তা রক্ষা করুন — ফোন নম্বর বা ইমেইল দেবেন না।')}</li>
                <li>{tr('If unsafe, use the Call 999 button in the header.', 'অনিরাপদ লাগলে উপরের 999-এ কল বাটন ব্যবহার করুন।')}</li>
              </ul>
            )}
          </section>
          <section className="flex flex-col gap-5 lg:flex-row lg:items-start">
            <div className="min-w-0 flex-1 space-y-4">
              {/* Search + sort + New post toolbar */}
              <div className="space-y-3 rounded-3xl border border-night-700/70 bg-night-900/90 p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-0 flex-1 basis-full sm:basis-52">
                    <label htmlFor="community-search" className="sr-only">
                      {tr('Search posts and comments', 'পোস্ট ও মন্তব্য খুঁজুন')}
                    </label>
                    <input
                      id="community-search"
                      type="text"
                      role="searchbox"
                      inputMode="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={tr(
                        'Search posts, comments, flairs…',
                        'পোস্ট, মন্তব্য বা ফ্লেয়ার খুঁজুন…',
                      )}
                      className={`min-h-11 w-full rounded-full border border-night-700/70 bg-night-950 pl-4 pr-12 text-sm text-mist-50 placeholder:text-mist-400 ${FOCUS_RING}`}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label={tr('Clear search', 'খোঁজা মুছুন')}
                        className={`absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-sm font-semibold text-mist-300 hover:bg-night-850 hover:text-mist-50 ${FOCUS_RING}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                  <div className="inline-flex items-center gap-1 rounded-full border border-night-700/70 bg-night-950 p-1">
                    <button
                      type="button"
                      onClick={() => setSort('recent')}
                      aria-pressed={sort === 'recent'}
                      className={`min-h-11 rounded-full px-3 text-xs font-semibold ${FOCUS_RING} ${
                        sort === 'recent'
                          ? 'bg-night-850 text-mist-50'
                          : 'text-mist-300 hover:text-mist-50'
                      }`}
                    >
                      {tr('Recent', 'সাম্প্রতিক')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSort('hot')}
                      aria-pressed={sort === 'hot'}
                      aria-describedby="community-sort-hot-help"
                      className={`min-h-11 rounded-full px-3 text-xs font-semibold ${FOCUS_RING} ${
                        sort === 'hot'
                          ? 'bg-night-850 text-mist-50'
                          : 'text-mist-300 hover:text-mist-50'
                      }`}
                    >
                      {tr('Hot', 'হট')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSort('top')}
                      aria-pressed={sort === 'top'}
                      aria-describedby="community-sort-top-help"
                      className={`min-h-11 rounded-full px-3 text-xs font-semibold ${FOCUS_RING} ${
                        sort === 'top'
                          ? 'bg-night-850 text-mist-50'
                          : 'text-mist-300 hover:text-mist-50'
                      }`}
                    >
                      {tr('Top', 'সেরা')}
                    </button>
                  </div>
                  <span id="community-sort-hot-help" className="sr-only">
                    {tr('Hot shows posts with recent activity and votes.', 'হট সাম্প্রতিক কার্যকলাপ ও ভোট পাওয়া পোস্ট দেখায়।')}
                  </span>
                  <span id="community-sort-top-help" className="sr-only">
                    {tr('Top shows posts with the highest vote scores.', 'সেরা সর্বোচ্চ ভোট পাওয়া পোস্ট দেখায়।')}
                  </span>
                  <button
                    type="button"
                    aria-pressed={savedOnly}
                    onClick={() => setSavedOnly((v) => !v)}
                    className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold ${FOCUS_RING} ${
                      savedOnly
                        ? 'border-glow-400 bg-glow-500/15 text-glow-300'
                        : 'border-night-700/70 bg-night-950 text-mist-300 hover:bg-night-850 hover:text-mist-50'
                    }`}
                  >
                    {tr(`Saved (${savedPostIds.length})`, `সংরক্ষিত (${savedPostIds.length})`)}
                  </button>
                  <button
                    type="button"
                    disabled={!canPostNow}
                    onClick={() => setComposerOpen((v) => !v)}
                    aria-expanded={composerOpen}
                    className={`min-h-11 rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent hover:bg-glow-300 disabled:opacity-45 ${FOCUS_RING}`}
                  >
                    {composerOpen ? tr('Close composer', 'লেখা বন্ধ করুন') : tr('New post', 'নতুন পোস্ট')}
                  </button>
                </div>

                {/* Flair filter chips (scrollable single row on narrow mobile, wrapped on sm+) */}
                <div
                  className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 pr-4 [mask-image:linear-gradient(to_right,black_90%,transparent_100%)] sm:flex-wrap sm:overflow-visible sm:pb-0 sm:pr-0 sm:[mask-image:none]"
                  role="group"
                  aria-label={tr('Filter by topic', 'বিষয় অনুযায়ী দেখুন')}
                >
                  {TOPICS.map((t) => {
                    const active = topicFilter === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTopicFilter(t.id)}
                        aria-pressed={active}
                        className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${FOCUS_RING} ${
                          active
                            ? t.flairClass
                            : 'border-night-700/70 bg-night-950 text-mist-300 hover:bg-night-850 hover:text-mist-50'
                        }`}
                      >
                        <span aria-hidden className={`h-2 w-2 rounded-full ${t.dotClass}`} />
                        <span>{tr(t.en, t.bn)}</span>
                        <span className="tabular-nums opacity-80">{flairCounts[t.id] ?? 0}</span>
                      </button>
                    );
                  })}
                </div>

                {(searchQuery.trim() !== '' || topicFilter !== 'all') && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mist-300">
                    <span>
                      {tr(
                        `Showing ${visiblePosts.length} of ${allVisiblePosts.length} posts`,
                        `${allVisiblePosts.length}টি পোস্টের মধ্যে ${visiblePosts.length}টি দেখাচ্ছে`,
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setTopicFilter('all');
                      }}
                      className={`min-h-11 rounded-full border border-night-700/70 px-3 font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                    >
                      {tr('Clear filters', 'ফিল্টার মুছুন')}
                    </button>
                  </div>
                )}
                <p role="status" aria-live="polite" className="sr-only">
                  {tr(
                    `Showing ${visiblePosts.length} of ${allVisiblePosts.length} posts`,
                    `${allVisiblePosts.length}টি পোস্টের মধ্যে ${visiblePosts.length}টি দেখাচ্ছে`,
                  )}
                </p>
              </div>

            {composerOpen && (
              <form
                onSubmit={handleCreatePost}
                className="space-y-3 rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5"
              >
                <h2 className="font-display text-lg font-medium text-mist-50">
                  {tr('Write a community post', 'কমিউনিটিতে পোস্ট লিখুন')}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-mist-100">
                      {tr('Pseudonym (avoid real name)', 'ছদ্মনাম (আসল নাম এড়িয়ে চলুন)')}
                    </span>
                    <input
                      type="text"
                      value={postHandle}
                      onChange={(e) => setPostHandle(e.target.value)}
                      maxLength={40}
                      className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-mist-100">
                      {tr('Topic', 'বিষয়')}
                    </span>
                    <select
                      value={postTopic}
                      onChange={(e) => setPostTopic(e.target.value as CommunityTopic)}
                      className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                    >
                      {TOPICS.filter((t) => t.id !== 'all').map((t) => (
                        <option key={t.id} value={t.id}>
                          {tr(t.en, t.bn)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="block text-sm">
                  <span className="mb-1 flex items-center justify-between font-medium text-mist-100">
                    <span>{tr('Title', 'শিরোনাম')}</span>
                    <span className="text-xs tabular-nums text-mist-400">
                      {postTitle.trim().length}/{POST_TITLE_MAX}
                    </span>
                  </span>
                  <input
                    type="text"
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    maxLength={POST_TITLE_MAX}
                    placeholder={tr('e.g. What helped you settle after waking up anxious?', 'যেমন: হঠাৎ ঘুম ভেঙে অস্থির লাগলে কী আপনাকে শান্ত হতে সাহায্য করেছে?')}
                    className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 flex items-center justify-between font-medium text-mist-100">
                    <span>{tr('Post details', 'পোস্টের বিস্তারিত')}</span>
                    <span className="text-xs tabular-nums text-mist-400">
                      {postBody.trim().length}/{POST_BODY_MAX}
                    </span>
                  </span>
                  <textarea
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    rows={4}
                    maxLength={POST_BODY_MAX}
                    placeholder={tr('Share calmly. Avoid personal phone numbers, emails, or medication dosages.', 'শান্তভাবে শেয়ার করুন। ব্যক্তিগত ফোন নম্বর, ইমেইল বা ওষুধের মাত্রা লিখবেন না।')}
                    className={`w-full rounded-xl border border-night-700/70 bg-night-950 px-3 py-2.5 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                  />
                </label>
                <div className="rounded-2xl border border-night-700/70 bg-night-950/60 p-3.5">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-mist-100">
                    <input
                      type="checkbox"
                      checked={postContentWarningOn}
                      onChange={(e) => setPostContentWarningOn(e.target.checked)}
                      className="h-5 w-5 shrink-0 accent-emerald-300"
                    />
                    <span>
                      {tr(
                        'Add a content warning (body stays blurred until each reader chooses to reveal it)',
                        'কনটেন্ট সতর্কতা যোগ করুন (প্রতিটি পাঠক নিজে খুলতে না চাইলে মূল লেখা ঝাপসা থাকবে)',
                      )}
                    </span>
                  </label>
                  {postContentWarningOn && (
                    <label className="mt-2 block text-sm">
                      <span className="mb-1 flex items-center justify-between font-medium text-mist-100">
                        <span>{tr('Warning label', 'সতর্কতার লেবেল')}</span>
                        <span className="text-xs tabular-nums text-mist-400">
                          {postContentWarning.length}/80
                        </span>
                      </span>
                      <input
                        type="text"
                        value={postContentWarning}
                        onChange={(e) => setPostContentWarning(e.target.value)}
                        maxLength={80}
                        placeholder={tr('e.g. Panic symptoms described', 'যেমন: প্যানিকের লক্ষণ বর্ণনা করা হয়েছে')}
                        className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                      />
                      <span className="mt-1 block text-xs leading-relaxed text-mist-400">
                        {tr(
                          'Examples: “Panic symptoms described”, “Hospital visit mentioned”, or “Difficult night”. These are examples only and are not filled in automatically.',
                          'উদাহরণ: “প্যানিকের লক্ষণ বর্ণনা”, “হাসপাতালে যাওয়ার কথা”, বা “কঠিন রাত”। এগুলো শুধু উদাহরণ, নিজে থেকে ঘরে বসবে না।',
                        )}
                      </span>
                    </label>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-mist-300">
                  {tr(
                    'Your first post is reviewed by a moderator before it appears publicly. Crisis or medical content is always held for review first. There are no direct messages here — please keep support in public threads and never share phone numbers or emails.',
                    'আপনার প্রথম পোস্টটি পাবলিক হওয়ার আগে একজন মডারেটর রিভিউ করবেন। সংকট বা চিকিৎসা সংক্রান্ত কনটেন্ট সবসময় আগে রিভিউর জন্য রাখা হয়। এখানে সরাসরি বার্তা (DM) নেই — সহায়তা পাবলিক থ্রেডেই রাখুন এবং ফোন নম্বর বা ইমেইল কখনো শেয়ার করবেন না।',
                  )}
                </p>
                <SafetyPreviewBox check={postSafety} />
                {postError && (
                  <p role="alert" className="text-sm font-medium text-rosesoft-300">
                    {postError}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(false);
                      setPostError('');
                    }}
                    className={`min-h-11 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                  >
                    {tr('Cancel', 'বাতিল')}
                  </button>
                  <button
                    type="submit"
                    className={`min-h-11 rounded-full bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                  >
                    {postSafety.autoHold || willPreModerate
                      ? tr('Submit for review', 'রিভিউর জন্য পাঠান')
                      : firestoreMode
                        ? tr('Publish', 'প্রকাশ করুন')
                        : tr('Publish locally', 'লোকালে পোস্ট করুন')}
                  </button>
                </div>
              </form>
            )}

            {visiblePosts.length === 0 ? (
              <div className="rounded-3xl border border-night-700/70 bg-night-900 p-8 text-center">
                <p className="text-sm text-mist-300">
                  {savedOnly
                    ? tr(
                        'No saved posts yet. Tap Save on any post to keep it here.',
                        'এখনো কোনো সংরক্ষিত পোস্ট নেই। যেকোনো পোস্টে সংরক্ষণ চাপলে এখানে থাকবে।',
                      )
                    : tr('No posts match this filter yet.', 'এই ফিল্টারে এখনো কোনো পোস্ট নেই।')}
                </p>
                {(searchQuery.trim() !== '' || topicFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setTopicFilter('all');
                    }}
                    className={`mt-4 min-h-11 rounded-full border border-night-700/70 px-4 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                  >
                    {tr('Clear search & filters', 'খোঁজা ও ফিল্টার মুছুন')}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {visiblePosts.map((post) => {
                  const badge =
                    post.authorRole === 'verified_doctor'
                      ? state.doctorBadges[post.authorId]
                      : undefined;
                  const visibleComments = post.comments.filter((c) =>
                    isCommentVisibleTo(c, actorId, role),
                  );
                  const visibleIds = new Set(visibleComments.map((c) => c.id));
                  const byParent = new Map<string, CommunityComment[]>();
                  const topLevelComments: CommunityComment[] = [];
                  for (const c of visibleComments) {
                    if (c.parentCommentId && visibleIds.has(c.parentCommentId)) {
                      const list = byParent.get(c.parentCommentId) ?? [];
                      list.push(c);
                      byParent.set(c.parentCommentId, list);
                    } else {
                      topLevelComments.push(c);
                    }
                  }
                  for (const list of byParent.values()) {
                    list.sort((a, b) => a.createdAt - b.createdAt);
                  }
                  const expanded = Boolean(expandedPostIds[post.id]);
                  const canDelete = firestoreMode
                            ? isMod
                            : post.authorId === actorId || isAdmin;
                  const isOwnPost = post.authorId === actorId;
                  const crisisPost = isCrisisContent(post);
                  const isSavedPost = savedPostIds.includes(post.id);
                  const warningRevealed =
                    !post.contentWarning ||
                    isOwnPost ||
                    isMod ||
                    Boolean(revealedWarnings[post.id]);
                  const isEditingThisPost = editingPost?.postId === post.id;
                  const orderedTopLevel = sortCommentsBest(topLevelComments);
                  const topicMeta = TOPICS.find((t) => t.id === post.topic);
                  const commentDraft = commentDrafts[post.id] ?? '';
                  const commentSafety = assessCommunityText(commentDraft);
                  return (
                    <article
                      key={post.id}
                      id={`community-post-${post.id}`}
                      className={`scroll-mt-24 overflow-hidden rounded-3xl border bg-night-900 md:flex md:flex-row ${
                        highlightPostId === post.id
                          ? 'border-glow-400/70 ring-2 ring-glow-400/40'
                          : 'border-night-700/70'
                      }`}
                    >
                      {/* Desktop left vertical vote rail / mobile compact top bar */}
                      <div className="flex items-center justify-between border-b border-night-700/70 bg-night-950/45 px-3 py-2 md:block md:border-b-0 md:bg-transparent md:p-0">
                        {crisisPost ? (
                          <span className="inline-flex min-h-11 items-center rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-3 text-xs font-semibold text-rosesoft-300 md:m-3 md:text-center">
                            {tr('Support, not votes', 'ভোট নয়, সহায়তা')}
                          </span>
                        ) : (
                          <VoteControls
                            layout="rail"
                            votes={post.votes}
                            upvotes={post.upvotes}
                            downvotes={post.downvotes}
                            score={post.score}
                            userId={actorId}
                            isAuthor={isOwnPost}
                            canVote={canVoteOnItem(post.authorId)}
                            subjectLabel={tr('post', 'পোস্ট')}
                            onVote={(val) =>
                              void handleVote('post', post.id, post.id, val, post.votes[actorId])
                            }
                          />
                        )}
                        {topicMeta && (
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold md:hidden ${topicMeta.flairClass}`}
                          >
                            <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${topicMeta.dotClass}`} />
                            {tr(topicMeta.en, topicMeta.bn)}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 p-4 sm:p-5">
                        <div className="flex flex-wrap items-center gap-2">
                          <AuthorAvatar
                            handle={post.authorHandle}
                            isDoctor={post.authorRole === 'verified_doctor'}
                          />
                          <span className="text-sm font-semibold text-mist-50">
                            {post.authorHandle}
                          </span>
                          {badge && (
                            <VerifiedBadgeButton
                              badge={badge}
                              onClick={() => setBadgeDialog(badge)}
                            />
                          )}
                          {topicMeta && (
                            <span
                              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold md:inline-flex ${topicMeta.flairClass}`}
                            >
                              <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${topicMeta.dotClass}`} />
                              {tr(topicMeta.en, topicMeta.bn)}
                            </span>
                          )}
                          {post.status !== 'approved' && (
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusPillClass(post.status)}`}
                            >
                              {post.status === 'pending'
                                ? tr('Pending review', 'রিভিউয়ের অপেক্ষায়')
                                : post.status === 'crisis_hold'
                                  ? tr('Held for safety review', 'নিরাপত্তা রিভিউর জন্য রাখা')
                                  : statusLabel(post.status, tr)}
                            </span>
                          )}
                          {post.pinned && (
                            <span className="rounded-full border border-glow-400/50 bg-glow-500/15 px-2.5 py-0.5 text-xs font-semibold text-glow-300">
                              {tr('Pinned by moderators', 'মডারেটরদের পিন করা')}
                            </span>
                          )}
                          {post.contentWarning && (
                            <span className="rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-2.5 py-0.5 text-xs font-semibold text-rosesoft-300">
                              {tr('Content warning', 'কনটেন্ট সতর্কতা')}: {post.contentWarning}
                            </span>
                          )}
                          {isCommentsLocked(post) && (
                            <span className="rounded-full border border-night-700/70 bg-night-850 px-2.5 py-0.5 text-xs font-semibold text-mist-100">
                              {tr('Comments locked', 'মন্তব্য লক করা')}
                            </span>
                          )}
                          <span className="text-xs tabular-nums text-mist-400">
                            {formatTime(post.createdAt, language)}
                            {post.editedAt ? ` · ${tr('edited', 'সম্পাদিত')}` : ''}
                          </span>
                        </div>

                        {isOwnPost && (
                          <AuthorStateBanner
                            status={post.status}
                            safetyFlags={post.safetyFlags}
                            reportCount={post.reportCount}
                          />
                        )}
                        <h3 className="font-display mt-3 break-words text-lg font-semibold leading-snug text-mist-50 sm:text-xl">
                          {post.title}
                        </h3>
                        {isEditingThisPost ? (
                          <div className="mt-3 space-y-3">
                            <label className="block text-sm">
                              <span className="mb-1 block font-medium text-mist-100">
                                {tr('Title', 'শিরোনাম')}
                              </span>
                              <input
                                type="text"
                                value={editingPost.title}
                                maxLength={POST_TITLE_MAX}
                                onChange={(e) =>
                                  setEditingPost({ ...editingPost, title: e.target.value })
                                }
                                className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                              />
                            </label>
                            <label className="block text-sm">
                              <span className="mb-1 block font-medium text-mist-100">
                                {tr('Post details', 'পোস্টের বিস্তারিত')}
                              </span>
                              <textarea
                                rows={4}
                                value={editingPost.body}
                                maxLength={POST_BODY_MAX}
                                onChange={(e) =>
                                  setEditingPost({ ...editingPost, body: e.target.value })
                                }
                                className={`w-full rounded-xl border border-night-700/70 bg-night-950 px-3 py-2.5 text-sm text-mist-50 ${FOCUS_RING}`}
                              />
                            </label>
                            <label className="block text-sm">
                              <span className="mb-1 block font-medium text-mist-100">
                                {tr('Content warning label (empty = none)', 'কনটেন্ট সতর্কতার লেবেল (খালি = নেই)')}
                              </span>
                              <input
                                type="text"
                                value={editingPost.contentWarning}
                                maxLength={80}
                                onChange={(e) =>
                                  setEditingPost({
                                    ...editingPost,
                                    contentWarning: e.target.value,
                                  })
                                }
                                className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                              />
                            </label>
                            <SafetyPreviewBox
                              check={assessCommunityText(
                                `${editingPost.title}\n${editingPost.body}`,
                              )}
                            />
                            {editError && (
                              <p role="alert" className="text-sm font-medium text-rosesoft-300">
                                {editError}
                              </p>
                            )}
                            <div className="flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingPost(null)}
                                className={`min-h-11 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                              >
                                {tr('Cancel', 'বাতিল')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleEditPostSave()}
                                className={`min-h-11 rounded-full bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                              >
                                {tr('Save edit', 'সম্পাদনা সংরক্ষণ করুন')}
                              </button>
                            </div>
                          </div>
                        ) : warningRevealed ? (
                          <>
                            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-mist-100">
                              {post.body}
                            </p>
                            {post.contentWarning && !isOwnPost && !isMod && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedWarnings((prev) => ({
                                    ...prev,
                                    [post.id]: false,
                                  }))
                                }
                                className={`mt-2 min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                              >
                                {tr('Hide again', 'আবার লুকান')}
                              </button>
                            )}
                          </>
                        ) : (
                          <div className="mt-2 rounded-2xl border border-rosesoft-300/40 bg-night-950/60 p-3.5">
                            <p
                              aria-hidden
                              className="select-none whitespace-pre-wrap break-words text-sm leading-relaxed text-mist-100 blur-sm"
                            >
                              {post.body}
                            </p>
                            <p className="mt-2 text-sm text-mist-100">
                              {tr('Content warning:', 'কনটেন্ট সতর্কতা:')}{' '}
                              {post.contentWarning}.{' '}
                              {tr(
                                'Read it only when you feel ready.',
                                'আপনি প্রস্তুত বোধ করলেই কেবল পড়ুন।',
                              )}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedWarnings((prev) => ({
                                  ...prev,
                                  [post.id]: true,
                                }))
                              }
                              className={`mt-2 min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                            >
                              {tr('Reveal post', 'পোস্টটি দেখুন')}
                            </button>
                          </div>
                        )}

                        {post.safetyFlags.length > 0 && (isMod || post.authorId === actorId) && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {post.safetyFlags.map((flag) => (
                              <span
                                key={flag}
                                className="rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-2.5 py-0.5 text-xs font-medium text-rosesoft-300"
                              >
                                {flagLabel(flag, tr)}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() =>
                              setExpandedPostIds((prev) => ({
                                ...prev,
                                [post.id]: !prev[post.id],
                              }))
                            }
                            className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {tr(
                              `Comments (${visibleComments.length})`,
                              `মন্তব্য (${visibleComments.length})`,
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={!canWrite}
                            onClick={() =>
                              setReportTarget({
                                targetType: 'post',
                                targetId: post.id,
                                postId: post.id,
                                label: post.title,
                              })
                            }
                            className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-100 hover:bg-night-850 disabled:opacity-45 ${FOCUS_RING}`}
                          >
                            {tr('Report', 'রিপোর্ট')}
                          </button>
                          <button
                            type="button"
                            aria-pressed={isSavedPost}
                            onClick={() => void handleSaveToggle(post)}
                            className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold ${FOCUS_RING} ${
                              isSavedPost
                                ? 'border-glow-400 bg-glow-500/15 text-glow-300'
                                : 'border-night-700/70 text-mist-100 hover:bg-night-850'
                            }`}
                          >
                            {isSavedPost ? tr('Saved', 'সংরক্ষিত') : tr('Save', 'সংরক্ষণ')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSharePost(post)}
                            className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {tr('Copy link', 'লিংক কপি করুন')}
                          </button>
                          {isOwnPost && post.status !== 'removed' && (
                            <button
                              type="button"
                              aria-expanded={isEditingThisPost}
                              onClick={() => {
                                setEditError('');
                                setEditingPost(
                                  isEditingThisPost
                                    ? null
                                    : {
                                        postId: post.id,
                                        title: post.title,
                                        body: post.body,
                                        topic: post.topic,
                                        contentWarning: post.contentWarning ?? '',
                                      },
                                );
                              }}
                              className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                            >
                              {tr('Edit', 'সম্পাদনা')}
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: tr('Delete post?', 'পোস্ট মুছে ফেলবেন?'),
                                  body: firestoreMode
                                    ? tr(
                                        'This permanently removes the post for everyone and records the deletion in the moderation log. Existing comments stay in the moderation record.',
                                        'এটি সবার জন্য পোস্টটি স্থায়ীভাবে মুছে ফেলবে এবং মডারেশন লগে রেকর্ড রাখবে। বিদ্যমান মন্তব্য মডারেশন রেকর্ডে থাকবে।',
                                      )
                                    : tr(
                                        'This removes the post and its comments from this device prototype.',
                                        'এটি এই ডিভাইসের প্রোটোটাইপ থেকে পোস্ট ও এর মন্তব্যগুলো মুছে ফেলবে।',
                                      ),
                                  confirmLabel: tr('Delete', 'মুছুন'),
                                  action: () => void handleDeletePost(post),
                                })
                              }
                              className={`min-h-11 rounded-full border border-rosesoft-300/50 px-3.5 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/15 ${FOCUS_RING}`}
                            >
                              {tr('Delete', 'মুছুন')}
                            </button>
                          )}
                        </div>

                        {expanded && (
                          <div className="mt-4 space-y-3 border-t border-night-700/70 pt-4">
                            {topLevelComments.length > 0 ? (
                              <ul className="space-y-3">
                                {orderedTopLevel.map((c) => renderComment(post, c, byParent, 0))}
                              </ul>
                            ) : (
                              <p className="text-sm text-mist-300">
                                {tr('No replies yet.', 'এখনো কোনো মন্তব্য নেই।')}
                              </p>
                            )}

                            {isCommentsLocked(post) || post.status !== 'approved' || !canPostNow ? (
                              <p className="rounded-2xl border border-night-700/70 bg-night-950/60 px-3.5 py-2.5 text-sm text-mist-300">
                                {restriction
                                  ? tr(
                                      'Your account is restricted, so commenting is unavailable.',
                                      'আপনার অ্যাকাউন্টে সীমাবদ্ধতা আছে, তাই মন্তব্য করা যাচ্ছে না।',
                                    )
                                  : postingPaused && !isMod
                                    ? tr(
                                        'Posting is paused by the moderators right now.',
                                        'মডারেটররা এখন পোস্ট করা সাময়িকভাবে বন্ধ রেখেছেন।',
                                      )
                                    : post.status !== 'approved'
                                      ? tr(
                                          'Comments open after this post is approved.',
                                          'পোস্টটি অনুমোদিত হলে মন্তব্য চালু হবে।',
                                        )
                                      : tr(
                                          'Comments are locked for this post.',
                                          'এই পোস্টে মন্তব্য লক করা আছে।',
                                        )}
                              </p>
                            ) : (
                              <div className="space-y-2">
                                <label className="block text-sm">
                                  <span className="sr-only">
                                    {tr('Write a reply', 'একটি মন্তব্য লিখুন')}
                                  </span>
                                  <textarea
                                    rows={2}
                                    value={commentDraft}
                                    maxLength={COMMENT_BODY_MAX}
                                    onChange={(e) =>
                                      setCommentDrafts((prev) => ({
                                        ...prev,
                                        [post.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={tr('Write a calm, supportive reply…', 'একটি শান্ত, সহায়ক মন্তব্য লিখুন…')}
                                    className={`w-full rounded-xl border border-night-700/70 bg-night-950 px-3 py-2 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                                  />
                                  <span className="mt-1 block text-right text-xs tabular-nums text-mist-400">
                                    {commentDraft.length}/{COMMENT_BODY_MAX}
                                  </span>
                                </label>
                                <SafetyPreviewBox check={commentSafety} />
                                {commentErrors[post.id] && (
                                  <p role="alert" className="text-xs font-medium text-rosesoft-300">
                                    {commentErrors[post.id]}
                                  </p>
                                )}
                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    disabled={!canPostNow}
                                    onClick={() => void handleAddComment(post)}
                                    className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 disabled:opacity-45 ${FOCUS_RING}`}
                                  >
                                    {commentSafety.autoHold
                                      ? tr('Send for review', 'রিভিউর জন্য পাঠান')
                                      : tr('Reply', 'মন্তব্য করুন')}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            </div>

            {/* Desktop Reddit-style right sidebar */}
            <aside
              aria-label={tr('Community sidebar', 'কমিউনিটি সাইডবার')}
              className="hidden w-72 shrink-0 space-y-4 lg:block"
            >
              <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4">
                <h2 className="font-display text-base font-semibold text-mist-50">
                  {tr('Community guidelines', 'কমিউনিটির নিয়মাবলি')}
                </h2>
                <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-mist-300">
                  <li>{tr('Use a calm, respectful tone.', 'শান্ত ও সম্মানজনক ভাষা ব্যবহার করুন।')}</li>
                  <li>{tr('No medication doses, prescriptions, or diagnosis.', 'ওষুধের মাত্রা, প্রেসক্রিপশন বা রোগ নির্ণয় দেবেন না।')}</li>
                  <li>{tr('Protect privacy — avoid phone numbers or emails.', 'গোপনীয়তা রক্ষা করুন — ফোন নম্বর বা ইমেইল দেবেন না।')}</li>
                  <li>{tr('If unsafe, use the Call 999 button in the header.', 'অনিরাপদ লাগলে উপরের 999-এ কল বাটন ব্যবহার করুন।')}</li>
                </ul>
              </div>

              <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4">
                <h2 className="font-display text-base font-semibold text-mist-50">
                  {tr('Snapshot', 'সংক্ষিপ্ত চিত্র')}
                </h2>
                <dl className="mt-2.5 space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-mist-300">{tr('Posts', 'পোস্ট')}</dt>
                    <dd className="font-semibold tabular-nums text-mist-50">{allVisiblePosts.length}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-mist-300">{tr('Comments', 'মন্তব্য')}</dt>
                    <dd className="font-semibold tabular-nums text-mist-50">{totalVisibleComments}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-mist-300">{tr('Verified doctors', 'যাচাইকৃত ডাক্তার')}</dt>
                    <dd className="font-semibold tabular-nums text-glow-300">{verifiedDoctorCount}</dd>
                  </div>
                </dl>
              </div>
            </aside>
          </section>
          </>
        )}

        {activeTab === 'moderation' && (
          <section className="space-y-4">
            {!isMod && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-night-700/70 bg-night-900 p-4">
                <p className="text-sm text-mist-100">
                  {tr(
                    'Moderator or Admin role required to approve, hide, remove, or lock items.',
                    'পোস্ট অনুমোদন, লুকানো, সরানো বা লক করতে মডারেটর বা অ্যাডমিন রোল প্রয়োজন।',
                  )}
                </p>
                {!firestoreMode && (
                  <button
                    type="button"
                    onClick={() => handleRoleSwitch('moderator')}
                    className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                  >
                    {tr('Switch to Moderator preview', 'মডারেটর প্রিভিউ চালু করুন')}
                  </button>
                )}
              </div>
            )}

            <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-medium text-mist-50">
                  {tr(
                    `Review queue (${openReports.length} open reports, ${pendingPosts.length} pending posts, ${pendingComments.length} pending comments)`,
                    `রিভিউ কিউ (${openReports.length}টি খোলা রিপোর্ট, ${pendingPosts.length}টি অপেক্ষমাণ পোস্ট, ${pendingComments.length}টি অপেক্ষমাণ মন্তব্য)`,
                  )}
                </h2>
                {!firestoreMode && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: tr('Reset demo data?', 'ডেমো ডেটা রিসেট করবেন?'),
                        body: tr(
                          'Restores the initial fictional sample posts, report, badge, and audit log on this device.',
                          'এই ডিভাইসের কাল্পনিক নমুনা পোস্ট, রিপোর্ট, ব্যাজ ও অডিট লগ প্রাথমিক অবস্থায় ফিরিয়ে আনবে।',
                        ),
                        confirmLabel: tr('Reset', 'রিসেট'),
                        action: () => {
                          updateLocalState(resetCommunityDemo(scope));
                          setFeedback(tr('Demo data reset.', 'ডেমো ডেটা রিসেট হয়েছে।'));
                        },
                      })
                    }
                    className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                  >
                    {tr('Reset demo data', 'ডেমো ডেটা রিসেট')}
                  </button>
                )}
              </div>

              {isMod && (
                <label className="mt-3 block text-sm">
                  <span className="mb-1 block text-xs font-medium text-mist-300">
                    {tr('Action reason note (recorded in audit log)', 'সিদ্ধান্তের কারণ (অডিট লগে সংরক্ষিত হবে)')}
                  </span>
                  <input
                    type="text"
                    value={modReason}
                    onChange={(e) => setModReason(e.target.value)}
                    maxLength={300}
                    placeholder={tr('e.g. Contains medication dosage advice', 'যেমন: ওষুধের মাত্রা সম্পর্কিত পরামর্শ আছে')}
                    className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                  />
                </label>
              )}

              <div className="mt-4 space-y-3">
                {state.posts.map((post) => {
                  const postReports = openReports.filter(
                    (r) => r.targetType === 'post' && r.targetId === post.id,
                  );
                  return (
                    <div
                      key={post.id}
                      className="rounded-2xl border border-night-700/70 bg-night-950/60 p-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusPillClass(post.status)}`}
                        >
                          {statusLabel(post.status, tr)}
                        </span>
                        {isCommentsLocked(post) && (
                          <span className="rounded-full border border-night-700/70 bg-night-850 px-2.5 py-0.5 text-xs font-semibold text-mist-100">
                            {tr('locked', 'লক করা')}
                          </span>
                        )}
                        <span className="text-sm font-semibold text-mist-50">{post.title}</span>
                      </div>
                      <p className="mt-1.5 text-xs text-mist-300">
                        {post.authorHandle} · {formatTime(post.createdAt, language)}
                      </p>
                      {postReports.length > 0 && (
                        <ul className="mt-2 space-y-1 text-xs text-rosesoft-300">
                          {postReports.map((r) => (
                            <li
                              key={r.id}
                              className="flex flex-wrap items-center justify-between gap-2"
                            >
                              <span>
                                {r.reason} — {r.note || tr('No extra note', 'অতিরিক্ত নোট নেই')}
                              </span>
                              {firestoreMode && isMod && (
                                <button
                                  type="button"
                                  onClick={() => void handleResolveReport(r.id)}
                                  className={`min-h-11 rounded-full border border-night-700/70 px-3 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                                >
                                  {tr('Resolve', 'সমাধান')}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {isMod && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleModAction('post', post.id, post.id, 'approve')}
                            className={`min-h-11 rounded-full border border-glow-400/50 bg-glow-500/15 px-3.5 text-xs font-semibold text-glow-300 hover:bg-glow-500/25 ${FOCUS_RING}`}
                          >
                            {tr('Approve', 'অনুমোদন')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleModAction('post', post.id, post.id, 'hide')}
                            className={`min-h-11 rounded-full border border-night-700/70 bg-night-900 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {tr('Hide', 'লুকান')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleModAction('post', post.id, post.id, 'remove')}
                            className={`min-h-11 rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-3.5 text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25 ${FOCUS_RING}`}
                          >
                            {tr('Remove', 'সরান')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleModAction(
                                'post',
                                post.id,
                                post.id,
                                isCommentsLocked(post) ? 'unlock' : 'lock',
                              )
                            }
                            className={`min-h-11 rounded-full border border-night-700/70 bg-night-900 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {isCommentsLocked(post) ? tr('Unlock', 'আনলক') : tr('Lock', 'লক')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleModAction(
                                'post',
                                post.id,
                                post.id,
                                post.pinned ? 'unpin' : 'pin',
                              )
                            }
                            className={`min-h-11 rounded-full border border-night-700/70 bg-night-900 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {post.pinned ? tr('Unpin', 'পিন সরান') : tr('Pin', 'পিন করুন')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {pendingComments.length > 0 && (
                <div className="mt-5 space-y-2">
                  <h3 className="text-sm font-semibold text-mist-50">
                    {tr('Pending comments', 'অপেক্ষমাণ মন্তব্য')} ({pendingComments.length})
                  </h3>
                  {pendingComments.map(({ post, comment }) => (
                    <div
                      key={`${post.id}-${comment.id}`}
                      className="rounded-2xl border border-rosesoft-300/40 bg-night-950/60 p-3.5"
                    >
                      <p className="text-xs text-mist-300">
                        {comment.authorHandle} · {formatTime(comment.createdAt, language)} ·{' '}
                        {tr('on', 'পোস্টে')} “{post.title}”
                      </p>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-mist-100">
                        {comment.body}
                      </p>
                      {isMod && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleModAction(
                                'comment',
                                post.id,
                                comment.id,
                                'approve',
                              )
                            }
                            className={`min-h-11 rounded-full border border-glow-400/50 bg-glow-500/15 px-3.5 text-xs font-semibold text-glow-300 hover:bg-glow-500/25 ${FOCUS_RING}`}
                          >
                            {tr('Approve', 'অনুমোদন')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleModAction('comment', post.id, comment.id, 'hide')
                            }
                            className={`min-h-11 rounded-full border border-night-700/70 bg-night-900 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {tr('Hide', 'লুকান')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleModAction('comment', post.id, comment.id, 'remove')
                            }
                            className={`min-h-11 rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-3.5 text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25 ${FOCUS_RING}`}
                          >
                            {tr('Remove', 'সরান')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5">
              <h2 className="font-display text-lg font-medium text-mist-50">
                {tr('Audit log (append-only)', 'অডিট লগ (অপরিবর্তনীয়)')}
              </h2>
              <ul className="mt-3 space-y-2" role="log" aria-live="polite">
                {state.logs.map((log) => (
                  <li
                    key={log.id}
                    className="rounded-2xl border border-night-700/70 bg-night-950/60 p-3 text-xs leading-relaxed text-mist-100"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-glow-300">
                        {log.actorRole} · {log.action}
                      </span>
                      <span className="tabular-nums text-mist-400">
                        {formatTime(log.createdAt, language)}
                      </span>
                    </div>
                    <p className="mt-1 text-mist-300">
                      {log.targetType} ({log.targetId}): {log.previousStatus} → {log.nextStatus}
                    </p>
                    <p className="mt-0.5 text-mist-100">{log.reason}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {activeTab === 'doctors' && (
          <section className="space-y-4">
            <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5">
              <h2 className="font-display text-lg font-medium text-mist-50">
                {tr('Verified Doctor Badge Policy (BMDC)', 'যাচাইকৃত ডাক্তার ব্যাজ নীতিমালা (BMDC)')}
              </h2>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-mist-100">
                <li>
                  {tr(
                    'Never self-assigned: a member cannot opt into a doctor badge inside the app.',
                    'নিজে নেওয়া যাবে না: কোনো সদস্য অ্যাপের ভেতর থেকে নিজে ডাক্তার ব্যাজ নিতে পারবেন না।',
                  )}
                </li>
                <li>
                  {tr(
                    'Offline admin review: BMDC registration number and photo ID are verified manually before approval.',
                    'অফলাইনে অ্যাডমিন যাচাই: অনুমোদনের আগে BMDC নিবন্ধন নম্বর ও ফটো আইডি ম্যানুয়ালি যাচাই করা হবে।',
                  )}
                </li>
                <li>
                  {tr(
                    'General education only: badge confirms identity, not personal diagnosis, prescriptions, or treatment.',
                    'কেবল সাধারণ শিক্ষা: ব্যাজ শুধু পরিচয় নিশ্চিত করে — ব্যক্তিগত রোগ নির্ণয়, প্রেসক্রিপশন বা চিকিৎসা নয়।',
                  )}
                </li>
                <li>
                  {tr(
                    'Annual expiry and renewal: every badge carries verifiedAt and expiresAt dates.',
                    'বার্ষিক মেয়াদ ও নবায়ন: প্রতিটি ব্যাজে যাচাই ও মেয়াদোত্তীর্ণের তারিখ থাকে।',
                  )}
                </li>
                <li>
                  {tr(
                    'Instant revocation: admins can revoke any badge immediately with an append-only audit log entry.',
                    'তাৎক্ষণিক বাতিল: অ্যাডমিন অডিট লগসহ যেকোনো ব্যাজ সঙ্গে সঙ্গে বাতিল করতে পারবেন।',
                  )}
                </li>
              </ol>
            </div>

            {!firestoreMode && sampleDoctorBadge && (
              <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mist-300">
                      {tr('Sample profile (fictional)', 'নমুনা প্রোফাইল (কাল্পনিক)')}
                    </p>
                    <h3 className="font-display mt-1 text-xl font-medium text-mist-50">
                      {sampleDoctorBadge.displayName}
                    </h3>
                    <p className="mt-1 text-sm text-mist-300">
                      {language === 'bn'
                        ? sampleDoctorBadge.specialty.bn
                        : sampleDoctorBadge.specialty.en}
                    </p>
                    <p className="mt-1 font-mono text-xs text-mist-300">
                      {sampleDoctorBadge.registryLabel} · {sampleDoctorBadge.verifiedAt} →{' '}
                      {sampleDoctorBadge.expiresAt}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusPillClass(sampleDoctorBadge.status)}`}
                  >
                    {sampleDoctorBadge.status}
                  </span>
                </div>

                {!isAdmin && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-night-700/70 bg-night-950/60 p-3">
                    <p className="text-xs text-mist-300">
                      {tr(
                        'Only Admin role can verify or revoke doctor badges.',
                        'শুধু অ্যাডমিন রোল ডাক্তার ব্যাজ যাচাই বা বাতিল করতে পারবে।',
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleRoleSwitch('admin')}
                      className={`min-h-11 rounded-full border border-glow-400/50 bg-glow-500/15 px-3.5 text-xs font-semibold text-glow-300 hover:bg-glow-500/25 ${FOCUS_RING}`}
                    >
                      {tr('Switch to Admin preview', 'অ্যাডমিন প্রিভিউ চালু করুন')}
                    </button>
                  </div>
                )}

                {isAdmin && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={sampleDoctorBadge.status === 'verified'}
                      onClick={() => handleDoctorToggle('verified')}
                      className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      {tr('Verify badge', 'ব্যাজ যাচাই করুন')}
                    </button>
                    <button
                      type="button"
                      disabled={sampleDoctorBadge.status === 'revoked'}
                      onClick={() => handleDoctorToggle('revoked')}
                      className={`min-h-11 rounded-full border border-rosesoft-300/60 bg-rosesoft-300/15 px-4 text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25 disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      {tr('Revoke badge', 'ব্যাজ বাতিল করুন')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {firestoreMode && (
              <>
                <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5">
                  <h2 className="font-display text-lg font-medium text-mist-50">
                    {tr('Doctor badges', 'ডাক্তার ব্যাজ')}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-mist-300">
                    {tr(
                      'Badges are public. The verifiedDoctor custom claim must be granted by a trusted backend before a badge confers posting rights; revoking a badge stops new doctor posts immediately.',
                      'ব্যাজ সবার জন্য দৃশ্যমান। ব্যাজ পোস্ট করার অধিকার দেবে শুধু তখনই, যখন বিশ্বস্ত ব্যাকএন্ড verifiedDoctor কাস্টম ক্লেইম দেবে; ব্যাজ বাতিল করলে নতুন ডাক্তার পোস্ট সঙ্গে সঙ্গে বন্ধ হবে।',
                    )}
                  </p>
                  {doctorBadgeList.length === 0 ? (
                    <p className="mt-3 text-sm text-mist-300">
                      {tr('No doctor badges yet.', 'এখনো কোনো ডাক্তার ব্যাজ নেই।')}
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {doctorBadgeList.map((badge) => (
                        <li
                          key={badge.authorId}
                          className="rounded-2xl border border-night-700/70 bg-night-950/60 p-3.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-mist-50">
                                {badge.displayName}
                              </p>
                              <p className="text-xs text-mist-300">
                                {badge.specialty.en} · {badge.registryLabel}
                              </p>
                              <p className="text-xs tabular-nums text-mist-400">
                                {badge.verifiedAt} → {badge.expiresAt}
                              </p>
                              <p className="mt-1 break-all font-mono text-xs text-mist-500">
                                {badge.authorId}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusPillClass(badge.status)}`}
                            >
                              {badge.status}
                            </span>
                          </div>
                          {isAdmin && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={badge.status === 'verified'}
                                onClick={() =>
                                  void handleFirestoreDoctorBadge(
                                    badge.authorId,
                                    'verified',
                                    badge,
                                  )
                                }
                                className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 disabled:opacity-45 ${FOCUS_RING}`}
                              >
                                {tr('Verify badge', 'ব্যাজ যাচাই করুন')}
                              </button>
                              <button
                                type="button"
                                disabled={badge.status === 'revoked'}
                                onClick={() =>
                                  void handleFirestoreDoctorBadge(
                                    badge.authorId,
                                    'revoked',
                                    badge,
                                  )
                                }
                                className={`min-h-11 rounded-full border border-rosesoft-300/60 bg-rosesoft-300/15 px-4 text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25 disabled:opacity-45 ${FOCUS_RING}`}
                              >
                                {tr('Revoke badge', 'ব্যাজ বাতিল করুন')}
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {isAdmin && (
                  <form
                    onSubmit={(e) => void handleDoctorForm(e)}
                    className="space-y-3 rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5"
                  >
                    <h2 className="font-display text-lg font-medium text-mist-50">
                      {tr('Verify a doctor', 'ডাক্তার যাচাই করুন')}
                    </h2>
                    <p className="text-xs leading-relaxed text-mist-300">
                      {tr(
                        'Offline checks first: confirm the BMDC registration and photo ID. Enter the member UID from their account.',
                        'আগে অফলাইনে যাচাই করুন: BMDC নিবন্ধন ও ফটো আইডি নিশ্চিত করুন। সদস্যের অ্যাকাউন্টের UID লিখুন।',
                      )}
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium text-mist-100">
                          {tr('Member UID', 'সদস্য UID')}
                        </span>
                        <input
                          type="text"
                          value={doctorUid}
                          onChange={(e) => setDoctorUid(e.target.value)}
                          maxLength={128}
                          placeholder={tr('Firebase UID', 'Firebase UID')}
                          className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                        />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium text-mist-100">
                          {tr('Display name', 'প্রদর্শিত নাম')}
                        </span>
                        <input
                          type="text"
                          value={doctorName}
                          onChange={(e) => setDoctorName(e.target.value)}
                          maxLength={120}
                          className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                        />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium text-mist-100">
                          {tr('Specialty', 'বিশেষজ্ঞতা')}
                        </span>
                        <input
                          type="text"
                          value={doctorSpecialty}
                          onChange={(e) => setDoctorSpecialty(e.target.value)}
                          maxLength={120}
                          className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                        />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium text-mist-100">
                          {tr('Registry label', 'নিবন্ধন লেবেল')}
                        </span>
                        <input
                          type="text"
                          value={doctorRegistry}
                          onChange={(e) => setDoctorRegistry(e.target.value)}
                          maxLength={40}
                          placeholder="BMDC-..."
                          className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 placeholder:text-mist-500 ${FOCUS_RING}`}
                        />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium text-mist-100">
                          {tr('Expires', 'মেয়াদ শেষ')}
                        </span>
                        <input
                          type="date"
                          value={doctorExpiry}
                          onChange={(e) => setDoctorExpiry(e.target.value)}
                          className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                        />
                      </label>
                    </div>
                    <label className="block text-sm">
                      <span className="mb-1 block font-medium text-mist-100">
                        {tr('Audit note (optional)', 'অডিট নোট (ঐচ্ছিক)')}
                      </span>
                      <input
                        type="text"
                        value={doctorNote}
                        onChange={(e) => setDoctorNote(e.target.value)}
                        maxLength={300}
                        className={`min-h-11 w-full rounded-xl border border-night-700/70 bg-night-950 px-3 text-sm text-mist-50 ${FOCUS_RING}`}
                      />
                    </label>
                    {doctorError && (
                      <p role="alert" className="text-sm font-medium text-rosesoft-300">
                        {doctorError}
                      </p>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className={`min-h-11 rounded-full bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                      >
                        {tr('Verify badge', 'ব্যাজ যাচাই করুন')}
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {badgeDialog && (
        <DoctorBadgeDialog badge={badgeDialog} onClose={() => setBadgeDialog(null)} />
      )}
      {reportTarget && (
        <ReportDialog
          targetLabel={reportTarget.label}
          onClose={() => setReportTarget(null)}
          onSubmit={(reason, note) => {
            void (async () => {
              const reportCooldown = localCooldownLeft('report');
              if (reportCooldown > 0) {
                setReportTarget(null);
                setFeedback(cooldownMessage(reportCooldown));
                return;
              }
              try {
                if (firestoreMode) {
                  const res = await remote.actions.report(
                    reportTarget.targetType,
                    reportTarget.targetId,
                    reportTarget.postId,
                    reason,
                    note,
                  );
                  if (!res.duplicate) {
                    setReportReceipt({
                      targetType: reportTarget.targetType,
                      targetId: reportTarget.targetId,
                      label: reportTarget.label,
                      reason,
                      createdAt: Date.now(),
                      status: 'received',
                    });
                  }
                  setReportTarget(null);
                  setFeedback(
                    res.duplicate
                      ? tr(
                          'You already have an open report for this item.',
                          'এই আইটেমটির জন্য আপনার একটি খোলা রিপোর্ট আগে থেকেই আছে।',
                        )
                      : tr(
                          'Report submitted to the Moderation queue.',
                          'রিপোর্টটি মডারেশন কিউতে পাঠানো হয়েছে।',
                        ),
                  );
                  return;
                }
                const res = reportContent(state, {
                  targetType: reportTarget.targetType,
                  targetId: reportTarget.targetId,
                  postId: reportTarget.postId,
                  reporterId: actorId,
                  reason,
                  note,
                });
                if (!res.duplicate) {
                  setReportReceipt({
                    targetType: reportTarget.targetType,
                    targetId: reportTarget.targetId,
                    label: reportTarget.label,
                    reason,
                    createdAt: Date.now(),
                    status: 'received',
                  });
                }
                lastWriteRef.current.report = Date.now();
                updateLocalState(res.state);
                setReportTarget(null);
                setFeedback(
                  res.duplicate
                    ? tr(
                        'You already have an open report for this item.',
                        'এই আইটেমটির জন্য আপনার একটি খোলা রিপোর্ট আগে থেকেই আছে।',
                      )
                    : res.autoHidden
                      ? tr(
                          'Report submitted. Enough members reported this, so it is now hidden pending moderator review.',
                          'রিপোর্ট পাঠানো হয়েছে। যথেষ্ট সদস্য রিপোর্ট করায় মডারেটর রিভিউ পর্যন্ত এটি এখন লুকানো আছে।',
                        )
                      : tr(
                          'Report submitted to the local Moderation queue.',
                          'রিপোর্টটি লোকাল মডারেশন কিউতে পাঠানো হয়েছে।',
                        ),
                );
              } catch (err) {
                setReportTarget(null);
                setFeedback(actionErrorMessage(err, tr));
              }
            })();
          }}
        />
      )}
      {confirmState && (
        <ConfirmActionDialog
          title={confirmState.title}
          body={confirmState.body}
          confirmLabel={confirmState.confirmLabel}
          onConfirm={confirmState.action}
          onClose={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
