/**
 * Secret Owner Admin Console (`/admin` or `#/admin`).
 * Never linked from public navigation. Gated behind GitHub authentication
 * and matched against `firestore.rules` owner verification.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  SITE_CONTENT_SECTIONS,
  computeAdminOverview,
  isAuthorizedAdmin,
  isUnverifiedOwnerSession,
  sanitizeHttpUrl,
} from '../lib/admin';
import {
  deleteAdminUserSummary,
  deleteSiteContentItem,
  listAdminUsers,
  listSiteContent,
  saveSiteContentItem,
  syncOwnDirectorySummary,
} from '../lib/adminSync';
import type {
  AdminUserDirectoryEntry,
  SiteContentItem,
  SiteContentSection,
} from '../types';
import {
  Card,
  EmptyState,
  Field,
  GhostButton,
  PageHeader,
  PrimaryButton,
  Screen,
  SectionTitle,
  fmtDate,
} from './ui';
import { IconCheck, IconSearch } from './icons';

type AdminTab = 'overview' | 'users' | 'content';

export default function AdminConsole({ onExit }: { onExit: () => void }) {
  const {
    user,
    authError,
    signIn,
    signInWithGithub,
    signInWithGithubRedirect,
    sendVerificationEmail,
    reloadUser,
    logOut,
  } = useAuth();
  const authorized = isAuthorizedAdmin(user);

  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [showFirebaseLogin, setShowFirebaseLogin] = useState(false);
  const [fbEmail, setFbEmail] = useState('');
  const [fbPassword, setFbPassword] = useState('');
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  const [users, setUsers] = useState<AdminUserDirectoryEntry[]>([]);
  const [content, setContent] = useState<SiteContentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Users search & sort
  const [userSearch, setUserSearch] = useState('');
  const [userSort, setUserSort] = useState<'active' | 'joined' | 'practices'>('active');
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // Content filter + editor
  const [sectionFilter, setSectionFilter] = useState<SiteContentSection | 'all'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<number | undefined>(undefined);
  const [section, setSection] = useState<SiteContentSection>('practice');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [reference, setReference] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [published, setPublished] = useState(true);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveStatus, setSaveStatus] = useState('');
  const [confirmDeleteNoteId, setConfirmDeleteNoteId] = useState<string | null>(null);

  const fetchAdminData = useCallback(async () => {
    if (!authorized || !user) return;
    setLoading(true);
    setLoadError('');
    try {
      await syncOwnDirectorySummary(user, true);
      const [userList, contentList] = await Promise.all([
        listAdminUsers(),
        listSiteContent(false),
      ]);
      setUsers(userList);
      setContent(contentList);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Could not load admin data from Firestore. Ensure updated rules are deployed and your GitHub email is verified.',
      );
    } finally {
      setLoading(false);
    }
  }, [authorized, user]);

  useEffect(() => {
    void fetchAdminData();
  }, [fetchAdminData]);

  const handleGithubAuth = async () => {
    setAuthBusy(true);
    setAuthMsg('');
    setAuthSuccess('');
    try {
      await signInWithGithub();
    } catch (err) {
      setAuthMsg(err instanceof Error ? err.message : 'GitHub sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGithubRedirect = async () => {
    setAuthBusy(true);
    setAuthMsg('');
    setAuthSuccess('');
    try {
      await signInWithGithubRedirect();
    } catch (err) {
      setAuthMsg(err instanceof Error ? err.message : 'GitHub redirect sign-in failed.');
      setAuthBusy(false);
    }
  };

  const handleFirebaseSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbEmail.trim() || !fbPassword) {
      setAuthMsg('Enter your Firebase email and password.');
      return;
    }
    setAuthBusy(true);
    setAuthMsg('');
    setAuthSuccess('');
    try {
      await signIn(fbEmail.trim(), fbPassword);
      setFbPassword('');
    } catch (err) {
      setAuthMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendVerification = async () => {
    setAuthBusy(true);
    setAuthMsg('');
    setAuthSuccess('');
    try {
      await sendVerificationEmail();
      setAuthSuccess(
        'Verification link sent to your inbox. Open the link, then tap Check verification.',
      );
    } catch (err) {
      setAuthMsg(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRecheckVerification = async () => {
    setAuthBusy(true);
    setAuthMsg('');
    setAuthSuccess('');
    try {
      await reloadUser();
    } catch (err) {
      setAuthMsg(err instanceof Error ? err.message : 'Could not refresh status.');
    } finally {
      setAuthBusy(false);
    }
  };

  const resetEditor = () => {
    setEditingId(null);
    setEditingCreatedAt(undefined);
    setTitle('');
    setSubtitle('');
    setBody('');
    setReference('');
    setSourceUrl('');
    setPublished(true);
    setSaveError('');
  };

  const startEditNote = (item: SiteContentItem) => {
    setEditingId(item.id);
    setEditingCreatedAt(item.createdAt);
    setSection(item.section);
    setTitle(item.title);
    setSubtitle(item.subtitle);
    setBody(item.body);
    setReference(item.reference);
    setSourceUrl(item.sourceUrl);
    setPublished(item.published);
    setSaveError('');
    setSaveStatus('');
    setActiveTab('content');
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saveBusy) return;
    setSaveError('');
    setSaveStatus('');
    setSaveBusy(true);
    try {
      const saved = await saveSiteContentItem(user.uid, {
        id: editingId ?? undefined,
        createdAt: editingCreatedAt,
        section,
        title,
        subtitle,
        body,
        reference,
        sourceUrl,
        published,
      });
      setContent((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        const next = exists
          ? prev.map((p) => (p.id === saved.id ? saved : p))
          : [saved, ...prev];
        return next.sort((a, b) => b.updatedAt - a.updatedAt);
      });
      setSaveStatus(editingId ? 'Note updated live.' : 'Note added live.');
      resetEditor();
      window.setTimeout(() => setSaveStatus(''), 3000);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Could not save this note right now.',
      );
    } finally {
      setSaveBusy(false);
    }
  };

  const togglePublishNote = async (item: SiteContentItem) => {
    if (!user) return;
    setSaveError('');
    try {
      const updated = await saveSiteContentItem(user.uid, {
        ...item,
        published: !item.published,
      });
      setContent((prev) =>
        prev.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Could not update note visibility.',
      );
    }
  };

  const removeNote = async (id: string) => {
    setSaveError('');
    try {
      await deleteSiteContentItem(id);
      setContent((prev) => prev.filter((item) => item.id !== id));
      if (editingId === id) resetEditor();
      setConfirmDeleteNoteId(null);
      setSaveStatus('Note deleted.');
      window.setTimeout(() => setSaveStatus(''), 3000);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Could not delete this note.',
      );
    }
  };

  const removeUserEntry = async (uid: string) => {
    try {
      await deleteAdminUserSummary(uid);
      setUsers((prev) => prev.filter((u) => u.uid !== uid));
      setConfirmDeleteUid(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Could not remove user summary entry.',
      );
    }
  };

  const overview = useMemo(
    () => computeAdminOverview(users, content),
    [users, content],
  );

  const visibleUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const filtered = q
      ? users.filter((u) =>
          `${u.displayName} ${u.email} ${u.uid} ${u.provider}`
            .toLowerCase()
            .includes(q),
        )
      : users;
    return [...filtered].sort((a, b) => {
      if (userSort === 'joined') return b.createdAt - a.createdAt;
      if (userSort === 'practices') {
        return (b.stats?.practiceSessions ?? 0) - (a.stats?.practiceSessions ?? 0);
      }
      return b.lastActiveAt - a.lastActiveAt;
    });
  }, [userSearch, userSort, users]);

  const visibleContent = useMemo(
    () =>
      sectionFilter === 'all'
        ? content
        : content.filter((item) => item.section === sectionFilter),
    [content, sectionFilter],
  );

  /* ---------- Restricted Gate (Zero email flashed in UI) ---------- */
  if (!authorized) {
    const needsVerification = isUnverifiedOwnerSession(user);

    return (
      <div className="min-h-dvh flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <Card>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-glow-300">
              Restricted · Owner Console
            </p>
            <h1 className="mb-2 font-display text-2xl text-mist-50">
              Secret Admin Access
            </h1>
            <p className="mb-5 text-sm leading-relaxed text-mist-500">
              Sign in with your authorized GitHub or verified Firebase owner account
              to view statistics and update site notes.
            </p>

            {user && !needsVerification && (
              <div className="mb-4 rounded-2xl border border-rosesoft-300/30 bg-night-950/60 p-3 text-xs leading-relaxed text-rosesoft-300">
                <p className="font-semibold">Access denied for current session</p>
                <p className="mt-1 text-mist-300">
                  This session is not authorized for admin access. Sign in with your
                  authorized GitHub or verified Firebase owner account below.
                </p>
              </div>
            )}

            {needsVerification && (
              <div className="mb-4 rounded-2xl border border-glow-400/30 bg-night-950/60 p-3 text-xs leading-relaxed text-mist-200">
                <p className="font-semibold text-glow-300">
                  One quick security check remaining
                </p>
                <p className="mt-1 text-mist-300">
                  Your Firebase account email is not marked verified yet. Verify it
                  once via email (or sign in with GitHub) to unlock admin controls.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleSendVerification()}
                    className="rounded-xl border border-glow-400/40 bg-glow-500/15 px-3 py-1.5 text-xs font-semibold text-glow-300 hover:bg-glow-500/25"
                  >
                    Send verification link
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleRecheckVerification()}
                    className="rounded-xl border border-night-700 px-3 py-1.5 text-xs text-mist-200 hover:bg-white/5"
                  >
                    Check verification
                  </button>
                </div>
              </div>
            )}

            {(authMsg || authError) && (
              <p role="alert" className="mb-4 text-xs leading-relaxed text-rosesoft-300">
                {authMsg || authError}
              </p>
            )}
            {authSuccess && (
              <p role="status" className="mb-4 text-xs leading-relaxed text-glow-300">
                {authSuccess}
              </p>
            )}

            <div className="space-y-2.5">
              <PrimaryButton
                onClick={() => void handleGithubAuth()}
                disabled={authBusy}
              >
                {authBusy ? 'Connecting…' : 'Continue with GitHub'}
              </PrimaryButton>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGithubRedirect()}
                className="block w-full py-1 text-center text-xs text-mist-400 underline hover:text-mist-200"
              >
                Use GitHub redirect instead (if popup is blocked)
              </button>

              {showFirebaseLogin ? (
                <form
                  onSubmit={handleFirebaseSignIn}
                  className="mt-2 space-y-2.5 rounded-2xl border border-night-700/80 bg-night-950/40 p-3"
                >
                  <input
                    type="email"
                    value={fbEmail}
                    onChange={(e) => setFbEmail(e.target.value)}
                    placeholder="Firebase account email"
                    aria-label="Firebase admin email"
                    autoComplete="email"
                  />
                  <input
                    type="password"
                    value={fbPassword}
                    onChange={(e) => setFbPassword(e.target.value)}
                    placeholder="Password"
                    aria-label="Firebase admin password"
                    autoComplete="current-password"
                  />
                  <div className="flex gap-2">
                    <GhostButton onClick={() => setShowFirebaseLogin(false)}>
                      Cancel
                    </GhostButton>
                    <PrimaryButton type="submit" disabled={authBusy}>
                      Sign in with Firebase
                    </PrimaryButton>
                  </div>
                </form>
              ) : (
                <GhostButton onClick={() => setShowFirebaseLogin(true)}>
                  Sign in with Firebase email
                </GhostButton>
              )}

              {user && (
                <GhostButton onClick={() => void logOut()}>
                  Sign out current account
                </GhostButton>
              )}
              <GhostButton onClick={onExit}>Back to Panic Support</GhostButton>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  const statTiles = [
    { label: 'Tracked members', value: overview.totalUsers, sub: `${overview.activeLast24h} active today` },
    { label: 'Active (7 days)', value: overview.activeLast7d, sub: 'Signed in this week' },
    { label: 'Practice sessions', value: overview.totalPractices, sub: `${overview.totalMoods} mood check-ins` },
    { label: 'Episodes & thoughts', value: overview.totalEpisodes + overview.totalThoughts, sub: `${overview.publishedNotes} live admin notes` },
  ];

  const activityBars = [
    { label: 'Practice sessions', value: overview.totalPractices },
    { label: 'Mood check-ins', value: overview.totalMoods },
    { label: 'Thought / CBT entries', value: overview.totalThoughts },
    { label: 'Panic episodes logged', value: overview.totalEpisodes },
    { label: 'Sleep logs', value: overview.totalSleepLogs },
    { label: 'Faith notes & gratitude', value: overview.totalFaithNotes },
    { label: 'Reflections', value: overview.totalReflections },
  ];
  const maxBar = Math.max(1, ...activityBars.map((b) => b.value));

  /* ---------- Verified Owner Dashboard ---------- */
  return (
    <Screen>
      <PageHeader
        kicker="Owner Console · Verified session"
        title="Admin Console"
        sub="Private GitHub / Firebase owner dashboard for member statistics and live notes across Practice, Learning, Faith, and Motivational sections."
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Admin sections">
          {(
            [
              { id: 'overview', label: 'Overview & stats' },
              { id: 'users', label: `Users (${overview.totalUsers})` },
              { id: 'content', label: `Notes & updates (${content.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={`min-h-10 rounded-full border px-4 text-xs font-semibold ${
                activeTab === t.id
                  ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                  : 'border-night-700 text-mist-400 hover:text-mist-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void fetchAdminData()}
            disabled={loading}
            className="min-h-10 rounded-full border border-night-700 px-3.5 text-xs font-medium text-mist-200 hover:bg-white/5"
          >
            {loading ? 'Refreshing…' : 'Refresh data'}
          </button>
          <button
            type="button"
            onClick={onExit}
            className="min-h-10 rounded-full border border-glow-400/35 bg-glow-500/15 px-3.5 text-xs font-semibold text-glow-300"
          >
            Back to app
          </button>
          <button
            type="button"
            onClick={() => void logOut()}
            className="min-h-10 rounded-full border border-night-700 px-3.5 text-xs text-mist-400 hover:text-mist-100"
          >
            Sign out
          </button>
        </div>
      </div>

      {loadError && (
        <Card className="mb-6 border-rosesoft-300/30">
          <p role="alert" className="text-sm text-rosesoft-300">
            {loadError}
          </p>
        </Card>
      )}

      {/* TAB 1: Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {statTiles.map((tile) => (
              <Card key={tile.label}>
                <p className="text-xs font-medium text-mist-500">{tile.label}</p>
                <p className="mt-1 font-display text-3xl text-mist-50">{tile.value}</p>
                <p className="mt-1 text-xs text-glow-300">{tile.sub}</p>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <SectionTitle sub="Combined usage totals synced across member sessions">
                Activity breakdown
              </SectionTitle>
              <div className="space-y-3">
                {activityBars.map((bar) => (
                  <div key={bar.label}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-mist-300">{bar.label}</span>
                      <span className="font-semibold text-mist-100">{bar.value}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-night-900">
                      <div
                        className="h-full rounded-full bg-glow-400 transition-all"
                        style={{ width: `${Math.round((bar.value / maxBar) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <SectionTitle sub="Dynamic admin-published notes by area">
                Content inventory
              </SectionTitle>
              <div className="space-y-2.5">
                {SITE_CONTENT_SECTIONS.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-2xl border border-night-700/70 bg-night-950/45 px-3.5 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-medium text-mist-100">{s.label}</p>
                      <p className="text-xs text-mist-500">{s.hint}</p>
                    </div>
                    <span className="rounded-full border border-glow-400/30 bg-glow-500/15 px-3 py-1 text-xs font-semibold text-glow-300">
                      {overview.notesBySection[s.id]}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs leading-relaxed text-mist-500">
                Privacy note: Members&apos; private thought journals, chat transcripts,
                personal safety plans, and trusted contacts stay strictly owner-only
                in Firestore and are never readable here.
              </p>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: Users Directory */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <label className="relative block">
                <span className="sr-only">Search users</span>
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by name, email, provider, or UID…"
                  className="pl-10"
                />
                <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-mist-500" />
              </label>
              <select
                value={userSort}
                onChange={(e) =>
                  setUserSort(e.target.value as 'active' | 'joined' | 'practices')
                }
                aria-label="Sort users"
              >
                <option value="active">Sort: Most recently active</option>
                <option value="joined">Sort: Newest joined</option>
                <option value="practices">Sort: Most practice sessions</option>
              </select>
            </div>
            <p className="mt-2.5 text-xs text-mist-500">
              Members appear automatically once they open the app after this update. Showing{' '}
              {visibleUsers.length} of {users.length} member(s).
            </p>
          </Card>

          {visibleUsers.length === 0 ? (
            <Card>
              <EmptyState
                icon={<IconCheck className="h-5 w-5" />}
                title="No matching members yet"
                body="Signed-in accounts appear here automatically when members sign in and open the app."
              />
            </Card>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {visibleUsers.map((entry) => (
                <Card key={entry.uid}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate font-semibold text-mist-50">
                          {entry.displayName}
                        </h3>
                        <span className="rounded-full border border-night-700 px-2 py-0.5 text-[11px] text-mist-400">
                          {entry.provider}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-glow-300">
                        {entry.email || 'No email'}
                      </p>
                      <p className="mt-1 text-[11px] text-mist-500">
                        Joined {entry.createdAt ? fmtDate(entry.createdAt) : 'Unknown'} · Last
                        active {entry.lastActiveAt ? fmtDate(entry.lastActiveAt) : 'Unknown'}
                      </p>
                    </div>
                    {confirmDeleteUid === entry.uid ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void removeUserEntry(entry.uid)}
                          className="rounded-lg bg-rosesoft-300/20 px-2 py-1 text-xs font-semibold text-rosesoft-300"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteUid(null)}
                          className="rounded-lg px-2 py-1 text-xs text-mist-400"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteUid(entry.uid)}
                        className="text-xs text-mist-500 hover:text-rosesoft-300"
                      >
                        Remove entry
                      </button>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded-full bg-night-950/70 px-2.5 py-1 text-mist-300">
                      Practices: {entry.stats.practiceSessions}
                    </span>
                    <span className="rounded-full bg-night-950/70 px-2.5 py-1 text-mist-300">
                      Moods: {entry.stats.moodLogs}
                    </span>
                    <span className="rounded-full bg-night-950/70 px-2.5 py-1 text-mist-300">
                      Thoughts: {entry.stats.thoughtRecords}
                    </span>
                    <span className="rounded-full bg-night-950/70 px-2.5 py-1 text-mist-300">
                      Episodes: {entry.stats.episodes}
                    </span>
                    <span className="rounded-full bg-night-950/70 px-2.5 py-1 text-mist-300">
                      Sleep: {entry.stats.sleepLogs}
                    </span>
                    <span className="rounded-full bg-night-950/70 px-2.5 py-1 text-mist-300">
                      Faith notes: {entry.stats.faithNotes}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Notes & Content Manager */}
      {activeTab === 'content' && (
        <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
          {/* Add / Edit Note Form */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              {editingId ? 'Edit published note' : 'Add or update live notes'}
            </h3>
            <p className="mb-4 text-xs leading-relaxed text-mist-500">
              Changes appear automatically in Practice Studio, Learning Library,
              Faith Corner, or Motivational spotlight without redeploying.
            </p>

            <form onSubmit={handleSaveNote} className="space-y-3">
              <Field label="Target section">
                <select
                  value={section}
                  onChange={(e) =>
                    setSection(e.target.value as SiteContentSection)
                  }
                  aria-label="Content section"
                >
                  {SITE_CONTENT_SECTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} — {s.hint}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Title *">
                <input
                  value={title}
                  maxLength={160}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Gentle paced breathing note"
                  aria-label="Note title"
                />
              </Field>

              <Field label="Subtitle / quick tag (optional)">
                <input
                  value={subtitle}
                  maxLength={200}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="e.g. For sudden chest tightness"
                  aria-label="Note subtitle"
                />
              </Field>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <Field label="Reference / duration / source">
                  <input
                    value={reference}
                    maxLength={200}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. 5 min · Grounding"
                    aria-label="Note reference"
                  />
                </Field>
                <Field label="Verified link (optional)">
                  <input
                    value={sourceUrl}
                    maxLength={500}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://..."
                    aria-label="Verified source URL"
                  />
                </Field>
              </div>

              <Field label="Note content *">
                <textarea
                  rows={5}
                  maxLength={5000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write the guidance, study summary, or reflection note…"
                  aria-label="Note content"
                />
              </Field>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-mist-300">
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(e) => setPublished(e.target.checked)}
                />
                Publish live to users immediately
              </label>

              {saveError && (
                <p role="alert" className="text-sm text-rosesoft-300">
                  {saveError}
                </p>
              )}
              {saveStatus && (
                <p role="status" className="text-sm text-glow-300">
                  {saveStatus}
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <PrimaryButton type="submit" disabled={saveBusy}>
                  {saveBusy
                    ? 'Saving…'
                    : editingId
                      ? 'Save note changes'
                      : 'Publish note'}
                </PrimaryButton>
                {editingId && (
                  <GhostButton onClick={resetEditor}>
                    Cancel edit
                  </GhostButton>
                )}
              </div>
            </form>
          </Card>

          {/* Existing Notes List */}
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSectionFilter('all')}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  sectionFilter === 'all'
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-400'
                }`}
              >
                All ({content.length})
              </button>
              {SITE_CONTENT_SECTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSectionFilter(s.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    sectionFilter === s.id
                      ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                      : 'border-night-700 text-mist-400'
                  }`}
                >
                  {s.label} ({overview.notesBySection[s.id]})
                </button>
              ))}
            </div>

            {visibleContent.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<IconCheck className="h-5 w-5" />}
                  title="No notes in this section yet"
                  body="Use the form on the left to add updated Practice, Learning, Faith, or Motivational notes."
                />
              </Card>
            ) : (
              visibleContent.map((item) => {
                const safeLink = sanitizeHttpUrl(item.sourceUrl);
                return (
                  <Card key={item.id}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-glow-400/35 bg-glow-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-glow-300">
                          {item.section}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] ${
                            item.published
                              ? 'border border-glow-400/25 text-glow-300'
                              : 'border border-night-700 text-mist-500'
                          }`}
                        >
                          {item.published ? 'Published' : 'Hidden'}
                        </span>
                      </div>
                      <span className="text-[11px] text-mist-500">
                        Updated {fmtDate(item.updatedAt)}
                      </span>
                    </div>

                    <h4 className="font-semibold text-mist-50">{item.title}</h4>
                    {item.subtitle && (
                      <p className="mt-0.5 text-xs italic text-mist-400">
                        {item.subtitle}
                      </p>
                    )}
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-mist-300">
                      {item.body}
                    </p>
                    {(item.reference || safeLink) && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-mist-500">
                        {item.reference && <span>{item.reference}</span>}
                        {safeLink && (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-glow-300 underline"
                          >
                            Source ↗
                          </a>
                        )}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-night-700/70 pt-2.5">
                      <button
                        type="button"
                        onClick={() => startEditNote(item)}
                        className="rounded-lg px-2.5 py-1 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void togglePublishNote(item)}
                        className="rounded-lg px-2.5 py-1 text-xs text-mist-300 hover:bg-white/5"
                      >
                        {item.published ? 'Hide from users' : 'Publish'}
                      </button>
                      {confirmDeleteNoteId === item.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void removeNote(item.id)}
                            className="rounded-lg bg-rosesoft-300/20 px-2.5 py-1 text-xs font-semibold text-rosesoft-300"
                          >
                            Confirm delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteNoteId(null)}
                            className="rounded-lg px-2 py-1 text-xs text-mist-400"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteNoteId(item.id)}
                          className="rounded-lg px-2.5 py-1 text-xs text-rosesoft-300 hover:bg-rosesoft-300/10"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}
    </Screen>
  );
}
