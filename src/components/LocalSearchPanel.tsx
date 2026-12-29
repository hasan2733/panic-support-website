/**
 * Encrypted on-device search panel (#386).
 *
 * Builds an in-memory inverted index over already-decrypted journal/CBT/quick
 * notes, faith notes, reflections, episodes, and local daily check-in notes.
 * Queries and index are NEVER written to storage, synced, or exported.
 * Respects PIN lock (`PIN_LOCK_EVENT`) and scope changes immediately.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { useLanguage } from '../i18n/LanguageContext';
import { readLocalCheckIns } from '../lib/checkinStorage';
import type { DailyCheckIn } from '../lib/checkin';
import { DATA_SCOPE_CHANGED_EVENT } from '../lib/dataStores';
import { PIN_LOCK_EVENT } from '../lib/pinLock';
import {
  buildLocalSearchIndex,
  checkInsToSearchDocs,
  episodesToSearchDocs,
  faithNotesToSearchDocs,
  isSearchBlockedByPin,
  queryLocalSearch,
  reflectionsToSearchDocs,
  thoughtRecordsToSearchDocs,
  type SearchSource,
} from '../lib/localSearch';
import type {
  Episode,
  FaithNote,
  Reflection,
  ThoughtRecord,
  WithId,
} from '../types';
import { Card, Field, GhostButton, fmtDateTime } from './ui';

type FilterId = 'all' | 'notes' | 'faith' | 'episodes' | 'checkins';

const FILTER_SOURCES: Record<FilterId, readonly SearchSource[] | undefined> = {
  all: undefined,
  notes: ['journal', 'quick', 'reflection'],
  faith: ['faith'],
  episodes: ['episode'],
  checkins: ['checkin'],
};

const SOURCE_LABELS: Record<SearchSource, [string, string]> = {
  journal: ['CBT note', 'CBT নোট'],
  quick: ['Quick note', 'দ্রুত নোট'],
  faith: ['Faith note', 'বিশ্বাসের নোট'],
  reflection: ['Reflection', 'প্রতিফলন'],
  episode: ['Episode', 'এপিসোড'],
  checkin: ['Check-in', 'চেক-ইন'],
};

export default function LocalSearchPanel({
  thoughtRecords,
}: {
  thoughtRecords: readonly WithId<ThoughtRecord>[];
}) {
  const { user } = useAuth();
  const { tr } = useLanguage();
  const uid = user?.uid ?? null;

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');
  const [pinLocked, setPinLocked] = useState(() => isSearchBlockedByPin());
  const [checkIns, setCheckIns] = useState<DailyCheckIn[]>([]);

  // Signed-in collections (returns empty immediately when uid is null).
  const { items: faithItems } = useCollection<FaithNote>(uid, 'faithNotes');
  const { items: reflectionItems } = useCollection<Reflection>(
    uid,
    'reflections',
  );
  const { items: episodeItems } = useCollection<Episode>(uid, 'episodes');

  // React immediately to PIN lock events and account/guest scope switches.
  useEffect(() => {
    const syncLock = () => {
      const locked = isSearchBlockedByPin();
      setPinLocked(locked);
      if (locked) {
        setQuery('');
        setCheckIns([]);
      }
    };
    const onScopeChange = () => {
      setQuery('');
      setCheckIns([]);
      setPinLocked(isSearchBlockedByPin());
    };
    window.addEventListener(PIN_LOCK_EVENT, syncLock);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, onScopeChange);
    return () => {
      window.removeEventListener(PIN_LOCK_EVENT, syncLock);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, onScopeChange);
    };
  }, []);

  // Load decrypted AES-GCM local check-ins (guest & signed-in) only when unlocked.
  useEffect(() => {
    if (pinLocked) {
      setCheckIns([]);
      return;
    }
    let active = true;
    void readLocalCheckIns(uid)
      .then((rows) => {
        if (active) setCheckIns(rows);
      })
      .catch(() => {
        if (active) setCheckIns([]);
      });
    return () => {
      active = false;
    };
  }, [uid, pinLocked]);

  const docs = useMemo(() => {
    if (pinLocked) return [];
    return [
      ...thoughtRecordsToSearchDocs(thoughtRecords),
      ...faithNotesToSearchDocs(faithItems),
      ...reflectionsToSearchDocs(reflectionItems),
      ...episodesToSearchDocs(episodeItems),
      ...checkInsToSearchDocs(checkIns),
    ];
  }, [pinLocked, thoughtRecords, faithItems, reflectionItems, episodeItems, checkIns]);

  const index = useMemo(() => buildLocalSearchIndex(docs), [docs]);

  const results = useMemo(() => {
    if (pinLocked || !query.trim()) return [];
    return queryLocalSearch(index, query, {
      sources: FILTER_SOURCES[filter],
      limit: 20,
      locked: pinLocked,
    });
  }, [index, query, filter, pinLocked]);

  if (pinLocked) {
    return (
      <Card className="mb-4">
        <p role="status" className="text-sm text-mist-500">
          {tr(
            'Search is paused while PIN lock is active.',
            'পিন লক চালু থাকায় খোঁজা বন্ধ আছে।',
          )}
        </p>
      </Card>
    );
  }

  return (
    <Card className="mb-4">
      <div className="space-y-3">
        <Field
          label={tr(
            'Search across journal, notes & episodes',
            'জার্নাল, নোট ও এপিসোডে খুঁজুন',
          )}
          className="!mb-0"
        >
          <div className="flex gap-2">
            <input
              type="text"
              role="searchbox"
              inputMode="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('');
              }}
              placeholder={tr(
                'English, বাংলা, or Roman Bangla (e.g. bhoy, ghum)…',
                'ইংরেজি, বাংলা বা রোমান বাংলা (যেমন: bhoy, ghum)…',
              )}
              enterKeyHint="search"
              className="min-w-0 flex-1"
            />
            {query && (
              <GhostButton onClick={() => setQuery('')}>
                {tr('Clear', 'মুছুন')}
              </GhostButton>
            )}
          </div>
        </Field>

        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={tr('Filter search by source', 'উৎস অনুযায়ী খোঁজা ছাঁকুন')}
        >
          {(
            [
              { id: 'all', label: ['All', 'সব'] },
              { id: 'notes', label: ['Notes', 'নোট'] },
              { id: 'faith', label: ['Faith', 'বিশ্বাস'] },
              { id: 'episodes', label: ['Episodes', 'এপিসোড'] },
              { id: 'checkins', label: ['Check-ins', 'চেক-ইন'] },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              className={`min-h-11 rounded-full border px-3 text-xs font-medium ${
                filter === f.id
                  ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                  : 'border-night-700 text-mist-500 hover:text-mist-100'
              }`}
            >
              {tr(f.label[0], f.label[1])}
            </button>
          ))}
        </div>

        <p className="text-xs text-mist-600">
          {tr(
            'Searches on this device only. Queries and the index are never saved, synced, or exported.',
            'শুধু এই ডিভাইসে খোঁজা হয়। খোঁজার শব্দ বা সূচক কখনো সংরক্ষিত, সিঙ্ক বা এক্সপোর্ট হয় না।',
          )}
        </p>

        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {query.trim()
            ? tr(
                results.length === 1
                  ? '1 matching entry.'
                  : `${results.length} matching entries.`,
                `${results.length}টি মিলে যাওয়া এন্ট্রি।`,
              )
            : ''}
        </p>

        {query.trim().length > 0 && (
          <div
            className="space-y-2 pt-1"
            role="region"
            aria-label={tr('Search results', 'খোঁজার ফলাফল')}
          >
            {results.length === 0 ? (
              <p className="text-sm text-mist-500">
                {docs.length === 0
                  ? tr(
                      'No saved entries on this device to search yet.',
                      'খোঁজার মতো কোনো সংরক্ষিত এন্ট্রি এখনো নেই।',
                    )
                  : tr(
                      'No matching entries found. Try another word or spelling.',
                      'কোনো মিল পাওয়া যায়নি। অন্য শব্দ বা বানান চেষ্টা করুন।',
                    )}
              </p>
            ) : (
              <ul className="space-y-2">
                {results.map((r) => (
                  <li
                    key={r.doc.id}
                    className="rounded-2xl border border-night-700/70 bg-night-900/40 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mist-500">
                      <span className="font-semibold text-glow-300">
                        {tr(
                          SOURCE_LABELS[r.doc.source][0],
                          SOURCE_LABELS[r.doc.source][1],
                        )}
                      </span>
                      {r.doc.createdAt > 0 && (
                        <span>{fmtDateTime(r.doc.createdAt)}</span>
                      )}
                    </div>
                    <p className="mt-1 break-words text-sm font-medium text-mist-100">
                      {r.doc.title}
                    </p>
                    <p className="mt-0.5 break-words text-xs leading-relaxed text-mist-300">
                      {r.snippetParts.map((part, idx) =>
                        part.match ? (
                          <mark
                            key={idx}
                            className="rounded bg-glow-500/25 px-0.5 font-semibold text-mist-50"
                          >
                            {part.text}
                          </mark>
                        ) : (
                          <span key={idx}>{part.text}</span>
                        ),
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
