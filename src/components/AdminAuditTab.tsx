/**
 * Append-only Admin/Moderator Audit Log tab (#382).
 * Admin views all entries; moderators view only their own actions
 * (enforced both in query and in `firestore.rules`).
 */
import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { AUDIT_FIELD_LABELS } from '../lib/adminAudit';
import type { AdminAuditEntry, AuditTargetType } from '../types';
import { Card, EmptyState, fmtDate } from './ui';
import { IconCheck, IconSearch } from './icons';

export function AdminAuditTab({
  entries,
  isModeratorOnly,
}: {
  entries: AdminAuditEntry[];
  isModeratorOnly: boolean;
}) {
  const { language, tr } = useLanguage();
  const [targetFilter, setTargetFilter] = useState<'all' | AuditTargetType>('all');
  const [actorFilter, setActorFilter] = useState<'all' | 'admin' | 'moderator'>('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [search, setSearch] = useState('');
  const actions = useMemo(
    () => [...new Set(entries.map((e) => e.action))].sort(),
    [entries],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (targetFilter !== 'all' && entry.targetType !== targetFilter) return false;
      if (actorFilter !== 'all' && entry.actorRole !== actorFilter) return false;
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (!q) return true;
      return `${entry.action} ${entry.targetLabel} ${entry.targetId} ${entry.actorEmailHash}`
        .toLowerCase()
        .includes(q);
    });
  }, [entries, search, targetFilter, actorFilter, actionFilter]);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg text-mist-50">
              {tr('Audit log', 'অডিট লগ')}
            </h3>
            <p className="mt-0.5 text-xs text-mist-500">
              {isModeratorOnly
                ? tr(
                    'Showing your own immutable actions only. Nobody can edit or delete audit entries.',
                    'শুধুমাত্র আপনার নিজের অপরিবর্তনীয় কাজগুলো দেখানো হচ্ছে। অডিট রেকর্ড কেউ পরিবর্তন বা মুছতে পারে না।',
                  )
                : tr(
                    'Append-only trace of site content, moderator, and directory review actions. Immutable for everyone.',
                    'কন্টেন্ট, মডারেটর ও ডিরেক্টরি যাচাই সংক্রান্ত সব কাজের অপরিবর্তনীয় রেকর্ড।',
                  )}
            </p>
          </div>
          <span className="rounded-full border border-glow-400/30 bg-glow-500/10 px-3 py-1 text-xs font-semibold text-glow-300">
            {tr(`${filtered.length} entries`, `${filtered.length}টি রেকর্ড`)}
          </span>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
          <label className="relative block">
            <span className="sr-only">{tr('Search audit log', 'অডিট লগ খুঁজুন')}</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr(
                'Search action, target, or actor hash…',
                'কাজ, লক্ষ্য বা অ্যাক্টর হ্যাশ খুঁজুন…',
              )}
              className="pl-10"
            />
            <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-mist-500" />
          </label>
          <select
            value={targetFilter}
            onChange={(e) => setTargetFilter(e.target.value as 'all' | AuditTargetType)}
            aria-label={tr('Filter audit target', 'লক্ষ্য অনুযায়ী ছাঁকুন')}
          >
            <option value="all">{tr('All actions', 'সব কাজ')}</option>
            <option value="siteContent">{tr('Site content', 'সাইট কন্টেন্ট')}</option>
            <option value="moderator">{tr('Moderators', 'মডারেটর')}</option>
            <option value="directoryReview">
              {tr('Directory review', 'ডিরেক্টরি যাচাই')}
            </option>
          </select>
          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value as typeof actorFilter)}
            aria-label={tr('Filter audit actor', 'অ্যাক্টর অনুযায়ী অডিট ছাঁকুন')}
            className="min-h-11"
          >
            <option value="all">{tr('All actors', 'সব অ্যাক্টর')}</option>
            <option value="admin">{tr('Admin', 'অ্যাডমিন')}</option>
            <option value="moderator">{tr('Moderators', 'মডারেটর')}</option>
          </select>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label={tr('Filter audit action', 'কাজ অনুযায়ী অডিট ছাঁকুন')}
            className="min-h-11"
          >
            <option value="all">{tr('All action types', 'সব কাজের ধরন')}</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconCheck className="h-5 w-5" />}
            title={tr('No audit entries yet', 'এখনো কোনো অডিট রেকর্ড নেই')}
            body={tr(
              'Actions on site notes, moderators, and directory reviews will appear here automatically.',
              'সাইট নোট, মডারেটর ও ডিরেক্টরি যাচাইয়ের সব কাজ স্বয়ংক্রিয়ভাবে এখানে দেখা যাবে।',
            )}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((entry) => (
            <Card key={entry.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-glow-400/35 bg-glow-500/15 px-2.5 py-0.5 text-xs font-semibold text-glow-300">
                    {entry.action}
                  </span>
                  <span className="rounded-full border border-night-700 px-2 py-0.5 text-xs text-mist-400">
                    {entry.actorRole}
                  </span>
                  {entry.version ? (
                    <span className="rounded-full border border-night-700 px-2 py-0.5 text-xs text-mist-400">
                      v{entry.version}
                    </span>
                  ) : null}
                </div>
                <span className="text-xs text-mist-500">
                  {entry.timestamp ? fmtDate(entry.timestamp) : '—'}
                </span>
              </div>

              <p className="mt-2 text-sm font-semibold text-mist-100">
                {entry.targetLabel || entry.targetId}
              </p>
              <p className="mt-0.5 break-words text-xs text-mist-500">
                {tr('Actor hash:', 'অ্যাক্টর হ্যাশ:')}{' '}
                <code className="font-mono text-mist-300">
                  {entry.actorEmailHash.slice(0, 12)}
                </code>
                {' · '}
                {tr('Target:', 'লক্ষ্য:')} {entry.targetType}/{entry.targetId}
              </p>

              {entry.diffSummary.length > 0 && (
                <div className="mt-3 rounded-xl border border-night-700/70 bg-night-950/50 p-2.5 sm:overflow-x-auto">
                  <table className="responsive-data-table w-full text-left text-xs sm:min-w-[360px]">
                    <thead>
                      <tr className="border-b border-night-700/70 text-mist-500">
                        <th scope="col" className="py-1 pr-2 font-medium">{tr('Field', 'ফিল্ড')}</th>
                        <th scope="col" className="py-1 pr-2 font-medium">{tr('Before', 'আগে')}</th>
                        <th scope="col" className="py-1 font-medium">{tr('After', 'পরে')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entry.diffSummary.map((d, i) => (
                        <tr
                          key={`${entry.id}-${d.field}-${i}`}
                          className="sm:border-b sm:border-night-800/60 sm:last:border-0"
                        >
                          <td data-row-header="true" className="py-1.5 pr-2 font-medium text-mist-300">
                            {AUDIT_FIELD_LABELS[d.field]?.[language] ?? d.field}
                          </td>
                          <td data-label={tr('Before', 'আগে')} className="py-1.5 pr-2 text-mist-500">
                            {d.before || '—'}
                          </td>
                          <td data-label={tr('After', 'পরে')} className="py-1.5 text-glow-300">
                            {d.after || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
