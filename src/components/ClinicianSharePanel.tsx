/**
 * Clinician share packet builder (#387).
 *
 * Lets guest or signed-in users build an encrypted, expiring packet from
 * explicitly consented sections only (`checkIns`, `episodes`, `routine`).
 * Key stays strictly in the URL `#share=...&k=...` fragment / QR — never
 * sent to or stored on any server. Revoking blocks reopening on this device
 * immediately (honest disclosure: cannot remotely erase copies elsewhere).
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { readLocalCheckIns } from '../lib/checkinStorage';
import { readRoutineItems } from '../lib/routine';
import { useCollection } from '../hooks/useCollection';
import {
  createSharePacket,
  listSharePacketMeta,
  revokeSharePacket,
  recordSharePacketMeta,
  type CreatedSharePacket,
  type ShareExpiryOption,
  type SharePacketData,
  type SharePacketMeta,
  type ShareSectionId,
} from '../lib/sharePacket';
import { encodeQrMatrix, qrSvgPath } from '../lib/qrSvg';
import { copySensitiveText } from '../lib/sensitiveClipboard';
import { isConsentGranted } from '../lib/consent';
import type { Episode } from '../types';
import { Card, GhostButton, PrimaryButton, fmtDateTime } from './ui';

function localDateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function ClinicianSharePanel() {
  const { user } = useAuth();
  const { tr, language } = useLanguage();
  const uid = user?.uid ?? null;

  const [selected, setSelected] = useState<Record<ShareSectionId, boolean>>({
    checkIns: true,
    episodes: Boolean(uid),
    routine: true,
  });
  const [rangeDays, setRangeDays] = useState<7 | 30 | 90>(30);
  const [expiresIn, setExpiresIn] = useState<ShareExpiryOption>('24h');
  const [consentChecked, setConsentChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [created, setCreated] = useState<CreatedSharePacket | null>(null);
  const [history, setHistory] = useState<SharePacketMeta[]>(() =>
    listSharePacketMeta(uid),
  );
  const [previewCounts, setPreviewCounts] = useState({
    checkIns: 0,
    routine: 0,
  });
  const [sourceData, setSourceData] = useState<{
    checkIns: NonNullable<SharePacketData['checkIns']>;
    routine: NonNullable<SharePacketData['routine']>;
  }>({ checkIns: [], routine: [] });

  const { items: episodeItems } = useCollection<Episode>(uid, 'episodes');

  const { rangeStart, rangeEnd } = useMemo(() => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (rangeDays - 1));
    return { rangeStart: localDateKey(start), rangeEnd: localDateKey(end) };
  }, [rangeDays]);

  useEffect(() => {
    setHistory(listSharePacketMeta(uid));
    let active = true;
    void readLocalCheckIns(uid)
      .then((rows) => {
        if (!active) return;
        const inRange = rows
          .filter((r) => r.date >= rangeStart && r.date <= rangeEnd)
          .map((r) => ({
            date: r.date,
            mood: r.mood,
            anxietyAvg: r.anxietyAvg,
            sleepHours: r.sleepHours,
            ...(r.note?.trim() ? { note: r.note.trim() } : {}),
          }));
        const routineRows = readRoutineItems().map((item) => ({
          name: item.name,
          type: item.type,
          times: item.times,
          food: item.food,
          enabled: item.enabled,
        }));
        setSourceData({ checkIns: inRange, routine: routineRows });
        setPreviewCounts({ checkIns: inRange.length, routine: routineRows.length });
      })
      .catch(() => {
        if (active) {
          setSourceData({ checkIns: [], routine: [] });
          setPreviewCounts({ checkIns: 0, routine: 0 });
        }
      });
    return () => {
      active = false;
    };
  }, [uid, rangeStart, rangeEnd]);

  const filteredEpisodes = useMemo(() => {
    if (!uid) return [];
    return episodeItems
      .map((e) => {
        const d = localDateKey(new Date(e.createdAt));
        return { e, d };
      })
      .filter(({ d }) => d >= rangeStart && d <= rangeEnd)
      .map(({ e, d }) => ({
        date: d,
        classification: e.classification,
        intensity: e.intensity,
        symptoms: e.symptoms,
        context: e.context,
        afterwards: e.afterwards,
        minutesToNormal: e.minutesToNormal,
      }));
  }, [uid, episodeItems, rangeStart, rangeEnd]);

  const chosenSections = (
    ['checkIns', 'episodes', 'routine'] as ShareSectionId[]
  ).filter((id) => selected[id] && (id !== 'episodes' || Boolean(uid)));

  const qrData = useMemo(() => {
    if (!created) return null;
    const matrix = encodeQrMatrix(created.shareUrl);
    return matrix ? qrSvgPath(matrix) : null;
  }, [created]);

  const generate = async () => {
    setError('');
    setCopied(false);
    if (chosenSections.length === 0) {
      setError(
        tr(
          'Select at least one section to share.',
          'শেয়ার করতে অন্তত একটি অংশ নির্বাচন করুন।',
        ),
      );
      return;
    }
    // F24: share links are off by default in the Privacy Center;
    // this per-packet consent is in addition to that switch.
    if (!isConsentGranted('share-links', uid)) {
      setError(
        tr(
          'Share links are off in Settings → Privacy Center. Turn them on there first, then create the packet.',
          'সেটিংস → গোপনীয়তা কেন্দ্রে শেয়ার লিংক বন্ধ আছে। আগে সেখানে চালু করুন, তারপর প্যাকেট তৈরি করুন।',
        ),
      );
      return;
    }
    if (!consentChecked) {
      setError(
        tr(
          'Please confirm the consent summary before creating a share packet.',
          'শেয়ার প্যাকেট তৈরি করার আগে সম্মতি বিবরণ নিশ্চিত করুন।',
        ),
      );
      return;
    }
    setBusy(true);
    try {
      const packet = await createSharePacket({
        sections: chosenSections,
        data: {
          checkIns: sourceData.checkIns,
          episodes: filteredEpisodes,
          routine: sourceData.routine,
        },
        rangeStart,
        rangeEnd,
        lang: language,
        expiresIn,
      });
      recordSharePacketMeta(packet.meta, uid);
      setHistory(listSharePacketMeta(uid));
      setCreated(packet);
    } catch {
      setError(
        tr(
          'Could not encrypt the packet in this browser.',
          'এই ব্রাউজারে প্যাকেট এনক্রিপ্ট করা যায়নি।',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const downloadFile = () => {
    if (!created) return;
    const blob = new Blob([JSON.stringify(created.envelope, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clinician-share-${created.meta.rangeEnd}.psw-share.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyLink = async () => {
    if (!created) return;
    setCopied(false);
    try {
      // Bearer link: auto-clear the clipboard in 60s if it still
      // holds this URL (#511). Copy failure handling is unchanged.
      await copySensitiveText(created.shareUrl);
      setCopied(true);
      setError('');
    } catch {
      setCopied(false);
      setError(
        tr(
          'Could not copy automatically. You can download the encrypted file instead.',
          'স্বয়ংক্রিয়ভাবে কপি করা যায়নি। এর বদলে এনক্রিপ্টেড ফাইলটি ডাউনলোড করতে পারেন।',
        ),
      );
    }
  };

  const handleRevoke = (id: string) => {
    revokeSharePacket(id, uid);
    setHistory(listSharePacketMeta(uid));
    if (created?.meta.id === id) setCreated(null);
  };

  const toggle = (id: ShareSectionId) =>
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <Card>
      <h3 className="font-display text-lg font-semibold text-mist-100">
        {tr('Expiring clinician share packet', 'মেয়াদযুক্ত চিকিৎসক শেয়ার প্যাকেট')}
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-mist-400">
        {tr(
          'Create an encrypted, read-only summary to show a doctor or counsellor. The encryption key stays in the link fragment / QR only — never sent to or stored on a server.',
          'চিকিৎসক বা কাউন্সেলরকে দেখাতে এনক্রিপ্টেড, শুধু-পড়ার সংক্ষেপ তৈরি করুন। ডিক্রিপশন কী শুধু লিংকের `#` অংশে / QR-এ থাকে — কোনো সার্ভারে পাঠানো বা রাখা হয় না।',
        )}
      </p>
      {!uid && (
        <p className="mt-2 text-xs text-mist-500">
          {tr(
            'Guest mode: builds packets from device-local check-ins and routine reminders only. Sign in to include synced episodes.',
            'অতিথি মোড: শুধু এই ডিভাইসের চেক-ইন ও রুটিন রিমাইন্ডার থেকে প্যাকেট তৈরি হবে। এপিসোড যুক্ত করতে সাইন ইন করুন।',
          )}
        </p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-mist-500">
            {tr('Include sections', 'যে অংশগুলো থাকবে')}
          </p>
          <label className="flex min-h-10 items-center gap-2 text-sm text-mist-100">
            <input
              type="checkbox"
              checked={selected.checkIns}
              onChange={() => toggle('checkIns')}
            />
            {tr(
              `Daily check-ins (${previewCounts.checkIns})`,
              `দৈনিক চেক-ইন (${previewCounts.checkIns})`,
            )}
          </label>
          <label className="flex min-h-10 items-center gap-2 text-sm text-mist-100">
            <input
              type="checkbox"
              checked={selected.episodes && Boolean(uid)}
              disabled={!uid}
              onChange={() => toggle('episodes')}
            />
            {uid
              ? tr(
                  `Episodes (${filteredEpisodes.length})`,
                  `এপিসোড (${filteredEpisodes.length})`,
                )
              : tr('Episodes (sign in required)', 'এপিসোড (সাইন ইন প্রয়োজন)')}
          </label>
          <label className="flex min-h-10 items-center gap-2 text-sm text-mist-100">
            <input
              type="checkbox"
              checked={selected.routine}
              onChange={() => toggle('routine')}
            />
            {tr(
              `Medicine & routine (${previewCounts.routine})`,
              `ওষুধ ও রুটিন (${previewCounts.routine})`,
            )}
          </label>
        </div>

        <div className="space-y-3">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-mist-500">
              {tr('Date range', 'তারিখের পরিসর')}
            </p>
            <div className="flex gap-2">
              {([7, 30, 90] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setRangeDays(days)}
                  aria-pressed={rangeDays === days}
                  className={`min-h-10 rounded-full border px-3 text-xs font-medium ${
                    rangeDays === days
                      ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                      : 'border-night-700 text-mist-400'
                  }`}
                >
                  {tr(`${days}d`, `${days} দিন`)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-mist-500">
              {tr('Expires after', 'মেয়াদ')}
            </p>
            <div className="flex gap-2">
              {(['1h', '24h', '7d'] as ShareExpiryOption[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setExpiresIn(opt)}
                  aria-pressed={expiresIn === opt}
                  className={`min-h-10 rounded-full border px-3 text-xs font-medium ${
                    expiresIn === opt
                      ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                      : 'border-night-700 text-mist-400'
                  }`}
                >
                  {opt === '1h'
                    ? tr('1 hour', '১ ঘণ্টা')
                    : opt === '24h'
                      ? tr('24 hours', '২৪ ঘণ্টা')
                      : tr('7 days', '৭ দিন')}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Explicit EN/BN consent screen */}
      <div className="mt-4 rounded-2xl border border-night-700/80 bg-night-900/40 p-3 text-xs leading-relaxed text-mist-300">
        <p className="font-semibold text-mist-100">
          {tr('Consent summary', 'সম্মতি বিবরণ')}
        </p>
        <p className="mt-1">
          {tr(
            `Included (${rangeStart} → ${rangeEnd}): ${chosenSections.join(', ') || 'none'}. Excluded: chat messages, email, account ID, safety plan, and any unchecked section.`,
            `অন্তর্ভুক্ত (${rangeStart} → ${rangeEnd}): ${chosenSections.join(', ') || 'কোনোটিই নয়'}। বাদ দেওয়া হয়েছে: চ্যাট বার্তা, ইমেইল, অ্যাকাউন্ট আইডি, সেফটি প্ল্যান ও অনির্বাচিত অংশ।`,
          )}
        </p>
        <p className="mt-1 text-mist-500">
          {tr(
            'Limit: because no server stores packets, revoking blocks reopening immediately on this device only and cannot remotely erase a copy already opened elsewhere. Expiry is enforced inside the encrypted packet.',
            'সীমাবদ্ধতা: কোনো সার্ভারে প্যাকেট রাখা হয় না বলে বাতিল করলে এই ডিভাইসে সঙ্গে সঙ্গে বন্ধ হবে, তবে অন্য ডিভাইসে খোলা কপি দূর থেকে মুছে ফেলা সম্ভব নয়। মেয়াদ এনক্রিপ্টেড প্যাকেটের ভেতরেই যাচাই হয়।',
          )}
        </p>
        <label className="mt-2 flex min-h-10 items-start gap-2 text-mist-100">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-1"
          />
          <span>
            {tr(
              'I understand what will be included and want to generate this encrypted share packet.',
              'কী কী যুক্ত হবে তা বুঝেছি এবং এই এনক্রিপ্টেড শেয়ার প্যাকেট তৈরি করতে চাই।',
            )}
          </span>
        </label>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-xs text-rosesoft-300">
          {error}
        </p>
      )}

      <div className="mt-4">
        <PrimaryButton onClick={() => void generate()} disabled={busy}>
          {busy
            ? tr('Encrypting…', 'এনক্রিপ্ট হচ্ছে…')
            : tr('Create encrypted packet', 'এনক্রিপ্টেড প্যাকেট তৈরি করুন')}
        </PrimaryButton>
      </div>

      {created && (
        <div className="mt-5 space-y-3 rounded-2xl border border-glow-400/30 bg-night-900/50 p-4">
          <p role="status" className="text-sm font-semibold text-mist-100">
            {tr('Encrypted packet ready', 'এনক্রিপ্টেড প্যাকেট প্রস্তুত')}
          </p>
          <p className="text-xs text-mist-400">
            {tr(
              `Expires: ${fmtDateTime(created.meta.expiresAt)}`,
              `মেয়াদ শেষ: ${fmtDateTime(created.meta.expiresAt)}`,
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => void copyLink()}>
              {copied
                ? tr('Link copied', 'লিংক কপি হয়েছে')
                : tr('Copy share link', 'শেয়ার লিংক কপি করুন')}
            </GhostButton>
            {copied && (
              <p role="status" className="sr-only">
                {tr('Link copied', 'লিংক কপি হয়েছে')}
              </p>
            )}
            <GhostButton onClick={downloadFile}>
              {tr('Download encrypted file', 'এনক্রিপ্টেড ফাইল ডাউনলোড')}
            </GhostButton>
            <GhostButton onClick={() => handleRevoke(created.meta.id)}>
              {tr('Revoke on this device', 'এই ডিভাইসে বাতিল করুন')}
            </GhostButton>
          </div>
          {copied && (
            <p role="status" className="text-xs leading-relaxed text-mist-400">
              {tr(
                'Link copied — for your safety, the clipboard clears in 60 seconds if it still holds this link. Paste it before then.',
                'লিংক কপি হয়েছে — আপনার নিরাপত্তার জন্য, ক্লিপবোর্ডে এই লিংকটিই থাকলে ৬০ সেকেন্ডে তা মুছে যাবে। তার আগেই বসিয়ে দিন।',
              )}
            </p>
          )}
          <p className="break-all font-mono text-xs text-mist-500">
            {tr('Key (kept in URL # fragment only): ', 'কী (শুধু URL # অংশে থাকে): ')}
            {created.keyBase64Url}
          </p>
          {qrData ? (
            <div className="inline-block rounded-xl bg-white p-3">
              <svg
                viewBox={qrData.viewBox}
                role="img"
                aria-label={tr(
                  'QR code containing the encrypted share link',
                  'এনক্রিপ্টেড শেয়ার লিংকের QR কোড',
                )}
                className="h-44 w-44"
              >
                <rect width={qrData.size} height={qrData.size} fill="#ffffff" />
                <path d={qrData.d} fill="#0f172a" />
              </svg>
            </div>
          ) : (
            <p className="text-xs text-mist-500">
              {tr(
                'Packet is too large for a single QR code — share the link or encrypted file instead.',
                'প্যাকেটটি একটি QR কোডের জন্য বড় — পরিবর্তে লিংক বা এনক্রিপ্টেড ফাইল শেয়ার করুন।',
              )}
            </p>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-5 border-t border-night-700/70 pt-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-mist-500">
            {tr('Recent packets on this device', 'এই ডিভাইসের সাম্প্রতিক প্যাকেট')}
          </p>
          <ul className="space-y-2">
            {history.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-night-700/70 px-3 py-2 text-xs text-mist-300"
              >
                <span>
                  {m.rangeStart} → {m.rangeEnd} · {m.sections.join(', ')} ·{' '}
                  {m.revoked
                    ? tr('Revoked', 'বাতিলকৃত')
                    : Date.now() >= m.expiresAt
                      ? tr('Expired', 'মেয়াদোত্তীর্ণ')
                      : tr('Active', 'সক্রিয়')}
                </span>
                {!m.revoked && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(m.id)}
                    className="min-h-8 text-xs font-medium text-rosesoft-300 underline"
                  >
                    {tr('Revoke', 'বাতিল')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
