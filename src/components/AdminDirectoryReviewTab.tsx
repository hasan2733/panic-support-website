/**
 * Hospital & helpline provenance overview, staleness detector, OSM-vs-verified
 * diff tool, and human review queue (#383).
 *
 * Verified numbers are NEVER auto-overwritten by OSM values.
 * 999 remains first and unchanged everywhere.
 */
import { useMemo, useState } from 'react';
import { PREDEFINED_HELPLINES } from '../data/helplines';
import { useLanguage } from '../i18n/LanguageContext';
import { AUDIT_FIELD_LABELS } from '../lib/adminAudit';
import {
  DIRECTORY_STALE_AFTER_DAYS,
  VALID_VERIFICATION_METHODS,
  buildReviewKey,
  buildVerifiedCatalog,
  computeDirectoryDiff,
  type VerifiedDirectoryRecord,
} from '../lib/directoryProvenance';
import { VERIFIED_DIRECTORY } from '../lib/hospitals';
import type {
  DirectoryReviewEntry,
  DirectorySnapshot,
  VerificationMethod,
} from '../types';
import { Card, EmptyState, Field, GhostButton, PrimaryButton, fmtDate } from './ui';
import { IconCheck } from './icons';

export function AdminDirectoryReviewTab({
  reviews,
  busy,
  error,
  status,
  onCreateReview,
  onResolveReview,
}: {
  reviews: DirectoryReviewEntry[];
  busy: boolean;
  error: string;
  status: string;
  onCreateReview: (draft: {
    id: string;
    entryKind: VerifiedDirectoryRecord['entryKind'];
    entryId: string;
    entryLabel: string;
    reason: 'stale' | 'osm-diff' | 'manual-flag';
    verifiedSnapshot: DirectorySnapshot;
    proposedSnapshot: DirectorySnapshot;
    note?: string;
  }) => Promise<void>;
  onResolveReview: (
    reviewId: string,
    decision: 'approved' | 'rejected',
    note: string,
  ) => Promise<void>;
}) {
  const { language, tr } = useLanguage();
  const [filter, setFilter] = useState<'all' | 'stale'>('all');
  const [selectedKey, setSelectedKey] = useState<string>('helpline:bd-999');
  const [osmName, setOsmName] = useState('');
  const [osmPhone, setOsmPhone] = useState('');
  const [osmSourceUrl, setOsmSourceUrl] = useState('');
  const [reviewNoteDraft, setReviewNoteDraft] = useState('');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [proposedMethod, setProposedMethod] =
    useState<VerificationMethod>('official-website');

  const catalog = useMemo(
    () => buildVerifiedCatalog(PREDEFINED_HELPLINES, VERIFIED_DIRECTORY),
    [],
  );
  const staleCount = useMemo(
    () => catalog.filter((r) => r.stale).length,
    [catalog],
  );
  const pendingReviews = useMemo(
    () => reviews.filter((r) => r.status === 'pending'),
    [reviews],
  );

  const visibleCatalog = filter === 'stale' ? catalog.filter((r) => r.stale) : catalog;
  const selectedRecord =
    catalog.find((r) => `${r.entryKind}:${r.entryId}` === selectedKey) ?? catalog[0];

  const previewDiff = useMemo(() => {
    if (!selectedRecord) return [];
    const candidate: Partial<DirectorySnapshot> = {};
    if (osmName.trim()) candidate.name = osmName.trim();
    if (osmPhone.trim()) candidate.phone = osmPhone.trim();
    if (osmSourceUrl.trim()) candidate.sourceUrl = osmSourceUrl.trim();
    return computeDirectoryDiff(selectedRecord, candidate);
  }, [osmName, osmPhone, osmSourceUrl, selectedRecord]);

  const queueStaleReview = async (record: VerifiedDirectoryRecord) => {
    const today = new Date().toISOString().slice(0, 10);
    await onCreateReview({
      id: buildReviewKey(record.entryKind, record.entryId, 'stale'),
      entryKind: record.entryKind,
      entryId: record.entryId,
      entryLabel: record.name,
      reason: 'stale',
      verifiedSnapshot: {
        name: record.name,
        phone: record.phone,
        sourceName: record.sourceName,
        sourceUrl: record.sourceUrl,
        verifiedOn: record.verifiedOn,
        verifiedBy: record.verifiedBy,
        verificationMethod: record.verificationMethod,
      },
      proposedSnapshot: {
        name: record.name,
        phone: record.phone,
        sourceName: record.sourceName,
        sourceUrl: record.sourceUrl,
        verifiedOn: today,
        verifiedBy: 'maintainer-manual-check',
        verificationMethod: record.verificationMethod,
      },
      note: 'Queued for periodic re-verification',
    });
  };

  const queueOsmDiff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    const today = new Date().toISOString().slice(0, 10);
    await onCreateReview({
      id: `${buildReviewKey(selectedRecord.entryKind, selectedRecord.entryId, 'osm-diff')}-${Date.now()}`,
      entryKind: selectedRecord.entryKind,
      entryId: selectedRecord.entryId,
      entryLabel: selectedRecord.name,
      reason: 'osm-diff',
      verifiedSnapshot: {
        name: selectedRecord.name,
        phone: selectedRecord.phone,
        sourceName: selectedRecord.sourceName,
        sourceUrl: selectedRecord.sourceUrl,
        verifiedOn: selectedRecord.verifiedOn,
        verifiedBy: selectedRecord.verifiedBy,
        verificationMethod: selectedRecord.verificationMethod,
      },
      proposedSnapshot: {
        name: osmName.trim() || selectedRecord.name,
        phone: osmPhone.trim() || selectedRecord.phone,
        sourceName: 'OpenStreetMap comparison (human review required)',
        sourceUrl: osmSourceUrl.trim() || selectedRecord.sourceUrl,
        verifiedOn: today,
        verifiedBy: 'maintainer-manual-check',
        verificationMethod: proposedMethod,
      },
      note: reviewNoteDraft.trim(),
    });
    setOsmName('');
    setOsmPhone('');
    setOsmSourceUrl('');
    setReviewNoteDraft('');
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs text-mist-500">
            {tr('Verified entries', 'যাচাইকৃত এন্ট্রি')}
          </p>
          <p className="mt-1 font-display text-3xl text-mist-50">{catalog.length}</p>
          <p className="mt-1 text-[11px] text-glow-300">
            {tr('999 stays first and unchanged', '999 সর্বদা প্রথমে ও অপরিবর্তিত')}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-mist-500">
            {tr(
              `Stale (>${DIRECTORY_STALE_AFTER_DAYS}d)`,
              `পুরনো (>${DIRECTORY_STALE_AFTER_DAYS} দিন)`,
            )}
          </p>
          <p className="mt-1 font-display text-3xl text-mist-50">{staleCount}</p>
          <p className="mt-1 text-[11px] text-mist-400">
            {tr('Flagged for human check', 'মানব যাচাইয়ের জন্য চিহ্নিত')}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-mist-500">
            {tr('Pending review queue', 'অপেক্ষমাণ যাচাই সারি')}
          </p>
          <p className="mt-1 font-display text-3xl text-mist-50">
            {pendingReviews.length}
          </p>
          <p className="mt-1 text-[11px] text-mist-400">
            {tr('Never auto-overwritten', 'কখনো স্বয়ংক্রিয়ভাবে বদলানো হয় না')}
          </p>
        </Card>
      </div>

      {error && (
        <p role="alert" className="text-sm text-rosesoft-300">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="text-sm text-glow-300">
          {status}
        </p>
      )}

      {/* OSM vs Verified Diff Tool */}
      <Card>
        <h3 className="font-display text-lg text-mist-50">
          {tr('Compare OSM vs verified entry', 'OSM ও যাচাইকৃত তথ্যের তুলনা')}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-mist-500">
          {tr(
            'Side-by-side comparison with BD phone normalization. Submitting queues a human review — verified numbers are never overwritten automatically.',
            'বাংলাদেশের ফোন নম্বর ফরম্যাট মিলিয়ে পাশাপাশি তুলনা। জমা দিলে তা মানব যাচাই সারিতে যুক্ত হবে — যাচাইকৃত নম্বর কখনো স্বয়ংক্রিয়ভাবে বদলাবে না।',
          )}
        </p>
        <form onSubmit={queueOsmDiff} className="mt-3 space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field label={tr('Verified directory entry', 'যাচাইকৃত এন্ট্রি')}>
              <select
                value={selectedKey}
                onChange={(e) => setSelectedKey(e.target.value)}
                aria-label={tr('Select directory entry', 'ডিরেক্টরি এন্ট্রি বাছাই করুন')}
              >
                {catalog.map((r) => (
                  <option key={`${r.entryKind}:${r.entryId}`} value={`${r.entryKind}:${r.entryId}`}>
                    [{r.entryKind}] {r.name} ({r.phone || 'no phone'})
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr('Verification method', 'যাচাইয়ের পদ্ধতি')}>
              <select
                value={proposedMethod}
                onChange={(e) => setProposedMethod(e.target.value as VerificationMethod)}
              >
                {VALID_VERIFICATION_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr('OSM / proposed name', 'OSM / প্রস্তাবিত নাম')}>
              <input
                value={osmName}
                onChange={(e) => setOsmName(e.target.value)}
                placeholder={selectedRecord?.name ?? ''}
              />
            </Field>
            <Field label={tr('OSM / proposed phone', 'OSM / প্রস্তাবিত ফোন')}>
              <input
                value={osmPhone}
                onChange={(e) => setOsmPhone(e.target.value)}
                placeholder={selectedRecord?.phone || 'e.g. +880-2-...'}
              />
            </Field>
            <Field label={tr('Source URL (https://...)', 'উৎসের লিংক (https://...)')}>
              <input
                value={osmSourceUrl}
                onChange={(e) => setOsmSourceUrl(e.target.value)}
                placeholder="https://..."
              />
            </Field>
            <Field label={tr('Reviewer note', 'যাচাইকারীর নোট')}>
              <input
                value={reviewNoteDraft}
                onChange={(e) => setReviewNoteDraft(e.target.value)}
                placeholder={tr('Optional context…', 'ঐচ্ছিক বিবরণ…')}
              />
            </Field>
          </div>

          {previewDiff.length > 0 && (
            <div className="rounded-xl border border-glow-400/25 bg-night-950/50 p-3 text-xs">
              <p className="mb-1.5 font-semibold text-glow-300">
                {tr('Detected differences (normalized BD phone)', 'শনাক্তকৃত পার্থক্য')}
              </p>
              <ul className="space-y-1">
                {previewDiff.map((d) => (
                  <li key={d.field} className="text-mist-300">
                    <span className="font-semibold">
                      {AUDIT_FIELD_LABELS[d.field]?.[language] ?? d.field}:
                    </span>{' '}
                    <span className="text-mist-500">{d.before || '—'}</span> →{' '}
                    <span className="text-glow-300">{d.after || '—'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <PrimaryButton type="submit" disabled={busy}>
            {tr('Queue diff for review', 'পার্থক্যটি যাচাই সারিতে পাঠান')}
          </PrimaryButton>
        </form>
      </Card>

      {/* Review Queue */}
      <div className="space-y-3">
        <h3 className="font-display text-lg text-mist-50">
          {tr(`Review queue (${reviews.length})`, `যাচাই সারি (${reviews.length})`)}
        </h3>
        {reviews.length === 0 ? (
          <Card>
            <EmptyState
              icon={<IconCheck className="h-5 w-5" />}
              title={tr('Review queue is empty', 'যাচাই সারি ফাঁকা')}
              body={tr(
                'Flag a stale entry or submit an OSM-vs-verified diff above for human approval.',
                'উপর থেকে কোনো পুরনো এন্ট্রি বা OSM পার্থক্য যাচাইয়ের জন্য পাঠান।',
              )}
            />
          </Card>
        ) : (
          reviews.map((rev) => (
            <Card key={rev.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-glow-400/35 bg-glow-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-glow-300">
                    {rev.entryKind} · {rev.reason}
                  </span>
                  <span className="rounded-full border border-night-700 px-2 py-0.5 text-[11px] text-mist-300">
                    {rev.status}
                  </span>
                </div>
                <span className="text-[11px] text-mist-500">
                  {rev.updatedAt ? fmtDate(rev.updatedAt) : '—'}
                </span>
              </div>
              <h4 className="mt-2 font-semibold text-mist-50">{rev.entryLabel}</h4>

              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-night-700/70 bg-night-950/45 p-2.5 text-xs">
                  <p className="font-semibold text-mist-400">
                    {tr('Verified directory', 'যাচাইকৃত তথ্য')}
                  </p>
                  <p className="mt-1 text-mist-100">{rev.verifiedSnapshot.name}</p>
                  <p className="text-mist-300">{rev.verifiedSnapshot.phone || '—'}</p>
                  <p className="mt-1 text-[11px] text-mist-500">
                    {rev.verifiedSnapshot.verifiedOn} · {rev.verifiedSnapshot.sourceName}
                  </p>
                </div>
                <div className="rounded-xl border border-glow-400/25 bg-night-950/45 p-2.5 text-xs">
                  <p className="font-semibold text-glow-300">
                    {tr('Proposed / OSM', 'প্রস্তাবিত / OSM')}
                  </p>
                  <p className="mt-1 text-mist-100">{rev.proposedSnapshot.name}</p>
                  <p className="text-mist-300">{rev.proposedSnapshot.phone || '—'}</p>
                  <p className="mt-1 text-[11px] text-mist-500">
                    {rev.proposedSnapshot.verifiedOn} · {rev.proposedSnapshot.sourceName}
                  </p>
                </div>
              </div>

              {rev.status === 'pending' && (
                <div className="mt-3 space-y-2 border-t border-night-700/70 pt-2.5">
                  <input
                    value={decisionNotes[rev.id] ?? ''}
                    onChange={(e) =>
                      setDecisionNotes((prev) => ({ ...prev, [rev.id]: e.target.value }))
                    }
                    placeholder={tr('Verification note (optional)…', 'যাচাইয়ের নোট (ঐচ্ছিক)…')}
                    aria-label={tr(`Review note for ${rev.entryLabel}`, `${rev.entryLabel}-এর নোট`)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <PrimaryButton
                      disabled={busy}
                      onClick={() =>
                        void onResolveReview(
                          rev.id,
                          'approved',
                          decisionNotes[rev.id] ?? '',
                        )
                      }
                    >
                      {tr('Approve & update provenance', 'অনুমোদন করুন')}
                    </PrimaryButton>
                    <GhostButton
                      disabled={busy}
                      onClick={() =>
                        void onResolveReview(
                          rev.id,
                          'rejected',
                          decisionNotes[rev.id] ?? '',
                        )
                      }
                    >
                      {tr('Reject (keep verified)', 'প্রত্যাখ্যান করুন')}
                    </GhostButton>
                  </div>
                </div>
              )}
              {rev.note && (
                <p className="mt-2 text-xs text-mist-400">
                  {tr('Note:', 'নোট:')} {rev.note}
                </p>
              )}
            </Card>
          ))
        )}
      </div>

      {/* Provenance Directory List */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg text-mist-50">
            {tr('Directory provenance', 'ডিরেক্টরি উৎস ও যাচাই')}
          </h3>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-10 rounded-full border px-3 text-xs font-medium ${
                filter === 'all'
                  ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                  : 'border-night-700 text-mist-400'
              }`}
            >
              {tr(`All (${catalog.length})`, `সব (${catalog.length})`)}
            </button>
            <button
              type="button"
              onClick={() => setFilter('stale')}
              className={`min-h-10 rounded-full border px-3 text-xs font-medium ${
                filter === 'stale'
                  ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                  : 'border-night-700 text-mist-400'
              }`}
            >
              {tr(`Stale (${staleCount})`, `পুরনো (${staleCount})`)}
            </button>
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          {visibleCatalog.map((record) => (
            <Card key={`${record.entryKind}:${record.entryId}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-night-700 px-2 py-0.5 text-[10px] uppercase text-mist-400">
                      {record.entryKind}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        record.stale
                          ? 'border border-rosesoft-300/40 bg-rosesoft-300/15 text-rosesoft-300'
                          : 'border border-glow-400/30 bg-glow-500/10 text-glow-300'
                      }`}
                    >
                      {record.stale
                        ? tr('Stale', 'পুরনো')
                        : tr('Fresh', 'হালনাগাদ')}
                    </span>
                  </div>
                  <p className="mt-1 font-semibold text-mist-50">{record.name}</p>
                  <p className="text-xs text-glow-300">{record.phone || '—'}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-mist-400">
                    {record.sourceName} · {record.verificationMethod} · {record.verifiedBy}
                  </p>
                  <p className="text-[11px] text-mist-500">
                    {tr(
                      `Last verified ${record.verifiedOn}`,
                      `সর্বশেষ যাচাই ${record.verifiedOn}`,
                    )}
                    {' · '}
                    <a
                      href={record.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-glow-300"
                    >
                      {tr('Source ↗', 'উৎস ↗')}
                    </a>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void queueStaleReview(record)}
                  className="min-h-10 shrink-0 rounded-xl border border-night-700 px-3 text-xs text-mist-200 hover:bg-night-850"
                >
                  {tr('Flag review', 'যাচাইয়ে পাঠান')}
                </button>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
