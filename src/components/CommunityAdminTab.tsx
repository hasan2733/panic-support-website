/**
 * Owner-admin-only community controls: settings (posting pause /
 * coverage, pre-moderation, auto-hide threshold), role sign-in
 * verification queue (roleProfiles: doctor/psychologist), doctor
 * badge grant/revoke + verification request queue, mute/timeout/ban, and
 * appeal review. Rendered only for the owner admin; moderators never
 * see these controls (also guarded here and in the adapter).
 *
 * Settings, badge requests, sanctions and appeals are wired to live
 * Firestore APIs through the adapter (demoOnly is empty live). Two
 * honest limits are labelled in the UI: live pre-moderation holds
 * all member posts until first-post tracking exists, and the
 * coverage pause is an admin reminder, not server-enforced.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  canGrantDoctorBadge,
  canManageCommunitySettings,
  canReviewAppeals,
  canSanctionCommunityUser,
  type AdminRole,
} from '../lib/admin';
import {
  DEFAULT_COMMUNITY_SETTINGS,
  isSanctionActive,
  normalizeCommunitySettings,
  type Actor,
  type Appeal,
  type BadgeRequest,
  type CommunitySettings,
  type ModerationAdapter,
  type QueueSnapshot,
  type SanctionKind,
  type UserSanction,
} from '../lib/moderation';
import {
  buildApproveRoleVerificationPayload,
  buildRejectRoleVerificationPayload,
  decidedRoleProfiles,
  decideRoleVerification,
  doctorBadgePrefillFor,
  listRoleProfilesForAdmin,
  pendingVerificationQueue,
  type RoleProfile,
} from '../lib/roleVerification';
import { Card, fmtDate } from './ui';

const btn =
  'min-h-11 rounded-full border px-3.5 text-xs font-semibold disabled:opacity-50';
const btnNeutral = `${btn} border-night-700 text-mist-100 hover:bg-night-850`;
const btnGlow = `${btn} border-glow-400/40 bg-glow-500/15 text-glow-300`;
const btnDanger = `${btn} border-rosesoft-300/40 bg-rosesoft-300/10 text-rosesoft-300`;

function DemoTag({ show }: { show: boolean }) {
  const { tr } = useLanguage();
  if (!show) return null;
  return (
    <span className="ml-2 rounded-full border border-night-700 px-2 py-0.5 text-xs font-normal text-mist-400">
      {tr(
        'local demo — not live for members yet',
        'লোকাল ডেমো — সদস্যদের জন্য এখনো লাইভ নয়',
      )}
    </span>
  );
}

export function CommunityAdminTab({
  adapter,
  actor,
  role,
  snapshot,
  settings,
  onSettingsSaved,
}: {
  adapter: ModerationAdapter;
  actor: Actor;
  role: AdminRole;
  snapshot: QueueSnapshot | null;
  settings: CommunitySettings | null;
  onSettingsSaved: (s: CommunitySettings) => void;
}) {
  const { tr } = useLanguage();
  const [draft, setDraft] = useState<CommunitySettings>(
    settings ?? DEFAULT_COMMUNITY_SETTINGS,
  );
  const [badgeRequests, setBadgeRequests] = useState<BadgeRequest[]>([]);
  const [sanctions, setSanctions] = useState<UserSanction[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [decisionReasons, setDecisionReasons] = useState<
    Record<string, string>
  >({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Role sign-in verification queue (roleProfiles). The demo adapter
  // has no roleProfiles store, so demo shows an honest empty state
  // instead of querying live Firestore or inventing rows.
  const roleQueueDemo = adapter.demoOnly.includes('badge-requests');
  const [roleProfiles, setRoleProfiles] = useState<RoleProfile[]>([]);
  const [roleLoading, setRoleLoading] = useState(!roleQueueDemo);
  const [roleError, setRoleError] = useState('');
  const [rejectionNotes, setRejectionNotes] = useState<Record<string, string>>(
    {},
  );

  // Badge grant form
  const [badgeUid, setBadgeUid] = useState('');
  const [badgeName, setBadgeName] = useState('');
  const [badgeSpecialty, setBadgeSpecialty] = useState('');
  const [badgeRegistry, setBadgeRegistry] = useState('');
  const [badgeDays, setBadgeDays] = useState(365);
  const [badgeNote, setBadgeNote] = useState('');

  // Sanction form
  const [sanctionUid, setSanctionUid] = useState('');
  const [sanctionHandle, setSanctionHandle] = useState('');
  const [sanctionKind, setSanctionKind] = useState<SanctionKind>('timeout');
  const [sanctionDays, setSanctionDays] = useState(7);
  const [sanctionReason, setSanctionReason] = useState('');

  const draftInit = useRef(false);
  const draftDirty = useRef(false);
  const editDraft = (next: CommunitySettings) => {
    draftDirty.current = true;
    setDraft(next);
  };
  useEffect(() => {
    // Initialise once from loaded settings; never clobber edits made
    // while the load was still in flight.
    if (settings && !draftInit.current && !draftDirty.current) {
      draftInit.current = true;
      setDraft(settings);
    }
  }, [settings]);

  const loadRoleProfiles = useCallback(async () => {
    if (roleQueueDemo) {
      setRoleProfiles([]);
      setRoleLoading(false);
      setRoleError('');
      return;
    }
    setRoleLoading(true);
    try {
      setRoleProfiles(await listRoleProfilesForAdmin());
      setRoleError('');
    } catch (err) {
      // Keep the last good list; surface the failure honestly rather
      // than presenting an empty queue as "nothing pending".
      setRoleError(err instanceof Error ? err.message : String(err));
    } finally {
      setRoleLoading(false);
    }
  }, [roleQueueDemo]);

  const refresh = useCallback(async () => {
    const [reqs, sans, apps] = await Promise.all([
      adapter.listBadgeRequests().catch(() => []),
      adapter.listSanctions().catch(() => []),
      adapter.listAppeals().catch(() => []),
      loadRoleProfiles(),
    ]);
    setBadgeRequests(reqs);
    setSanctions(sans);
    setAppeals(apps);
  }, [adapter, loadRoleProfiles]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (
    !canManageCommunitySettings(role) ||
    !canGrantDoctorBadge(role) ||
    !canSanctionCommunityUser(role) ||
    !canReviewAppeals(role)
  ) {
    return (
      <Card>
        <p role="alert" className="text-sm text-rosesoft-300">
          {tr(
            'Community settings, doctor badges, bans and appeals are owner-admin only.',
            'কমিউনিটি সেটিংস, চিকিৎসক ব্যাজ, ব্যান ও আপিল শুধু মালিক অ্যাডমিনের জন্য।',
          )}
        </p>
      </Card>
    );
  }

  async function run(key: string, fn: () => Promise<void>, done: string) {
    setBusy(key);
    setError('');
    setMsg('');
    try {
      await fn();
      setMsg(done);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  const reasonFor = (id: string) => (decisionReasons[id] ?? '').trim();
  const badges = Object.values(snapshot?.badges ?? {});
  const pendingRoleProfiles = pendingVerificationQueue(roleProfiles);
  const decidedProfiles = decidedRoleProfiles(roleProfiles);

  return (
    <div className="space-y-4">
      {msg && (
        <p role="status" className="text-sm text-glow-300">
          {msg}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-rosesoft-300">
          {error}
        </p>
      )}

      <Card>
        <h3 className="font-display text-lg text-mist-50">
          {tr('Community settings', 'কমিউনিটি সেটিংস')}
          <DemoTag show={adapter.demoOnly.includes('settings')} />
        </h3>
        <p className="mt-0.5 text-xs leading-relaxed text-mist-500">
          {tr(
            'Crisis hold is always on; auto-hide at 3 distinct reporters by default. Saving is logged. Live pre-moderation currently holds every member post and comment until first-post tracking exists.',
            'সংকট হোল্ড সবসময় চালু; ডিফল্টে ৩ জন আলাদা রিপোর্টকারীতে অটো-হাইড। সংরক্ষণ লগে যায়। প্রথম-পোস্ট ট্র্যাকিং না আসা পর্যন্ত লাইভ প্রি-মডারেশন সদস্যদের সব পোস্ট ও মন্তব্য ধরে রাখে।',
          )}
        </p>
        <div className="mt-3 space-y-3">
          <div className="flex min-h-11 items-center gap-3 text-sm text-mist-300">
            <input
              id="community-posting-paused"
              type="checkbox"
              checked={draft.postingPaused}
              onChange={(e) =>
                editDraft({ ...draft, postingPaused: e.target.checked })
              }
              className="h-5 w-5 shrink-0"
            />
            <label htmlFor="community-posting-paused">
              {tr(
                'Pause posting now (coverage gap / incident)',
                'এখনই পোস্টিং বন্ধ রাখুন (কভারেজ ঘাটতি / ঘটনা)',
              )}
            </label>
          </div>
          <div className="flex min-h-11 items-center gap-3 text-sm text-mist-300">
            <input
              id="community-pause-without-coverage"
              type="checkbox"
              checked={draft.pauseWithoutCoverage}
              onChange={(e) =>
                editDraft({ ...draft, pauseWithoutCoverage: e.target.checked })
              }
              className="h-5 w-5 shrink-0"
            />
            <label htmlFor="community-pause-without-coverage">
              {tr(
                'Pause posting when no moderator coverage is scheduled (admin reminder only — not enforced live; use the pause toggle above)',
                'মডারেটর কভারেজ নির্ধারিত না থাকলে পোস্টিং বন্ধ রাখুন (শুধু অ্যাডমিন অনুস্মারক — লাইভে কার্যকর নয়; উপরের বন্ধ-রাখার টগল ব্যবহার করুন)',
              )}
            </label>
          </div>
          <div className="flex min-h-11 items-center gap-3 text-sm text-mist-300">
            <input
              id="community-crisis-hold"
              type="checkbox"
              checked
              disabled
              className="h-5 w-5 shrink-0"
            />
            <label htmlFor="community-crisis-hold">
              {tr(
                'Crisis hold (always on — cannot be switched off)',
                'সংকট হোল্ড (সবসময় চালু — বন্ধ করা যায় না)',
              )}
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-mist-400">
                {tr('Pre-moderation', 'প্রি-মডারেশন')}
              </span>
              <select
                value={draft.preModeration}
                onChange={(e) =>
                  editDraft({
                    ...draft,
                    preModeration: e.target
                      .value as CommunitySettings['preModeration'],
                  })
                }
                aria-label={tr('Pre-moderation mode', 'প্রি-মডারেশন মোড')}
                className="mt-1 min-h-11 w-full"
              >
                <option value="first-post">
                  {tr(
                    'First post + crisis holds (live: holds all member posts until first-post tracking exists)',
                    'প্রথম পোস্ট + সংকট হোল্ড (লাইভে: প্রথম-পোস্ট ট্র্যাকিং না আসা পর্যন্ত সদস্যদের সব পোস্ট ধরে রাখে)',
                  )}
                </option>
                <option value="all">
                  {tr('All posts and comments', 'সব পোস্ট ও মন্তব্য')}
                </option>
                <option value="off">
                  {tr(
                    'Off (crisis hold still applies)',
                    'বন্ধ (সংকট হোল্ড তবু থাকবে)',
                  )}
                </option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-mist-400">
                {tr(
                  'Auto-hide threshold (distinct reporters)',
                  'অটো-হাইড সীমা (আলাদা রিপোর্টকারী)',
                )}
              </span>
              <input
                type="number"
                min={1}
                max={20}
                value={draft.autoHideThreshold}
                onChange={(e) =>
                  editDraft({
                    ...draft,
                    autoHideThreshold: Number(e.target.value),
                  })
                }
                aria-label={tr('Auto-hide threshold', 'অটো-হাইড সীমা')}
                className="mt-1 min-h-11 w-full"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={!!busy}
            className={btnGlow}
            onClick={() =>
              void run(
                'settings',
                async () => {
                  const saved = await adapter.saveSettings(
                    actor,
                    normalizeCommunitySettings(draft),
                  );
                  onSettingsSaved(saved);
                },
                tr(
                  'Settings saved and logged.',
                  'সেটিংস সংরক্ষিত ও লগ করা হয়েছে।',
                ),
              )
            }
          >
            {tr('Save community settings', 'কমিউনিটি সেটিংস সংরক্ষণ করুন')}
          </button>
        </div>
      </Card>

      <Card>
        <h3 className="font-display text-lg text-mist-50">
          {tr(
            'Doctor / psychologist sign-in verification',
            'চিকিৎসক / মনোবিজ্ঞানী সাইন-ইন যাচাই',
          )}
          <DemoTag show={roleQueueDemo} />
        </h3>
        <p className="mt-0.5 text-xs leading-relaxed text-mist-500">
          {tr(
            'Pending role sign-ups from roleProfiles. Approving verifies the role only — pinned verified answers still need the separate doctor badge grant below.',
            'roleProfiles থেকে অপেক্ষমাণ রোল সাইন-আপ। অনুমোদনে শুধু রোল যাচাই হয় — পিন করা যাচাইকৃত উত্তরের জন্য নিচের আলাদা চিকিৎসক ব্যাজ অনুমোদন এখনো লাগবে।',
          )}
        </p>
        {roleQueueDemo ? (
          <p className="mt-2 text-sm text-mist-500">
            {tr(
              'Local demo: no live roleProfiles queue here. Sign in as the owner admin on the live site to review real requests.',
              'লোকাল ডেমো: এখানে লাইভ roleProfiles কিউ নেই। আসল আবেদন দেখতে লাইভ সাইটে মালিক অ্যাডমিন হিসেবে সাইন ইন করুন।',
            )}
          </p>
        ) : roleLoading && roleProfiles.length === 0 ? (
          <p role="status" className="mt-2 text-sm text-mist-500">
            {tr('Loading verification queue…', 'যাচাই কিউ লোড হচ্ছে…')}
          </p>
        ) : (
          <>
            {roleError && (
              <p role="alert" className="mt-2 text-sm text-rosesoft-300">
                {tr(
                  'Could not load the verification queue: ',
                  'যাচাই কিউ লোড করা যায়নি: ',
                )}
                {roleError}{' '}
                <button
                  type="button"
                  disabled={!!busy || roleLoading}
                  className={btnNeutral}
                  onClick={() => void loadRoleProfiles()}
                >
                  {tr('Retry', 'আবার চেষ্টা করুন')}
                </button>
              </p>
            )}
            {pendingRoleProfiles.length === 0 && !roleError ? (
              <p className="mt-2 text-sm text-mist-500">
                {tr(
                  'No pending doctor or psychologist verifications.',
                  'অপেক্ষমাণ চিকিৎসক বা মনোবিজ্ঞানী যাচাই নেই।',
                )}
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {pendingRoleProfiles.map((p) => (
                  <li
                    key={p.uid}
                    className="rounded-2xl border border-night-700/70 bg-night-950/45 p-3"
                  >
                    <p className="text-sm font-semibold break-words text-mist-100">
                      {p.displayName || p.uid} ·{' '}
                      {p.role === 'doctor'
                        ? tr('Doctor', 'চিকিৎসক')
                        : tr('Psychologist', 'মনোবিজ্ঞানী')}
                      {p.specialty && ` · ${p.specialty}`}
                    </p>
                    <p className="mt-0.5 text-xs break-words text-mist-500">
                      {p.qualification && `${p.qualification} · `}
                      uid {p.uid}
                      {p.createdAt > 0 && ` · ${fmtDate(p.createdAt)}`}
                    </p>
                    <input
                      type="text"
                      value={rejectionNotes[p.uid] ?? ''}
                      onChange={(e) =>
                        setRejectionNotes((d) => ({
                          ...d,
                          [p.uid]: e.target.value,
                        }))
                      }
                      placeholder={tr(
                        'Rejection note (required to reject)',
                        'প্রত্যাখ্যানের নোট (প্রত্যাখ্যানে আবশ্যক)',
                      )}
                      aria-label={tr(
                        `Role rejection note ${p.uid}`,
                        `রোল প্রত্যাখ্যানের নোট ${p.uid}`,
                      )}
                      className="mt-2 min-h-11 w-full"
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!!busy}
                        className={btnGlow}
                        onClick={() =>
                          void run(
                            `role-approve-${p.uid}`,
                            async () => {
                              await decideRoleVerification(
                                p.uid,
                                buildApproveRoleVerificationPayload(actor.uid),
                              );
                              const prefill = doctorBadgePrefillFor(p);
                              if (prefill) {
                                setBadgeUid(prefill.uid);
                                setBadgeName(prefill.displayName);
                                setBadgeSpecialty(prefill.specialty);
                              }
                            },
                            p.role === 'doctor'
                              ? tr(
                                  'Role verified. Badge form below is prefilled — grant the doctor badge there to enable pinned verified answers.',
                                  'রোল যাচাই হয়েছে। নিচের ব্যাজ ফর্ম পূরণ করা হয়েছে — পিন করা যাচাইকৃত উত্তর চালু করতে সেখান থেকে চিকিৎসক ব্যাজ দিন।',
                                )
                              : tr('Role verified.', 'রোল যাচাই হয়েছে।'),
                          )
                        }
                      >
                        {tr('Approve verification', 'যাচাই অনুমোদন করুন')}
                      </button>
                      <button
                        type="button"
                        disabled={
                          !!busy || !(rejectionNotes[p.uid] ?? '').trim()
                        }
                        className={btnDanger}
                        onClick={() =>
                          void run(
                            `role-reject-${p.uid}`,
                            () =>
                              decideRoleVerification(
                                p.uid,
                                buildRejectRoleVerificationPayload(
                                  actor.uid,
                                  rejectionNotes[p.uid] ?? '',
                                ),
                              ),
                            tr(
                              'Verification rejected with note.',
                              'নোটসহ যাচাই প্রত্যাখ্যাত হয়েছে।',
                            ),
                          )
                        }
                      >
                        {tr('Reject verification', 'যাচাই প্রত্যাখ্যান করুন')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {decidedProfiles.length > 0 && (
              <>
                <h4 className="mt-5 text-sm font-semibold text-mist-100">
                  {tr(
                    'Recently verified / rejected',
                    'সাম্প্রতিক যাচাইকৃত / প্রত্যাখ্যাত',
                  )}
                </h4>
                <ul className="mt-2 space-y-1 text-xs text-mist-400">
                  {decidedProfiles.map((p) => (
                    <li key={p.uid} className="break-words">
                      {p.displayName || p.uid} ·{' '}
                      {p.role === 'doctor'
                        ? tr('Doctor', 'চিকিৎসক')
                        : tr('Psychologist', 'মনোবিজ্ঞানী')}{' '}
                      ·{' '}
                      {p.verificationStatus === 'verified'
                        ? tr('verified', 'যাচাইকৃত')
                        : tr('rejected', 'প্রত্যাখ্যাত')}
                      {(p.verifiedAt ?? p.updatedAt) > 0 &&
                        ` · ${fmtDate(p.verifiedAt ?? p.updatedAt)}`}
                      {p.rejectionNote && ` · ${p.rejectionNote}`}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </Card>

      <Card>
        <h3 className="font-display text-lg text-mist-50">
          {tr('Doctor verification requests', 'চিকিৎসক যাচাইয়ের আবেদন')}
          <DemoTag show={adapter.demoOnly.includes('badge-requests')} />
        </h3>
        {badgeRequests.filter((r) => r.status === 'pending').length === 0 ? (
          <p className="mt-2 text-sm text-mist-500">
            {tr(
              'No pending verification requests.',
              'অপেক্ষমাণ যাচাই আবেদন নেই।',
            )}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {badgeRequests
              .filter((r) => r.status === 'pending')
              .map((r) => (
                <li
                  key={r.id}
                  className="rounded-2xl border border-night-700/70 bg-night-950/45 p-3"
                >
                  <p className="text-sm font-semibold break-words text-mist-100">
                    {r.displayName} · {r.specialty} · {r.registryLabel}
                  </p>
                  <p className="mt-0.5 text-xs break-words text-mist-500">
                    uid {r.uid} · {fmtDate(r.createdAt)}{' '}
                    {r.note && `· ${r.note}`}
                  </p>
                  <input
                    type="text"
                    value={decisionReasons[r.id] ?? ''}
                    onChange={(e) =>
                      setDecisionReasons((d) => ({
                        ...d,
                        [r.id]: e.target.value,
                      }))
                    }
                    placeholder={tr(
                      'Decision reason (required)',
                      'সিদ্ধান্তের কারণ (আবশ্যক)',
                    )}
                    aria-label={tr(
                      `Badge decision reason ${r.id}`,
                      `ব্যাজ সিদ্ধান্তের কারণ ${r.id}`,
                    )}
                    className="mt-2 min-h-11 w-full"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!!busy || !reasonFor(r.id)}
                      className={btnGlow}
                      onClick={() =>
                        void run(
                          `badge-req-${r.id}`,
                          async () => {
                            await adapter.decideBadgeRequest(
                              actor,
                              r.id,
                              'approved',
                              reasonFor(r.id),
                            );
                            // Live decide already grants the badge in
                            // the same transaction; only the demo
                            // adapter needs the separate grant.
                            if (adapter.demoOnly.includes('badge-requests')) {
                              await adapter.upsertBadge(actor, {
                                uid: r.uid,
                                displayName: r.displayName,
                                specialty: r.specialty,
                                registryLabel: r.registryLabel,
                                status: 'verified',
                                expiresAt: Date.now() + 365 * 86_400_000,
                                auditNote: reasonFor(r.id),
                              });
                            }
                          },
                          tr(
                            'Badge granted and logged.',
                            'ব্যাজ দেওয়া ও লগ করা হয়েছে।',
                          ),
                        )
                      }
                    >
                      {tr('Approve + grant badge', 'অনুমোদন + ব্যাজ দিন')}
                    </button>
                    <button
                      type="button"
                      disabled={!!busy || !reasonFor(r.id)}
                      className={btnDanger}
                      onClick={() =>
                        void run(
                          `badge-req-${r.id}`,
                          () =>
                            adapter.decideBadgeRequest(
                              actor,
                              r.id,
                              'rejected',
                              reasonFor(r.id),
                            ),
                          tr(
                            'Request rejected and logged.',
                            'আবেদন প্রত্যাখ্যাত ও লগ করা হয়েছে।',
                          ),
                        )
                      }
                    >
                      {tr('Reject request', 'আবেদন প্রত্যাখ্যান করুন')}
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}

        <h4 className="mt-5 text-sm font-semibold text-mist-100">
          {tr(
            'Grant / revoke a doctor badge directly',
            'সরাসরি চিকিৎসক ব্যাজ দিন / তুলে নিন',
          )}
        </h4>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {(
            [
              [tr('Member uid', 'সদস্য uid'), badgeUid, setBadgeUid],
              [tr('Display name', 'প্রদর্শিত নাম'), badgeName, setBadgeName],
              [tr('Specialty', 'বিশেষত্ব'), badgeSpecialty, setBadgeSpecialty],
              [
                tr('Registry label', 'রেজিস্ট্রি লেবেল'),
                badgeRegistry,
                setBadgeRegistry,
              ],
              [
                tr('Audit note (reason)', 'অডিট নোট (কারণ)'),
                badgeNote,
                setBadgeNote,
              ],
            ] as const
          ).map(([label, value, setter]) => (
            <label key={label} className="block">
              <span className="text-xs font-medium text-mist-400">{label}</span>
              <input
                type="text"
                value={value}
                onChange={(e) => setter(e.target.value)}
                aria-label={label}
                className="mt-1 min-h-11 w-full"
              />
            </label>
          ))}
          <label className="block">
            <span className="text-xs font-medium text-mist-400">
              {tr('Valid for (days)', 'মেয়াদ (দিন)')}
            </span>
            <input
              type="number"
              min={1}
              max={3650}
              value={badgeDays}
              onChange={(e) => setBadgeDays(Number(e.target.value))}
              aria-label={tr('Badge valid days', 'ব্যাজের মেয়াদ দিন')}
              className="mt-1 min-h-11 w-full"
            />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={
              !!busy ||
              !badgeUid.trim() ||
              !badgeName.trim() ||
              !badgeNote.trim()
            }
            className={btnGlow}
            onClick={() =>
              void run(
                'badge-grant',
                () =>
                  adapter.upsertBadge(actor, {
                    uid: badgeUid.trim(),
                    displayName: badgeName.trim(),
                    specialty: badgeSpecialty.trim(),
                    registryLabel: badgeRegistry.trim(),
                    status: 'verified',
                    expiresAt: Date.now() + Math.max(1, badgeDays) * 86_400_000,
                    auditNote: badgeNote.trim(),
                  }),
                tr('Badge granted and logged.', 'ব্যাজ দেওয়া ও লগ করা হয়েছে।'),
              )
            }
          >
            {tr('Grant badge', 'ব্যাজ দিন')}
          </button>
          <button
            type="button"
            disabled={!!busy || !badgeUid.trim() || !badgeNote.trim()}
            className={btnDanger}
            onClick={() =>
              void run(
                'badge-revoke',
                () =>
                  adapter.upsertBadge(actor, {
                    uid: badgeUid.trim(),
                    displayName: badgeName.trim() || badgeUid.trim(),
                    specialty: badgeSpecialty.trim(),
                    registryLabel: badgeRegistry.trim(),
                    status: 'revoked',
                    expiresAt: Date.now() + 86_400_000,
                    auditNote: badgeNote.trim(),
                  }),
                tr(
                  'Badge revoked and logged.',
                  'ব্যাজ তুলে নেওয়া ও লগ করা হয়েছে।',
                ),
              )
            }
          >
            {tr('Revoke badge', 'ব্যাজ তুলে নিন')}
          </button>
        </div>
        {badges.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs text-mist-400">
            {badges.map((b) => (
              <li key={b.authorId} className="break-words">
                {b.displayName} · {b.specialty.en} · {b.status} ·{' '}
                {tr('expires', 'মেয়াদ শেষ')} {b.expiresAt.slice(0, 10)}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h3 className="font-display text-lg text-mist-50">
          {tr('Mute / timeout / ban', 'মিউট / টাইমআউট / ব্যান')}
          <DemoTag show={adapter.demoOnly.includes('sanctions')} />
        </h3>
        <p className="mt-0.5 text-xs text-mist-500">
          {tr(
            'Owner-admin only. Moderators hide and lock instead. Reason and expiry are required and logged.',
            'শুধু মালিক অ্যাডমিন। মডারেটররা বদলে লুকান ও বন্ধ করেন। কারণ ও মেয়াদ আবশ্যক এবং লগে যায়।',
          )}
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-mist-400">
              {tr('Member uid', 'সদস্য uid')}
            </span>
            <input
              type="text"
              value={sanctionUid}
              onChange={(e) => setSanctionUid(e.target.value)}
              aria-label={tr('Sanction member uid', 'শাস্তির সদস্য uid')}
              className="mt-1 min-h-11 w-full"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-mist-400">
              {tr('Handle (optional)', 'হ্যান্ডেল (ঐচ্ছিক)')}
            </span>
            <input
              type="text"
              value={sanctionHandle}
              onChange={(e) => setSanctionHandle(e.target.value)}
              aria-label={tr('Sanction handle', 'শাস্তির হ্যান্ডেল')}
              className="mt-1 min-h-11 w-full"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-mist-400">
              {tr('Kind', 'ধরন')}
            </span>
            <select
              value={sanctionKind}
              onChange={(e) => setSanctionKind(e.target.value as SanctionKind)}
              aria-label={tr('Sanction kind', 'শাস্তির ধরন')}
              className="mt-1 min-h-11 w-full"
            >
              <option value="mute">
                {tr(
                  'Mute (cannot post/comment)',
                  'মিউট (পোস্ট/মন্তব্য পারবেন না)',
                )}
              </option>
              <option value="timeout">
                {tr('Timeout (temporary)', 'টাইমআউট (সাময়িক)')}
              </option>
              <option value="ban">
                {tr(
                  'Ban (until lifted or expiry)',
                  'ব্যান (তুলে নেওয়া বা মেয়াদ পর্যন্ত)',
                )}
              </option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-mist-400">
              {tr(
                'Expires in (days, 0 = no expiry)',
                'মেয়াদ (দিন, ০ = মেয়াদ নেই)',
              )}
            </span>
            <input
              type="number"
              min={0}
              max={3650}
              value={sanctionDays}
              onChange={(e) => setSanctionDays(Number(e.target.value))}
              aria-label={tr('Sanction expiry days', 'শাস্তির মেয়াদ দিন')}
              className="mt-1 min-h-11 w-full"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="text-xs font-medium text-mist-400">
              {tr('Reason (required)', 'কারণ (আবশ্যক)')}
            </span>
            <input
              type="text"
              value={sanctionReason}
              onChange={(e) => setSanctionReason(e.target.value)}
              aria-label={tr('Sanction reason', 'শাস্তির কারণ')}
              className="mt-1 min-h-11 w-full"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={!!busy || !sanctionUid.trim() || !sanctionReason.trim()}
          className={`${btnDanger} mt-3`}
          onClick={() =>
            void run(
              'sanction',
              async () => {
                await adapter.applySanction(actor, {
                  uid: sanctionUid.trim(),
                  handle: sanctionHandle.trim(),
                  kind: sanctionKind,
                  reason: sanctionReason.trim(),
                  expiresAt:
                    sanctionDays > 0
                      ? Date.now() + sanctionDays * 86_400_000
                      : 0,
                });
                setSanctionReason('');
              },
              tr('Sanction applied and logged.', 'শাস্তি প্রয়োগ ও লগ করা হয়েছে।'),
            )
          }
        >
          {tr('Apply sanction', 'শাস্তি প্রয়োগ করুন')}
        </button>
        {sanctions.length > 0 && (
          <ul className="mt-3 space-y-2">
            {sanctions.map((s) => {
              const active = isSanctionActive(s);
              return (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center gap-2 rounded-2xl border border-night-700/70 bg-night-950/45 px-3 py-2 text-xs text-mist-400"
                >
                  <span className="font-semibold text-mist-100">
                    {s.kind} · {s.handle || s.uid}
                  </span>
                  <span>
                    {active
                      ? tr('active', 'সক্রিয়')
                      : tr('ended/lifted', 'শেষ/তোলা হয়েছে')}{' '}
                    ·{' '}
                    {s.expiresAt
                      ? `${tr('expires', 'মেয়াদ শেষ')} ${fmtDate(s.expiresAt)}`
                      : tr('no expiry', 'মেয়াদ নেই')}
                  </span>
                  <span className="break-words">{s.reason}</span>
                  {active && (
                    <button
                      type="button"
                      disabled={!!busy}
                      className={btnNeutral}
                      onClick={() =>
                        void run(
                          `lift-${s.id}`,
                          () =>
                            adapter.liftSanction(
                              actor,
                              s.id,
                              'lifted by admin',
                            ),
                          tr(
                            'Sanction lifted and logged.',
                            'শাস্তি তুলে নেওয়া ও লগ করা হয়েছে।',
                          ),
                        )
                      }
                    >
                      {tr('Lift', 'তুলে নিন')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <h3 className="font-display text-lg text-mist-50">
          {tr('Appeals', 'আপিল')}
          <DemoTag show={adapter.demoOnly.includes('appeals')} />
        </h3>
        {appeals.filter((a) => a.status === 'pending').length === 0 ? (
          <p className="mt-2 text-sm text-mist-500">
            {tr('No pending appeals.', 'অপেক্ষমাণ আপিল নেই।')}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {appeals
              .filter((a) => a.status === 'pending')
              .map((a) => (
                <li
                  key={a.id}
                  className="rounded-2xl border border-night-700/70 bg-night-950/45 p-3"
                >
                  <p className="text-sm font-semibold break-words text-mist-100">
                    {a.handle || a.uid} · {fmtDate(a.createdAt)}
                  </p>
                  <p className="mt-1 text-sm break-words whitespace-pre-wrap text-mist-300">
                    {a.message}
                  </p>
                  <input
                    type="text"
                    value={decisionReasons[a.id] ?? ''}
                    onChange={(e) =>
                      setDecisionReasons((d) => ({
                        ...d,
                        [a.id]: e.target.value,
                      }))
                    }
                    placeholder={tr(
                      'Decision reason (required)',
                      'সিদ্ধান্তের কারণ (আবশ্যক)',
                    )}
                    aria-label={tr(
                      `Appeal decision reason ${a.id}`,
                      `আপিল সিদ্ধান্তের কারণ ${a.id}`,
                    )}
                    className="mt-2 min-h-11 w-full"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!!busy || !reasonFor(a.id)}
                      className={btnNeutral}
                      onClick={() =>
                        void run(
                          `appeal-${a.id}`,
                          () =>
                            adapter.decideAppeal(
                              actor,
                              a.id,
                              'upheld',
                              reasonFor(a.id),
                            ),
                          tr(
                            'Appeal upheld (sanction stays) and logged.',
                            'আপিলে মূল সিদ্ধান্ত বহাল (শাস্তি থাকবে) ও লগ করা হয়েছে।',
                          ),
                        )
                      }
                    >
                      {tr('Uphold sanction', 'শাস্তি বহাল রাখুন')}
                    </button>
                    <button
                      type="button"
                      disabled={!!busy || !reasonFor(a.id)}
                      className={btnGlow}
                      onClick={() =>
                        void run(
                          `appeal-${a.id}`,
                          () =>
                            adapter.decideAppeal(
                              actor,
                              a.id,
                              'overturned',
                              reasonFor(a.id),
                            ),
                          tr(
                            'Appeal overturned, sanction lifted, logged.',
                            'আপিল গৃহীত, শাস্তি তোলা ও লগ করা হয়েছে।',
                          ),
                        )
                      }
                    >
                      {tr('Overturn + lift', 'বাতিল + তুলে নিন')}
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
