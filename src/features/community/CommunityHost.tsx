/**
 * Local-only Community prototype screen (post, comment, upvote/downvote,
 * verified doctor badge, moderation queue + audit log).
 *
 * Strictly device-local: reads/writes scoped localStorage via `communityStore`
 * and never touches Firestore, auth, private journals, or crisis rules.
 * Loaded lazily via `/?community=1` and excluded from the SW precache.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Call999Pill, KaanPeteRoiPill } from '../../components/CrisisPills';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useLanguage } from '../../i18n/LanguageContext';
import { DATA_SCOPE_CHANGED_EVENT, getActiveDataScope } from '../../lib/dataStores';
import { assessCommunityText, voteTotals } from './communitySafety';
import { DEMO_DOCTOR_ID, DEMO_MEMBER_ID } from './communitySeed';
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
  filterAndSortPosts,
  isCommentVisibleTo,
  loadCommunityState,
  moderateItem,
  openModerationCount,
  reportContent,
  resetCommunityDemo,
  saveCommunityState,
  setDoctorVerification,
  toggleVote,
} from './communityStore';
import type {
  CommunityComment,
  CommunityPost,
  CommunityRole,
  CommunitySort,
  CommunityState,
  CommunityTab,
  CommunityTopic,
  DoctorVerification,
  ModerationReason,
  SafetyFlag,
} from './communityTypes';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-glow-300 focus-visible:ring-offset-2 focus-visible:ring-offset-night-950';

const TOPICS: { id: CommunityTopic | 'all'; en: string; bn: string }[] = [
  { id: 'all', en: 'All', bn: 'সব' },
  { id: 'coping', en: 'Coping', bn: 'মোকাবিলা' },
  { id: 'panic-story', en: 'Panic story', bn: 'প্যানিকের অভিজ্ঞতা' },
  { id: 'question', en: 'Question', bn: 'প্রশ্ন' },
  { id: 'sleep-routine', en: 'Sleep & routine', bn: 'ঘুম ও রুটিন' },
  { id: 'support', en: 'Support', bn: 'সহায়তা' },
];

const REPORT_REASONS: { id: ModerationReason; en: string; bn: string }[] = [
  { id: 'crisis-risk', en: 'Safety / crisis risk', bn: 'নিরাপত্তা / সংকটের ঝুঁকি' },
  { id: 'medical-advice', en: 'Medical / dosage advice', bn: 'চিকিৎসা / ওষুধের মাত্রা' },
  { id: 'privacy-leak', en: 'Phone / email / private info', bn: 'ফোন / ইমেইল / ব্যক্তিগত তথ্য' },
  { id: 'harassment', en: 'Harassment or disrespect', bn: 'হয়রানি বা অসম্মান' },
  { id: 'misinfo', en: 'Harmful misinformation', bn: 'ক্ষতিকর ভুল তথ্য' },
  { id: 'spam', en: 'Spam or promotion', bn: 'স্প্যাম বা প্রচারণা' },
  { id: 'other', en: 'Other concern', bn: 'অন্য কোনো উদ্বেগ' },
];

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
  if (status === 'pending' || status === 'hidden' || status === 'revoked' || status === 'expired') {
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
      <span>{isVerified ? tr('Verified Dr · Demo', 'যাচাইকৃত ডাক্তার · ডেমো') : tr('Badge revoked', 'ব্যাজ বাতিল')}</span>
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

function VoteControls({
  votes,
  userId,
  onVote,
  subjectLabel,
}: {
  votes: Record<string, 1 | -1>;
  userId: string;
  onVote: (value: 1 | -1) => void;
  subjectLabel: string;
}) {
  const { tr } = useLanguage();
  const { upvotes, downvotes, score } = voteTotals(votes);
  const mine = votes[userId];
  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-night-700/70 bg-night-900 p-0.5">
      <button
        type="button"
        onClick={() => onVote(1)}
        aria-pressed={mine === 1}
        aria-label={tr(`Upvote ${subjectLabel} (${upvotes})`, `আপভোট ${subjectLabel} (${upvotes})`)}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-semibold transition ${FOCUS_RING} ${
          mine === 1
            ? 'bg-glow-400 text-on-accent'
            : 'text-mist-100 hover:bg-night-850'
        }`}
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden>
          <path d="M10 4 4.5 11h11L10 4z" strokeLinejoin="round" />
        </svg>
        <span className="tabular-nums">{upvotes}</span>
      </button>
      <span
        className="min-w-7 text-center text-xs font-semibold tabular-nums text-mist-300"
        title={tr(`Score: ${score}`, `স্কোর: ${score}`)}
      >
        {score}
      </span>
      <button
        type="button"
        onClick={() => onVote(-1)}
        aria-pressed={mine === -1}
        aria-label={tr(`Downvote ${subjectLabel} (${downvotes})`, `ডাউনভোট ${subjectLabel} (${downvotes})`)}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-semibold transition ${FOCUS_RING} ${
          mine === -1
            ? 'bg-rosesoft-300 text-night-950'
            : 'text-mist-100 hover:bg-night-850'
        }`}
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden>
          <path d="M10 16 4.5 9h11L10 16z" strokeLinejoin="round" />
        </svg>
        <span className="tabular-nums">{downvotes}</span>
      </button>
    </div>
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
              {tr('Doctor badge · Demo sample', 'ডাক্তার ব্যাজ · ডেমো নমুনা')}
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
          {tr(
            'Identity verified — general education only, not personal diagnosis, prescription, or treatment. This profile is a fictional demo placeholder.',
            'পরিচয় যাচাইকৃত — কেবল সাধারণ শিক্ষামূলক তথ্যের জন্য; ব্যক্তিগত রোগ নির্ণয়, প্রেসক্রিপশন বা চিকিৎসা নয়। এটি একটি কাল্পনিক ডেমো প্রোফাইল।',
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

export default function CommunityHost({ onClose }: { onClose: () => void }) {
  const { tr, language, setLanguage } = useLanguage();
  const [scope, setScope] = useState(getActiveDataScope);
  const [state, setState] = useState<CommunityState>(() => loadCommunityState(scope));
  const [role, setRole] = useState<CommunityRole>('member');
  const [activeTab, setActiveTab] = useState<CommunityTab>('feed');
  const [topicFilter, setTopicFilter] = useState<CommunityTopic | 'all'>('all');
  const [sort, setSort] = useState<CommunitySort>('recent');
  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({
    'post-seed-1': true,
  });

  // New post form state
  const [composerOpen, setComposerOpen] = useState(false);
  const [postHandle, setPostHandle] = useState(defaultHandleForRole('member'));
  const [postTopic, setPostTopic] = useState<CommunityTopic>('coping');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postError, setPostError] = useState('');

  // Per-post comment draft & errors
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentErrors, setCommentErrors] = useState<Record<string, string>>({});

  // Moderation reason note
  const [modReason, setModReason] = useState('');
  const [feedback, setFeedback] = useState('');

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

  useEffect(() => {
    const syncScope = () => {
      const nextScope = getActiveDataScope();
      setScope(nextScope);
      setState(loadCommunityState(nextScope));
    };
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, syncScope);
    return () => window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, syncScope);
  }, []);

  const updateState = (next: CommunityState) => {
    setState(next);
    saveCommunityState(next, scope);
  };

  const actorId = roleActorId(role);
  const isMod = canModerate(role);
  const isAdmin = role === 'admin';
  const modCount = useMemo(() => openModerationCount(state), [state]);
  const visiblePosts = useMemo(
    () =>
      filterAndSortPosts(state, {
        topic: topicFilter,
        sort,
        viewerId: actorId,
        viewerRole: role,
      }),
    [state, topicFilter, sort, actorId, role],
  );
  const postSafety = useMemo(
    () => assessCommunityText(`${postTitle}\n${postBody}`),
    [postTitle, postBody],
  );
  const sampleDoctorBadge = state.doctorBadges[DEMO_DOCTOR_ID];

  const handleRoleSwitch = (nextRole: CommunityRole) => {
    setRole(nextRole);
    setPostHandle(defaultHandleForRole(nextRole));
    setFeedback(
      tr(
        `Preview role switched to ${ROLE_OPTIONS.find((r) => r.id === nextRole)?.en ?? nextRole} (demo only).`,
        `প্রিভিউ রোল পরিবর্তিত হয়েছে: ${ROLE_OPTIONS.find((r) => r.id === nextRole)?.bn ?? nextRole} (শুধু ডেমো)।`,
      ),
    );
  };

  const handleCreatePost = (e: React.FormEvent) => {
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
    setPostError('');
    const result = createPost(state, {
      authorId: actorId,
      authorHandle: postHandle,
      authorRole: role,
      topic: postTopic,
      title: postTitle,
      body: postBody,
    });
    updateState(result.state);
    setPostTitle('');
    setPostBody('');
    setComposerOpen(false);
    setExpandedPostIds((prev) => ({ ...prev, [result.post.id]: true }));
    setFeedback(
      result.held
        ? tr(
            'Post saved locally and held in the Moderation queue for safety review.',
            'পোস্টটি এই ডিভাইসে সংরক্ষিত হয়েছে এবং নিরাপত্তা রিভিউর জন্য মডারেশন কিউতে রাখা হয়েছে।',
          )
        : tr('Post added to the local prototype feed.', 'পোস্টটি লোকাল প্রোটোটাইপ ফিডে যোগ হয়েছে।'),
    );
  };

  const handleAddComment = (post: CommunityPost) => {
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
    setCommentErrors((prev) => ({ ...prev, [post.id]: '' }));
    const result = addComment(state, {
      postId: post.id,
      authorId: actorId,
      authorHandle: defaultHandleForRole(role),
      authorRole: role,
      body: draft,
    });
    if (!result.comment) return;
    updateState(result.state);
    setCommentDrafts((prev) => ({ ...prev, [post.id]: '' }));
    setFeedback(
      result.held
        ? tr(
            'Comment saved locally and held for safety review in Moderation.',
            'মন্তব্যটি নিরাপত্তা রিভিউর জন্য মডারেশন কিউতে রাখা হয়েছে।',
          )
        : tr('Comment added locally.', 'মন্তব্য যোগ হয়েছে।'),
    );
  };

  const handleModAction = (
    targetType: 'post' | 'comment',
    postId: string,
    targetId: string,
    action: 'approve' | 'hide' | 'remove' | 'lock' | 'unlock',
  ) => {
    const next = moderateItem(state, {
      actorId,
      actorRole: role,
      targetType,
      postId,
      targetId,
      action,
      reason: modReason || `${action} via moderation queue`,
    });
    updateState(next);
    setModReason('');
    setFeedback(
      tr(
        `Moderation action "${action}" applied and logged.`,
        `মডারেশন কাজ "${action}" সম্পন্ন ও লগ করা হয়েছে।`,
      ),
    );
  };

  const handleDoctorToggle = (nextStatus: 'verified' | 'revoked') => {
    const next = setDoctorVerification(state, {
      actorId,
      actorRole: role,
      doctorAuthorId: DEMO_DOCTOR_ID,
      status: nextStatus,
      reason:
        modReason ||
        (nextStatus === 'revoked'
          ? 'Demo revoke by admin preview'
          : 'Demo re-verify by admin preview'),
    });
    updateState(next);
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

  const renderComment = (post: CommunityPost, comment: CommunityComment) => {
    const badge =
      comment.authorRole === 'verified_doctor'
        ? state.doctorBadges[comment.authorId]
        : undefined;
    const canDelete = comment.authorId === actorId || isAdmin;
    return (
      <li
        key={comment.id}
        className="rounded-2xl border border-night-700/70 bg-night-950/60 p-3.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-mist-50">{comment.authorHandle}</span>
          {badge && (
            <VerifiedBadgeButton badge={badge} onClick={() => setBadgeDialog(badge)} />
          )}
          {comment.status !== 'approved' && (
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${statusPillClass(comment.status)}`}
            >
              {comment.status}
            </span>
          )}
          <span className="text-xs tabular-nums text-mist-400">
            {formatTime(comment.createdAt, language)}
          </span>
        </div>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-mist-100">
          {comment.body}
        </p>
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
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <VoteControls
            votes={comment.votes}
            userId={actorId}
            subjectLabel={tr('comment', 'মন্তব্য')}
            onVote={(val) =>
              updateState(toggleVote(state, 'comment', post.id, comment.id, actorId, val))
            }
          />
          <button
            type="button"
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
            className={`min-h-11 rounded-full border border-night-700/70 px-3 text-xs font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
          >
            {tr('Report', 'রিপোর্ট')}
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={() =>
                setConfirmState({
                  title: tr('Delete comment?', 'মন্তব্য মুছে ফেলবেন?'),
                  body: tr(
                    'This removes the comment from this device prototype.',
                    'এটি এই ডিভাইসের প্রোটোটাইপ থেকে মন্তব্যটি মুছে ফেলবে।',
                  ),
                  confirmLabel: tr('Delete', 'মুছুন'),
                  action: () => {
                    updateState(deleteComment(state, post.id, comment.id, actorId, role));
                    setFeedback(tr('Comment deleted locally.', 'মন্তব্য মুছে ফেলা হয়েছে।'));
                  },
                })
              }
              className={`min-h-11 rounded-full border border-rosesoft-300/50 px-3 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/15 ${FOCUS_RING}`}
            >
              {tr('Delete', 'মুছুন')}
            </button>
          )}
        </div>
      </li>
    );
  };

  const openReports = state.reports.filter((r) => r.status === 'open');
  const pendingPosts = state.posts.filter((p) => p.status === 'pending');

  return (
    <div className="min-h-screen bg-night-950 text-mist-50">
      <header className="sticky top-0 z-30 border-b border-night-700/70 bg-night-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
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
                {tr('Local prototype', 'লোকাল প্রোটোটাইপ')}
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

      <main className="mx-auto max-w-4xl space-y-4 px-3 py-4 pb-16 sm:px-6">
        <section
          aria-label={tr('Prototype notice and role preview', 'প্রোটোটাইপ তথ্য ও রোল প্রিভিউ')}
          className="rounded-3xl border border-night-700/70 bg-night-900/90 p-4"
        >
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
        </section>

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
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Filter by topic', 'বিষয় অনুযায়ী দেখুন')}>
                {TOPICS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTopicFilter(t.id)}
                    aria-pressed={topicFilter === t.id}
                    className={`min-h-11 rounded-full border px-3 text-xs font-semibold transition ${FOCUS_RING} ${
                      topicFilter === t.id
                        ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                        : 'border-night-700/70 bg-night-900 text-mist-300 hover:bg-night-850 hover:text-mist-50'
                    }`}
                  >
                    {tr(t.en, t.bn)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-full border border-night-700/70 bg-night-900 p-0.5">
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
                    onClick={() => setSort('top')}
                    aria-pressed={sort === 'top'}
                    className={`min-h-11 rounded-full px-3 text-xs font-semibold ${FOCUS_RING} ${
                      sort === 'top'
                        ? 'bg-night-850 text-mist-50'
                        : 'text-mist-300 hover:text-mist-50'
                    }`}
                  >
                    {tr('Top', 'সেরা')}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setComposerOpen((v) => !v)}
                  aria-expanded={composerOpen}
                  className={`min-h-11 rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                >
                  {composerOpen ? tr('Close composer', 'লেখা বন্ধ করুন') : tr('New post', 'নতুন পোস্ট')}
                </button>
              </div>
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
                    {postSafety.autoHold
                      ? tr('Submit for review', 'রিভিউর জন্য পাঠান')
                      : tr('Publish locally', 'লোকালে পোস্ট করুন')}
                  </button>
                </div>
              </form>
            )}

            {visiblePosts.length === 0 ? (
              <div className="rounded-3xl border border-night-700/70 bg-night-900 p-8 text-center">
                <p className="text-sm text-mist-300">
                  {tr('No posts match this filter yet.', 'এই ফিল্টারে এখনো কোনো পোস্ট নেই।')}
                </p>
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
                  const expanded = Boolean(expandedPostIds[post.id]);
                  const canDelete = post.authorId === actorId || isAdmin;
                  const topicMeta = TOPICS.find((t) => t.id === post.topic);
                  const commentDraft = commentDrafts[post.id] ?? '';
                  const commentSafety = assessCommunityText(commentDraft);
                  return (
                    <article
                      key={post.id}
                      className="rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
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
                          <span className="rounded-full border border-night-700/70 bg-night-950 px-2.5 py-0.5 text-xs font-medium text-mist-300">
                            {tr(topicMeta.en, topicMeta.bn)}
                          </span>
                        )}
                        {post.status !== 'approved' && (
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusPillClass(post.status)}`}
                          >
                            {post.status === 'pending'
                              ? tr('Pending review', 'রিভিউয়ের অপেক্ষায়')
                              : post.status}
                          </span>
                        )}
                        {post.locked && (
                          <span className="rounded-full border border-night-700/70 bg-night-850 px-2.5 py-0.5 text-xs font-semibold text-mist-100">
                            {tr('Locked', 'লক করা')}
                          </span>
                        )}
                        <span className="text-xs tabular-nums text-mist-400">
                          {formatTime(post.createdAt, language)}
                        </span>
                      </div>

                      <h3 className="font-display mt-3 break-words text-lg font-medium leading-snug text-mist-50">
                        {post.title}
                      </h3>
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-mist-100">
                        {post.body}
                      </p>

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
                        <VoteControls
                          votes={post.votes}
                          userId={actorId}
                          subjectLabel={tr('post', 'পোস্ট')}
                          onVote={(val) =>
                            updateState(toggleVote(state, 'post', post.id, post.id, actorId, val))
                          }
                        />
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
                          onClick={() =>
                            setReportTarget({
                              targetType: 'post',
                              targetId: post.id,
                              postId: post.id,
                              label: post.title,
                            })
                          }
                          className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                        >
                          {tr('Report', 'রিপোর্ট')}
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: tr('Delete post?', 'পোস্ট মুছে ফেলবেন?'),
                                body: tr(
                                  'This removes the post and its comments from this device prototype.',
                                  'এটি এই ডিভাইসের প্রোটোটাইপ থেকে পোস্ট ও এর মন্তব্যগুলো মুছে ফেলবে।',
                                ),
                                confirmLabel: tr('Delete', 'মুছুন'),
                                action: () => {
                                  updateState(deletePost(state, post.id, actorId, role));
                                  setFeedback(tr('Post deleted locally.', 'পোস্ট মুছে ফেলা হয়েছে।'));
                                },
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
                          {visibleComments.length > 0 ? (
                            <ul className="space-y-2.5">
                              {visibleComments.map((c) => renderComment(post, c))}
                            </ul>
                          ) : (
                            <p className="text-sm text-mist-300">
                              {tr('No replies yet.', 'এখনো কোনো মন্তব্য নেই।')}
                            </p>
                          )}

                          {post.locked || post.status === 'removed' ? (
                            <p className="rounded-2xl border border-night-700/70 bg-night-950/60 px-3.5 py-2.5 text-sm text-mist-300">
                              {tr(
                                'Comments are closed for this post.',
                                'এই পোস্টে মন্তব্য বন্ধ রাখা হয়েছে।',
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
                                  onClick={() => handleAddComment(post)}
                                  className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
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
                    </article>
                  );
                })}
              </div>
            )}
          </section>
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
                <button
                  type="button"
                  onClick={() => handleRoleSwitch('moderator')}
                  className={`min-h-11 rounded-full bg-glow-400 px-4 text-xs font-semibold text-on-accent hover:bg-glow-300 ${FOCUS_RING}`}
                >
                  {tr('Switch to Moderator preview', 'মডারেটর প্রিভিউ চালু করুন')}
                </button>
              </div>
            )}

            <div className="rounded-3xl border border-night-700/70 bg-night-900 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-medium text-mist-50">
                  {tr(
                    `Review queue (${openReports.length} open reports, ${pendingPosts.length} pending posts)`,
                    `রিভিউ কিউ (${openReports.length}টি খোলা রিপোর্ট, ${pendingPosts.length}টি অপেক্ষমাণ পোস্ট)`,
                  )}
                </h2>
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
                        updateState(resetCommunityDemo(scope));
                        setFeedback(tr('Demo data reset.', 'ডেমো ডেটা রিসেট হয়েছে।'));
                      },
                    })
                  }
                  className={`min-h-11 rounded-full border border-night-700/70 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                >
                  {tr('Reset demo data', 'ডেমো ডেটা রিসেট')}
                </button>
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
                          {post.status}
                        </span>
                        {post.locked && (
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
                            <li key={r.id}>
                              {r.reason} — {r.note || tr('No extra note', 'অতিরিক্ত নোট নেই')}
                            </li>
                          ))}
                        </ul>
                      )}
                      {isMod && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleModAction('post', post.id, post.id, 'approve')}
                            className={`min-h-11 rounded-full border border-glow-400/50 bg-glow-500/15 px-3.5 text-xs font-semibold text-glow-300 hover:bg-glow-500/25 ${FOCUS_RING}`}
                          >
                            {tr('Approve', 'অনুমোদন')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleModAction('post', post.id, post.id, 'hide')}
                            className={`min-h-11 rounded-full border border-night-700/70 bg-night-900 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {tr('Hide', 'লুকান')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleModAction('post', post.id, post.id, 'remove')}
                            className={`min-h-11 rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-3.5 text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25 ${FOCUS_RING}`}
                          >
                            {tr('Remove', 'সরান')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleModAction(
                                'post',
                                post.id,
                                post.id,
                                post.locked ? 'unlock' : 'lock',
                              )
                            }
                            className={`min-h-11 rounded-full border border-night-700/70 bg-night-900 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850 ${FOCUS_RING}`}
                          >
                            {post.locked ? tr('Unlock', 'আনলক') : tr('Lock', 'লক')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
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

            {sampleDoctorBadge && (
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
            const res = reportContent(state, {
              targetType: reportTarget.targetType,
              targetId: reportTarget.targetId,
              postId: reportTarget.postId,
              reporterId: actorId,
              reason,
              note,
            });
            updateState(res.state);
            setReportTarget(null);
            setFeedback(
              res.duplicate
                ? tr(
                    'You already have an open report for this item.',
                    'এই আইটেমটির জন্য আপনার একটি খোলা রিপোর্ট আগে থেকেই আছে।',
                  )
                : tr(
                    'Report submitted to the local Moderation queue.',
                    'রিপোর্টটি লোকাল মডারেশন কিউতে পাঠানো হয়েছে।',
                  ),
            );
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
