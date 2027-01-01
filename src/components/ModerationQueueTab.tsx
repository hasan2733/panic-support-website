/**
 * Community moderation queue for admins and moderators.
 * Pending + reported posts AND comments, crisis holds with a safe
 * response template, report triage, mod notes, and the moderation
 * log. Admin-only controls (settings, badges, bans, appeals) live in
 * CommunityAdminTab and are never rendered for moderators.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CRISIS_RESPONSE_TEMPLATE,
  actionRequiresReason,
  filterQueueItems,
  planAutoHide,
  type Actor,
  type CommunitySettings,
  type ModNote,
  type ModerationAdapter,
  type ModerationLogEntry,
  type QueueAction,
  type QueueFilter,
  type QueueItem,
  type QueueSnapshot,
  type QueueSort,
} from '../lib/moderation';
import { Card, EmptyState, fmtDate } from './ui';
import { IconCheck, IconSearch } from './icons';

const btn =
  'min-h-11 rounded-full border px-3.5 text-xs font-semibold disabled:opacity-50';
const btnNeutral = `${btn} border-night-700 text-mist-100 hover:bg-night-850`;
const btnGlow = `${btn} border-glow-400/40 bg-glow-500/15 text-glow-300`;
const btnDanger = `${btn} border-rosesoft-300/40 bg-rosesoft-300/10 text-rosesoft-300`;

export function ModerationQueueTab({
  adapter,
  actor,
  snapshot,
  settings,
  onSnapshotNeeded,
}: {
  adapter: ModerationAdapter;
  actor: Actor;
  snapshot: QueueSnapshot | null;
  settings: CommunitySettings | null;
  onSnapshotNeeded?: () => void;
}) {
  const { tr, language } = useLanguage();
  const [filter, setFilter] = useState<QueueFilter>('needs-review');
  const [sort, setSort] = useState<QueueSort>('severity');
  const [search, setSearch] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<ModNote[]>([]);
  const [demoLogs, setDemoLogs] = useState<ModerationLogEntry[]>([]);
  const [busyKey, setBusyKey] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [logActor, setLogActor] = useState<'all' | 'admin' | 'moderator'>(
    'all',
  );
  const [logAction, setLogAction] = useState('all');
  const [copied, setCopied] = useState(false);

  const refreshSideData = useCallback(async () => {
    const [nextNotes, nextLogs] = await Promise.all([
      adapter.listNotes().catch(() => []),
      adapter.listDemoLogs().catch(() => []),
    ]);
    setNotes(nextNotes);
    setDemoLogs(nextLogs);
  }, [adapter]);

  useEffect(() => {
    void refreshSideData();
  }, [refreshSideData, snapshot]);

  const items = useMemo(
    () => filterQueueItems(snapshot?.items ?? [], { filter, search, sort }),
    [snapshot, filter, search, sort],
  );
  const autoHide = useMemo(
    () => (settings && snapshot ? planAutoHide(snapshot.items, settings) : []),
    [settings, snapshot],
  );
  const allLogs = useMemo(() => {
    const merged = [...(snapshot?.logs ?? []), ...demoLogs];
    const seen = new Set<string>();
    return merged
      .filter((l) => (seen.has(l.id) ? false : (seen.add(l.id), true)))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [snapshot, demoLogs]);
  const logActions = useMemo(
    () => [...new Set(allLogs.map((l) => l.action))].sort(),
    [allLogs],
  );
  const visibleLogs = allLogs.filter(
    (l) =>
      (logActor === 'all' || l.actorRole === logActor) &&
      (logAction === 'all' || l.action === logAction),
  );

  async function run(key: string, fn: () => Promise<void>, done: string) {
    setBusyKey(key);
    setError('');
    setMsg('');
    try {
      await fn();
      setMsg(done);
      await refreshSideData();
      onSnapshotNeeded?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey('');
    }
  }

  function act(item: QueueItem, action: QueueAction) {
    const reason = (reasons[item.key] ?? '').trim();
    if (actionRequiresReason(action) && !reason) {
      setError(
        tr(
          'Please write a reason first — it goes into the moderation log.',
          'অনুগ্রহ করে আগে কারণ লিখুন — এটি মডারেশন লগে যাবে।',
        ),
      );
      return;
    }
    void run(
      `${item.key}:${action}`,
      () => adapter.actOnItem(actor, item, action, reason),
      tr('Done. The action was logged.', 'সম্পন্ন। কাজটি লগে রাখা হয়েছে।'),
    );
  }

  const stats = snapshot?.stats;
  const statTiles = stats
    ? [
        [tr('Posts (loaded)', 'পোস্ট (লোড করা)'), stats.posts],
        [tr('Comments (loaded)', 'মন্তব্য (লোড করা)'), stats.comments],
        [tr('Pending', 'অপেক্ষমাণ'), stats.pending],
        [tr('Crisis holds', 'সংকট হোল্ড'), stats.crisisHolds],
        [tr('Open reports', 'খোলা রিপোর্ট'), stats.openReports],
        [tr('Hidden', 'লুকানো'), stats.hidden],
      ]
    : [];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-display text-lg text-mist-50">
              {tr('Community moderation queue', 'কমিউনিটি মডারেশন কিউ')}
            </h3>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-mist-500">
              {tr(
                'Pending and reported posts and comments, crisis holds first by severity. Every action appends a moderation log entry with actor, time, target and reason. Counts cover the loaded window, not all history.',
                'অপেক্ষমাণ ও রিপোর্ট করা পোস্ট এবং মন্তব্য, গুরুত্ব অনুযায়ী সংকট হোল্ড আগে। প্রতিটি কাজে অ্যাক্টর, সময়, লক্ষ্য ও কারণসহ মডারেশন লগ যোগ হয়। সংখ্যাগুলো লোড করা অংশের, সব ইতিহাসের নয়।',
              )}
            </p>
          </div>
          {adapter.demoOnly.includes('pin') && (
            <span className="rounded-full border border-night-700 px-3 py-1 text-xs text-mist-400">
              {tr(
                'Pin + notes: local demo until wired',
                'পিন + নোট: সংযোগ না হওয়া পর্যন্ত লোকাল ডেমো',
              )}
            </span>
          )}
        </div>

        {statTiles.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {statTiles.map(([label, value]) => (
              <div
                key={String(label)}
                className="rounded-2xl border border-night-700/70 bg-night-950/45 px-3 py-2"
              >
                <p className="text-xs text-mist-500">{label}</p>
                <p className="font-display text-2xl text-mist-50">{value}</p>
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
          <label className="relative block">
            <span className="sr-only">{tr('Search queue', 'কিউ খুঁজুন')}</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr(
                'Search text, handle, reason…',
                'লেখা, হ্যান্ডেল, কারণ খুঁজুন…',
              )}
              className="pl-10"
            />
            <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-mist-500" />
          </label>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as QueueFilter)}
            aria-label={tr('Filter queue', 'কিউ ছাঁকুন')}
            className="min-h-11"
          >
            <option value="needs-review">
              {tr('Needs review', 'পর্যালোচনা দরকার')}
            </option>
            <option value="pending">{tr('Pending only', 'শুধু অপেক্ষমাণ')}</option>
            <option value="reported">
              {tr('Reported only', 'শুধু রিপোর্ট করা')}
            </option>
            <option value="crisis">{tr('Crisis holds', 'সংকট হোল্ড')}</option>
            <option value="hidden">
              {tr('Hidden / removed', 'লুকানো / সরানো')}
            </option>
            <option value="all">{tr('Everything loaded', 'লোড করা সব')}</option>
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as QueueSort)}
            aria-label={tr('Sort queue', 'কিউ সাজান')}
            className="min-h-11"
          >
            <option value="severity">{tr('Severity first', 'গুরুত্ব আগে')}</option>
            <option value="oldest">{tr('Oldest first', 'পুরোনো আগে')}</option>
            <option value="newest">{tr('Newest first', 'নতুন আগে')}</option>
            <option value="reports">
              {tr('Most reporters', 'সবচেয়ে বেশি রিপোর্টকারী')}
            </option>
          </select>
        </div>

        {autoHide.length > 0 && settings && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/5 px-3 py-2">
            <p className="text-xs text-mist-300">
              {tr(
                `${autoHide.length} approved item(s) reached the auto-hide threshold (${settings.autoHideThreshold} distinct reporters).`,
                `${autoHide.length}টি অনুমোদিত আইটেম অটো-হাইড সীমায় পৌঁছেছে (${settings.autoHideThreshold} জন আলাদা রিপোর্টকারী)।`,
              )}
            </p>
            <button
              type="button"
              disabled={busyKey === 'auto-hide'}
              className={btnDanger}
              onClick={() =>
                void run(
                  'auto-hide',
                  async () => {
                    for (const item of autoHide) {
                      await adapter.actOnItem(
                        actor,
                        item,
                        'hide',
                        `auto-hide: ${item.distinctReporters} distinct reporters >= threshold ${settings.autoHideThreshold}`,
                      );
                    }
                  },
                  tr(
                    'Auto-hide applied and logged.',
                    'অটো-হাইড প্রয়োগ ও লগ করা হয়েছে।',
                  ),
                )
              }
            >
              {tr(
                `Auto-hide ${autoHide.length} item(s)`,
                `${autoHide.length}টি অটো-হাইড করুন`,
              )}
            </button>
          </div>
        )}

        {msg && (
          <p role="status" className="mt-3 text-sm text-glow-300">
            {msg}
          </p>
        )}
        {(error || snapshot?.error) && (
          <p role="alert" className="mt-3 text-sm text-rosesoft-300">
            {error || snapshot?.error}
          </p>
        )}
        {!snapshot && (
          <p role="status" className="mt-3 text-sm text-mist-400">
            {tr('Loading community queue…', 'কমিউনিটি কিউ লোড হচ্ছে…')}
          </p>
        )}
      </Card>

      {snapshot && items.length === 0 && (
        <Card>
          <EmptyState
            icon={<IconCheck className="h-5 w-5" />}
            title={tr('Queue is clear', 'কিউ খালি')}
            body={tr(
              'Nothing matches this filter right now. New pending, reported or crisis-held posts and comments will appear here.',
              'এই ছাঁকনিতে এখন কিছু নেই। নতুন অপেক্ষমাণ, রিপোর্ট করা বা সংকট-হোল্ড পোস্ট ও মন্তব্য এখানে আসবে।',
            )}
          />
        </Card>
      )}

      {items.map((item) => {
        const itemNotes = notes.filter(
          (n) =>
            n.targetType === item.targetType && n.targetId === item.targetId,
        );
        return (
          <Card
            key={item.key}
            className={item.crisisHold ? 'border-rosesoft-300/40' : ''}
          >
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-full border border-glow-400/35 bg-glow-500/15 px-2.5 py-0.5 font-semibold text-glow-300">
                {item.targetType === 'post'
                  ? tr('Post', 'পোস্ট')
                  : tr('Comment', 'মন্তব্য')}
              </span>
              <span className="rounded-full border border-night-700 px-2 py-0.5 text-mist-400">
                {item.status === 'crisis_hold'
                  ? tr('Held for review', 'পর্যালোচনার জন্য হোল্ড')
                  : item.status === 'pending'
                    ? tr('Pending', 'অপেক্ষমাণ')
                    : item.status === 'hidden'
                      ? tr('Hidden', 'লুকানো')
                      : item.status === 'removed'
                        ? tr('Removed', 'সরানো হয়েছে')
                        : tr('Approved', 'অনুমোদিত')}
              </span>
              {item.crisisHold && (
                <span className="rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-2 py-0.5 font-semibold text-rosesoft-300">
                  {tr('Crisis hold', 'সংকট হোল্ড')}
                </span>
              )}
              {item.locked && (
                <span className="rounded-full border border-night-700 px-2 py-0.5 text-mist-400">
                  {tr('Comments locked', 'মন্তব্য বন্ধ')}
                </span>
              )}
              {item.pinned && (
                <span className="rounded-full border border-night-700 px-2 py-0.5 text-mist-400">
                  {adapter.demoOnly.includes('pin')
                    ? tr('Pinned (demo)', 'পিন করা (ডেমো)')
                    : tr('Pinned', 'পিন করা')}
                </span>
              )}
              {snapshot?.badges?.[item.authorId]?.status === 'verified' && (
                <span className="rounded-full border border-glow-400/45 bg-glow-500/20 px-2 py-0.5 font-semibold text-glow-300">
                  {tr('Verified doctor', 'যাচাইকৃত চিকিৎসক')}
                </span>
              )}
              <span className="text-mist-500">
                {item.authorHandle} ·{' '}
                {item.createdAt ? fmtDate(item.createdAt) : '—'} ·{' '}
                {tr('severity', 'গুরুত্ব')} {item.severity}
              </span>
            </div>

            {item.title && (
              <p className="mt-2 text-sm font-semibold break-words text-mist-100">
                {item.title}
              </p>
            )}
            {item.targetType === 'comment' && item.postTitle && (
              <p className="mt-1 text-xs text-mist-500">
                {tr('On post:', 'পোস্টে:')} {item.postTitle}
              </p>
            )}
            <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap text-mist-300">
              {item.body}
            </p>

            {(item.safetyFlags.length > 0 || item.openReports.length > 0) && (
              <p className="mt-2 text-xs leading-relaxed text-mist-500">
                {item.safetyFlags.length > 0 && (
                  <>
                    {tr('Safety flags:', 'নিরাপত্তা ফ্ল্যাগ:')}{' '}
                    {item.safetyFlags.join(', ')}{' '}
                  </>
                )}
                {item.openReports.length > 0 && (
                  <>
                    · {tr('Reports:', 'রিপোর্ট:')} {item.openReports.length} (
                    {item.distinctReporters}{' '}
                    {tr('distinct reporters', 'আলাদা রিপোর্টকারী')}) ·{' '}
                    {item.reportReasons.join(', ')}
                  </>
                )}
              </p>
            )}
            {item.openReports.some((r) => r.note) && (
              <ul className="mt-1 space-y-0.5 text-xs text-mist-500">
                {item.openReports
                  .filter((r) => r.note)
                  .slice(0, 3)
                  .map((r) => (
                    <li key={r.id} className="break-words">
                      {r.reason}: {r.note}
                    </li>
                  ))}
              </ul>
            )}

            {item.crisisHold && (
              <div className="mt-3 rounded-2xl border border-rosesoft-300/30 bg-night-950/50 p-3">
                <p className="text-xs font-semibold text-mist-100">
                  {tr('Safe response template', 'নিরাপদ উত্তরের টেমপ্লেট')}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-mist-300">
                  {language === 'bn'
                    ? CRISIS_RESPONSE_TEMPLATE.bn
                    : CRISIS_RESPONSE_TEMPLATE.en}
                </p>
                <button
                  type="button"
                  className={`${btnNeutral} mt-2`}
                  onClick={() => {
                    const text =
                      language === 'bn'
                        ? CRISIS_RESPONSE_TEMPLATE.bn
                        : CRISIS_RESPONSE_TEMPLATE.en;
                    void navigator.clipboard
                      ?.writeText(text)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false));
                  }}
                >
                  {copied
                    ? tr('Copied', 'কপি হয়েছে')
                    : tr('Copy safe response', 'নিরাপদ উত্তর কপি করুন')}
                </button>
              </div>
            )}

            <label className="mt-3 block">
              <span className="text-xs font-medium text-mist-400">
                {tr(
                  'Reason (logged; required to hide/reject)',
                  'কারণ (লগে যাবে; লুকাতে/প্রত্যাখ্যানে আবশ্যক)',
                )}
              </span>
              <input
                type="text"
                value={reasons[item.key] ?? ''}
                onChange={(e) =>
                  setReasons((r) => ({ ...r, [item.key]: e.target.value }))
                }
                aria-label={tr(
                  `Reason for ${item.targetType} ${item.targetId}`,
                  `কারণ ${item.targetId}`,
                )}
                className="mt-1 min-h-11 w-full"
              />
            </label>

            <div className="mt-2 flex flex-wrap gap-2">
              {(item.status === 'pending' || item.status === 'crisis_hold') && (
                <button
                  type="button"
                  disabled={!!busyKey}
                  className={btnGlow}
                  onClick={() => act(item, 'approve')}
                >
                  {tr('Approve', 'অনুমোদন করুন')}
                </button>
              )}
              {(item.status === 'hidden' || item.status === 'removed') && (
                <button
                  type="button"
                  disabled={!!busyKey}
                  className={btnGlow}
                  onClick={() => act(item, 'restore')}
                >
                  {tr('Restore', 'ফিরিয়ে আনুন')}
                </button>
              )}
              {item.status !== 'hidden' && item.status !== 'removed' && (
                <button
                  type="button"
                  disabled={!!busyKey}
                  className={btnNeutral}
                  onClick={() => act(item, 'hide')}
                >
                  {tr('Hide', 'লুকান')}
                </button>
              )}
              {item.status !== 'removed' && (
                <button
                  type="button"
                  disabled={!!busyKey}
                  className={btnDanger}
                  onClick={() => act(item, 'reject')}
                >
                  {tr('Reject (remove)', 'প্রত্যাখ্যান (সরান)')}
                </button>
              )}
              {item.targetType === 'post' && (
                <>
                  <button
                    type="button"
                    disabled={!!busyKey}
                    className={btnNeutral}
                    onClick={() => act(item, item.locked ? 'unlock' : 'lock')}
                  >
                    {item.locked
                      ? tr('Unlock comments', 'মন্তব্য খুলুন')
                      : tr('Lock comments', 'মন্তব্য বন্ধ করুন')}
                  </button>
                  <button
                    type="button"
                    disabled={!!busyKey}
                    className={btnNeutral}
                    onClick={() => act(item, item.pinned ? 'unpin' : 'pin')}
                  >
                    {item.pinned
                      ? tr('Unpin post', 'পিন তুলুন')
                      : tr('Pin post', 'পোস্ট পিন করুন')}
                  </button>
                </>
              )}
              {item.openReports.length > 0 && (
                <button
                  type="button"
                  disabled={!!busyKey}
                  className={btnNeutral}
                  onClick={() =>
                    void run(
                      `${item.key}:resolve`,
                      () =>
                        adapter.resolveReports(
                          actor,
                          item,
                          (reasons[item.key] ?? '').trim() ||
                            'reports reviewed',
                        ),
                      tr('Reports resolved.', 'রিপোর্ট নিষ্পত্তি হয়েছে।'),
                    )
                  }
                >
                  {tr('Resolve reports', 'রিপোর্ট নিষ্পত্তি করুন')}
                </button>
              )}
            </div>

            <div className="mt-3 border-t border-night-800/70 pt-3">
              <p className="text-xs font-semibold text-mist-300">
                {tr('Moderator notes', 'মডারেটর নোট')}
                {adapter.demoOnly.includes('mod-notes') &&
                  ` (${tr('local demo', 'লোকাল ডেমো')})`}
              </p>
              {itemNotes.map((n) => (
                <p
                  key={n.id}
                  className="mt-1 text-xs break-words text-mist-400"
                >
                  {n.authorRole} · {fmtDate(n.createdAt)} — {n.body}
                </p>
              ))}
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  type="text"
                  value={noteDrafts[item.key] ?? ''}
                  onChange={(e) =>
                    setNoteDrafts((d) => ({ ...d, [item.key]: e.target.value }))
                  }
                  placeholder={tr(
                    'Add a private mod note…',
                    'ব্যক্তিগত মড নোট যোগ করুন…',
                  )}
                  aria-label={tr(
                    `Mod note for ${item.targetId}`,
                    `মড নোট ${item.targetId}`,
                  )}
                  className="min-h-11 min-w-0 flex-1"
                />
                <button
                  type="button"
                  disabled={!!busyKey || !(noteDrafts[item.key] ?? '').trim()}
                  className={btnNeutral}
                  onClick={() =>
                    void run(
                      `${item.key}:note`,
                      async () => {
                        await adapter.addNote(
                          actor,
                          item,
                          noteDrafts[item.key] ?? '',
                        );
                        setNoteDrafts((d) => ({ ...d, [item.key]: '' }));
                      },
                      tr('Note saved.', 'নোট সংরক্ষিত হয়েছে।'),
                    )
                  }
                >
                  {tr('Add note', 'নোট যোগ করুন')}
                </button>
              </div>
            </div>
          </Card>
        );
      })}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg text-mist-50">
            {tr('Moderation log', 'মডারেশন লগ')}
          </h3>
          <span className="text-xs text-mist-500">
            {adapter.demoOnly.length > 0
              ? actor.role === 'moderator'
                ? tr(
                    'Your own actions (live log) plus local demo entries.',
                    'আপনার নিজের কাজ (লাইভ লগ) ও লোকাল ডেমো রেকর্ড।',
                  )
                : tr(
                    'All moderators (live log) plus local demo entries.',
                    'সব মডারেটর (লাইভ লগ) ও লোকাল ডেমো রেকর্ড।',
                  )
              : actor.role === 'moderator'
                ? tr(
                    'Your own actions (live log).',
                    'আপনার নিজের কাজ (লাইভ লগ)।',
                  )
                : tr('All moderators (live log).', 'সব মডারেটর (লাইভ লগ)।')}
          </span>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <select
            value={logActor}
            onChange={(e) => setLogActor(e.target.value as typeof logActor)}
            aria-label={tr('Filter log by actor', 'অ্যাক্টর অনুযায়ী লগ ছাঁকুন')}
            className="min-h-11"
          >
            <option value="all">{tr('All actors', 'সব অ্যাক্টর')}</option>
            <option value="admin">{tr('Admin', 'অ্যাডমিন')}</option>
            <option value="moderator">{tr('Moderators', 'মডারেটর')}</option>
          </select>
          <select
            value={logAction}
            onChange={(e) => setLogAction(e.target.value)}
            aria-label={tr('Filter log by action', 'কাজ অনুযায়ী লগ ছাঁকুন')}
            className="min-h-11"
          >
            <option value="all">{tr('All actions', 'সব কাজ')}</option>
            {logActions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        {visibleLogs.length === 0 ? (
          <p className="mt-3 text-sm text-mist-500">
            {tr('No log entries match.', 'কোনো লগ রেকর্ড মেলেনি।')}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {visibleLogs.slice(0, 50).map((l) => (
              <li
                key={l.id}
                className="rounded-2xl border border-night-700/70 bg-night-950/45 px-3 py-2 text-xs leading-relaxed text-mist-400"
              >
                <span className="font-semibold text-mist-100">{l.action}</span>{' '}
                · {l.actorRole} {l.actorUid.slice(0, 8)} · {l.targetType}/
                {l.targetId} · {l.previousStatus} → {l.nextStatus} ·{' '}
                {l.createdAt ? fmtDate(l.createdAt) : '—'}
                {l.demoOnly && ` · ${tr('local demo', 'লোকাল ডেমো')}`}
                <span className="block break-words text-mist-500">
                  {l.reason}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
