import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Bell,
  Camera,
  Edit3,
  Flame,
  Globe,
  ImagePlus,
  Lock,
  Search,
  Send,
  Shield,
  Sparkles,
  Target,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  getSocialUiPack,
  type SocialLeagueTier,
  type SocialOverviewResponse,
  type SocialProfileSummary,
  type StudyDashboardStats,
  type UserSettings,
} from '@kortex/shared';
import {
  followUserApi,
  getPublicUserProfileApi,
  getSocialOverviewApi,
  markNudgesSeenApi,
  resolveMediaUrl,
  searchSocialUsersApi,
  sendNudgeApi,
  unfollowUserApi,
  updateSocialProfileApi,
  uploadMediaFileApi,
} from '../lib/apiClient.js';

interface SocialProfileViewProps {
  settings: UserSettings;
  localStats: StudyDashboardStats;
  isAuthenticated: boolean;
  onOpenAuthModal: () => void;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
}

const LEAGUE_COLORS: Record<SocialLeagueTier, { color: string; bg: string }> = {
  bronze: { color: '#cd7f32', bg: 'rgba(205,127,50,0.14)' },
  silver: { color: '#cbd5e1', bg: 'rgba(203,213,225,0.14)' },
  gold: { color: '#fbbf24', bg: 'rgba(251,191,36,0.14)' },
  sapphire: { color: '#38bdf8', bg: 'rgba(56,189,248,0.14)' },
  ruby: { color: '#f87171', bg: 'rgba(248,113,113,0.14)' },
  emerald: { color: '#34d399', bg: 'rgba(52,211,153,0.14)' },
  amethyst: { color: '#c084fc', bg: 'rgba(192,132,252,0.14)' },
  pearl: { color: '#f9a8d4', bg: 'rgba(249,168,212,0.14)' },
  obsidian: { color: '#94a3b8', bg: 'rgba(148,163,184,0.18)' },
  diamond: { color: '#67e8f9', bg: 'rgba(103,232,249,0.16)' },
};

const DEFAULT_AVATAR = '/assets/kortex/avatar.svg';
const DEFAULT_BANNER = '/assets/kortex/cover.svg';

const SafeAvatar: React.FC<{
  src?: string;
  name: string;
  className: string;
  style?: React.CSSProperties;
}> = ({ src, name, className, style }) => {
  const [stage, setStage] = useState<'primary' | 'fallback_img' | 'initials'>('primary');
  const resolved = src ? resolveMediaUrl(src) : '';

  useEffect(() => {
    setStage(resolved ? 'primary' : 'fallback_img');
  }, [resolved]);

  if (stage === 'initials') {
    const initial = (name || '?').trim().slice(0, 1).toUpperCase();
    return (
      <div
        role="img"
        className={`${className} flex items-center justify-center font-bold select-none`}
        style={{
          background: 'var(--accent-color)',
          color: 'var(--accent-fg, #ffffff)',
          ...style,
        }}
        aria-label={name}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={stage === 'primary' && resolved ? resolved : DEFAULT_AVATAR}
      alt={name}
      onError={() => {
        setStage((prev) => (prev === 'primary' && resolved !== DEFAULT_AVATAR ? 'fallback_img' : 'initials'));
      }}
      className={className}
      style={style}
    />
  );
};

export const SocialProfileView: React.FC<SocialProfileViewProps> = ({
  settings,
  localStats,
  isAuthenticated,
  onOpenAuthModal,
  onUpdateSettings,
}) => {
  const locale = settings.language || 'pt-BR';
  const ui = getSocialUiPack(settings.language).social;

  const [overview, setOverview] = useState<SocialOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [handleDraft, setHandleDraft] = useState('');
  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [bioDraft, setBioDraft] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SocialProfileSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [inspectedProfile, setInspectedProfile] = useState<SocialProfileSummary | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const refreshSocial = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const data = await getSocialOverviewApi();
      setOverview(data);
      setHandleDraft(data.me.handle);
      setDisplayNameDraft(data.me.displayName);
      setBioDraft(data.me.bio);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  const runUserSearch = useCallback(
    async (q: string) => {
      if (!isAuthenticated) return;
      setSearching(true);
      try {
        const res = await searchSocialUsersApi(q);
        setSearchResults(res.users);
      } catch {
        // Ignore search error offline
      } finally {
        setSearching(false);
      }
    },
    [isAuthenticated]
  );

  useEffect(() => {
    if (isAuthenticated) {
      void refreshSocial();
      void runUserSearch('');
    }
  }, [isAuthenticated, refreshSocial, runUserSearch]);

  if (!isAuthenticated) {
    return (
      <div className="max-w-[920px] mx-auto px-6 py-12">
        <div className="oni-card p-8 text-center space-y-4">
          <div
            className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center"
            style={{ background: 'var(--highlight-bg)', color: 'var(--accent-color)' }}
          >
            <Users className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold">{ui.gateTitle}</h1>
          <p className="text-xs max-w-md mx-auto opacity-75 leading-relaxed">{ui.gateBody}</p>
          <div className="flex items-center justify-center gap-4 pt-2">
            <div className="px-4 py-2.5 rounded-xl border text-xs" style={{ borderColor: 'var(--border)' }}>
              {ui.localStreakLabel}{' '}
              <b>
                {localStats.currentStreakDays} {ui.days}
              </b>
            </div>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="onigiri-btn-primary px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              {ui.signInBtn}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const me = overview?.me;
  const leagueKey = me?.league || 'bronze';
  const leagueColor = LEAGUE_COLORS[leagueKey];
  const leagueLabel = ui.leagues[leagueKey] || ui.leagues.bronze;
  const unreadNudges = (overview?.nudges || []).filter((n) => !n.seen);

  const handleTogglePublic = async () => {
    if (!me) return;
    try {
      const nextPub = !me.isPublic;
      await updateSocialProfileApi({ isPublic: nextPub });
      await refreshSocial();
      showToast(nextPub ? ui.toastPublicOn : ui.toastPublicOff);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await updateSocialProfileApi({
        handle: handleDraft,
        displayName: displayNameDraft,
        bio: bioDraft,
      });
      await onUpdateSettings({
        ...settings,
        userName: res.profile.displayName,
        profile: {
          ...settings.profile!,
          bio: res.profile.bio,
        },
      });
      setEditing(false);
      await refreshSocial();
      showToast(ui.toastProfileSaved);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleOpenFriendProfile = async (handleOrId: string) => {
    try {
      const res = await getPublicUserProfileApi(handleOrId);
      setInspectedProfile(res.profile);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  };

  const heroBannerUrl = resolveMediaUrl(
    settings.profile?.bannerUrl || me?.bannerUrl || DEFAULT_BANNER
  );

  return (
    <div className="max-w-[1060px] mx-auto px-5 sm:px-8 py-7 space-y-6">
      {toast && (
        <div
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-full text-xs font-semibold shadow-xl border"
          style={{
            background: 'var(--canvas-inset)',
            borderColor: 'var(--accent-color)',
            color: 'var(--fg)',
          }}
        >
          {toast}
        </div>
      )}

      {/* Unread Friend Nudges Banner */}
      {unreadNudges.length > 0 && (
        <div
          className="oni-card p-4 flex flex-wrap items-center justify-between gap-3 border"
          style={{ borderColor: 'var(--accent-color)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--highlight-bg)', color: 'var(--accent-color)' }}
            >
              <Bell className="w-4 h-4" />
            </div>
            <div className="text-xs">
              <div className="font-bold">
                {unreadNudges[0].fromDisplayName} (@{unreadNudges[0].fromHandle}) {ui.sentNudge}
              </div>
              <div className="opacity-80 mt-0.5">&ldquo;{unreadNudges[0].message}&rdquo;</div>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await markNudgesSeenApi();
              await refreshSocial();
            }}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            {ui.markSeen} ({unreadNudges.length})
          </button>
        </div>
      )}

      {/* DUOLINGO-STYLE HERO PROFILE CARD */}
      <div className="oni-card overflow-hidden relative">
        <div
          className="h-36 sm:h-44 bg-cover bg-center relative z-0"
          style={{
            backgroundImage: `url("${heroBannerUrl}"), url("${DEFAULT_BANNER}")`,
          }}
        >
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent pointer-events-none" />
          <div className="absolute top-3.5 right-4 z-20 flex flex-wrap items-center gap-2">
            <label
              className="px-3 py-1.5 rounded-full text-xs font-semibold bg-black/60 text-white border border-white/15 flex items-center gap-1.5 hover:bg-black/80 cursor-pointer"
              title={ui.changeCover}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{ui.changeCover}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const up = await uploadMediaFileApi(file);
                    const cleanBannerPath = `/api/media/${encodeURIComponent(up.filename)}`;
                    await onUpdateSettings({
                      ...settings,
                      profile: { ...settings.profile!, bannerUrl: cleanBannerPath },
                    });
                    await updateSocialProfileApi({ bannerUrl: cleanBannerPath });
                    await refreshSocial();
                    showToast(ui.toastCoverUpdated);
                  } catch {
                    showToast(ui.toastCoverFailed);
                  }
                }}
              />
            </label>

            <button
              type="button"
              onClick={handleTogglePublic}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold backdrop-blur-md flex items-center gap-1.5 border transition-colors cursor-pointer"
              style={{
                background: me?.isPublic ? 'rgba(16, 185, 129, 0.24)' : 'rgba(15, 23, 42, 0.72)',
                borderColor: me?.isPublic ? 'rgba(52, 211, 153, 0.55)' : 'rgba(255,255,255,0.18)',
                color: '#ffffff',
              }}
            >
              {me?.isPublic ? (
                <>
                  <Globe className="w-3.5 h-3.5 text-emerald-300" />
                  <span>{ui.publicProfile}</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-slate-300" />
                  <span>{ui.privateProfile}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-black/60 text-white border border-white/15 flex items-center gap-1.5 hover:bg-black/80 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{ui.edit}</span>
            </button>
          </div>
        </div>

        <div className="px-6 pb-6 relative z-10">
          <div className="-mt-12 relative z-20 flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="relative z-20 group shrink-0">
                <SafeAvatar
                  src={settings.profile?.avatarUrl || me?.avatarUrl}
                  name={me?.displayName || settings.userName}
                  className="w-24 h-24 rounded-full object-cover border-4 shadow-xl block text-2xl"
                  style={{ borderColor: 'var(--canvas-inset)', background: 'var(--bg)' }}
                />
                <label
                  className="absolute bottom-0 right-0 w-7 h-7 rounded-full flex items-center justify-center border shadow-md cursor-pointer hover:scale-105 transition-transform"
                  style={{
                    background: 'var(--accent-color)',
                    color: 'var(--accent-fg)',
                    borderColor: 'var(--canvas-inset)',
                  }}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const up = await uploadMediaFileApi(file);
                        const cleanAvatarPath = `/api/media/${encodeURIComponent(up.filename)}`;
                        await onUpdateSettings({
                          ...settings,
                          profile: {
                            ...settings.profile!,
                            avatarMode: 'image',
                            avatarUrl: cleanAvatarPath,
                          },
                        });
                        await updateSocialProfileApi({ avatarUrl: cleanAvatarPath });
                        await refreshSocial();
                        showToast(ui.toastAvatarUpdated);
                      } catch {
                        showToast(ui.toastAvatarFailed);
                      }
                    }}
                  />
                </label>
              </div>
              <div className="pb-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl font-bold leading-tight">
                    {me?.displayName || settings.userName}
                  </h1>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{ background: leagueColor.bg, color: leagueColor.color }}
                  >
                    {leagueLabel}
                  </span>
                </div>
                <div className="text-xs opacity-65 mt-0.5">
                  @{me?.handle || 'student'} · {ui.hereSince}{' '}
                  {me?.joinedAt
                    ? new Date(me.joinedAt).toLocaleDateString(locale, {
                        month: 'short',
                        year: 'numeric',
                      })
                    : ui.todayWord}
                </div>
              </div>
            </div>

            {/* Following / Followers Counters */}
            <div className="flex items-center gap-5 text-xs pb-1">
              <div>
                <span className="font-bold text-sm" style={{ color: 'var(--accent-color)' }}>
                  {me?.followingCount ?? 0}
                </span>{' '}
                <span className="opacity-70">{ui.following}</span>
              </div>
              <div>
                <span className="font-bold text-sm" style={{ color: 'var(--accent-color)' }}>
                  {me?.followersCount ?? 0}
                </span>{' '}
                <span className="opacity-70">{ui.followers}</span>
              </div>
            </div>
          </div>

          {me?.bio && !editing && (
            <p className="text-xs opacity-85 mt-3 max-w-2xl leading-relaxed">{me.bio}</p>
          )}

          {!me?.isPublic && !editing && (
            <div
              className="mt-4 p-3 rounded-xl flex items-center justify-between gap-3 text-xs border"
              style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              <span className="flex items-center gap-2 opacity-85">
                <Shield className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
                <span>
                  {ui.privateNoticeBefore} <b>{ui.privateWord}</b>. {ui.privateNoticeMid}{' '}
                  <b>{ui.publicProfile}</b> {ui.privateNoticeAfter}
                </span>
              </span>
              <button
                type="button"
                onClick={handleTogglePublic}
                className="onigiri-btn-primary px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
              >
                {ui.makePublicBtn}
              </button>
            </div>
          )}

          {editing && (
            <form
              onSubmit={handleSaveProfile}
              className="mt-4 p-4 rounded-2xl border space-y-3 text-xs"
              style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="oni-eyebrow block mb-1">{ui.displayNameLabel}</label>
                  <input
                    type="text"
                    required
                    value={displayNameDraft}
                    onChange={(e) => setDisplayNameDraft(e.target.value)}
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
                <div>
                  <label className="oni-eyebrow block mb-1">{ui.handleLabel}</label>
                  <input
                    type="text"
                    required
                    value={handleDraft}
                    onChange={(e) => setHandleDraft(e.target.value)}
                    placeholder="handle"
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="oni-eyebrow block mb-1">{ui.bioLabel}</label>
                <input
                  type="text"
                  maxLength={180}
                  value={bioDraft}
                  onChange={(e) => setBioDraft(e.target.value)}
                  placeholder={ui.bioPlaceholder}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-1.5 rounded-xl border cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {ui.cancel}
                </button>
                <button
                  type="submit"
                  className="onigiri-btn-primary px-4 py-1.5 rounded-xl font-semibold cursor-pointer"
                >
                  {ui.saveProfile}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* 4 STAT CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="oni-card p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-orange-500/15 text-orange-400 shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div>
            <div className="text-lg font-bold leading-tight tabular-nums">
              {me?.stats.currentStreakDays ?? localStats.currentStreakDays} {ui.days}
            </div>
            <div className="text-[11px] opacity-65">
              {ui.streakRecord} {me?.stats.longestStreakDays ?? localStats.longestStreakDays}d)
            </div>
          </div>
        </div>

        <div className="oni-card p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-amber-500/15 text-amber-400 shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <div className="text-lg font-bold leading-tight tabular-nums">
              {me?.stats.totalXp ?? settings.gamification.nookXp} XP
            </div>
            <div className="text-[11px] opacity-65">
              +{me?.stats.weeklyXp ?? 0} {ui.weeklyXpSuffix}
            </div>
          </div>
        </div>

        <div className="oni-card p-4 flex items-center gap-3.5">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: leagueColor.bg, color: leagueColor.color }}
          >
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">{leagueLabel}</div>
            <div className="text-[11px] opacity-65">{ui.consistencyLeague}</div>
          </div>
        </div>

        <div className="oni-card p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-400 shrink-0">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <div className="text-lg font-bold leading-tight tabular-nums">
              {me?.stats.trueRetentionPct ?? localStats.trueRetentionPct}%
            </div>
            <div className="text-[11px] opacity-65">
              {ui.retentionMature} ({me?.stats.matureCards ?? localStats.maturityBreakdown.matureCards}{' '}
              {ui.matureLabel.toLowerCase()})
            </div>
          </div>
        </div>
      </div>

      {/* MAIN TWO-COLUMN FRIENDS GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-5">
          {/* Friend Streaks */}
          <section className="oni-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-orange-400" />
                <h2 className="text-sm font-bold">{ui.friendStreaksTitle}</h2>
              </div>
              <span className="text-[11px] opacity-65">{ui.friendStreaksSub}</span>
            </div>

            {loading && !overview ? (
              <p className="text-xs opacity-60 py-4 text-center">{ui.loadingStreaks}</p>
            ) : (overview?.friendStreaks || []).length === 0 ? (
              <div
                className="p-5 rounded-2xl text-center text-xs opacity-75 border border-dashed"
                style={{ borderColor: 'var(--border)' }}
              >
                {ui.noFriendStreaks}
              </div>
            ) : (
              <div className="space-y-2.5">
                {overview!.friendStreaks.map((fs) => (
                  <div
                    key={fs.friendUserId}
                    className="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3"
                    style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenFriendProfile(fs.handle)}
                      className="flex items-center gap-3 text-left cursor-pointer"
                    >
                      <SafeAvatar
                        src={fs.avatarUrl}
                        name={fs.displayName}
                        className="w-10 h-10 rounded-full object-cover shrink-0 text-sm"
                      />
                      <div>
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <span>{fs.displayName}</span>
                          <span className="opacity-55 font-normal">@{fs.handle}</span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-full font-medium ${
                              fs.studiedTodayFriend
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {fs.studiedTodayFriend ? ui.studiedToday : ui.notStudiedToday}
                          </span>
                          <span className="opacity-60">
                            {ui.individualStreak} {fs.friendCurrentStreakDays}d
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2.5">
                      <div className="px-3 py-1.5 rounded-xl bg-orange-500/15 text-orange-400 text-xs font-bold flex items-center gap-1">
                        <Flame className="w-3.5 h-3.5" />
                        <span>
                          {fs.friendStreakDays}d {ui.togetherDays}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await sendNudgeApi(
                            fs.friendUserId,
                            fs.studiedTodayFriend ? 'congrats' : 'streak_alert'
                          );
                          showToast(
                            `${fs.studiedTodayFriend ? ui.toastCongratsSent : ui.toastNudgeSent} ${fs.displayName}!`
                          );
                        }}
                        className="px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--highlight-bg)] cursor-pointer"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <Send className="w-3 h-3" />
                        <span>{fs.studiedTodayFriend ? ui.congratulate : ui.encourage}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Weekly Friends Leaderboard */}
          <section className="oni-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-bold">{ui.leaderboardTitle}</h2>
              </div>
              <span className="text-[11px] opacity-65">{ui.leaderboardSub}</span>
            </div>

            <div className="space-y-2">
              {(overview?.weeklyLeaderboard || []).map((entry) => {
                const medalColor =
                  entry.rank === 1
                    ? '#fbbf24'
                    : entry.rank === 2
                      ? '#cbd5e1'
                      : entry.rank === 3
                        ? '#cd7f32'
                        : 'var(--fg-subtle)';
                return (
                  <div
                    key={entry.userId}
                    onClick={() => {
                      if (!entry.isMe) void handleOpenFriendProfile(entry.handle);
                    }}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                      entry.isMe ? '' : 'cursor-pointer hover:bg-[var(--highlight-bg)]'
                    }`}
                    style={{
                      background: entry.isMe ? 'var(--highlight-bg)' : 'var(--surface-subtle)',
                      borderColor: entry.isMe ? 'var(--accent-color)' : 'var(--border)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-6 text-center font-extrabold text-xs tabular-nums"
                        style={{ color: medalColor }}
                      >
                        #{entry.rank}
                      </span>
                      <SafeAvatar
                        src={entry.avatarUrl}
                        name={entry.displayName}
                        className="w-9 h-9 rounded-full object-cover shrink-0 text-xs"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">
                          {entry.displayName} {entry.isMe && ui.youTag}
                        </div>
                        <div className="text-[11px] opacity-60 truncate">
                          @{entry.handle} · 🔥 {entry.currentStreakDays}d
                        </div>
                      </div>
                    </div>

                    <div className="text-xs font-bold tabular-nums shrink-0" style={{ color: 'var(--accent-color)' }}>
                      {entry.weeklyXp} XP
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* RIGHT 5 COLS: SEARCH & FOLLOW PUBLIC FRIENDS + NUDGES WALL */}
        <div className="lg:col-span-5 space-y-5">
          <section className="oni-card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
              <h2 className="text-sm font-bold">{ui.findFriendsTitle}</h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runUserSearch(searchQuery);
              }}
              className="flex gap-2"
            >
              <div
                className="flex-1 h-9 px-3 rounded-xl border flex items-center gap-2"
                style={{ background: 'var(--surface-input)', borderColor: 'var(--border)' }}
              >
                <Search className="w-3.5 h-3.5 opacity-60" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    void runUserSearch(e.target.value);
                  }}
                  placeholder={ui.searchPlaceholder}
                  className="w-full bg-transparent border-0 outline-none text-xs"
                />
              </div>
            </form>

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5">
              {searching ? (
                <p className="text-xs opacity-60 text-center py-4">{ui.searchingStudents}</p>
              ) : searchResults.length === 0 ? (
                <p className="text-xs opacity-60 text-center py-4">{ui.noPublicFound}</p>
              ) : (
                searchResults.map((u) => (
                  <div
                    key={u.userId}
                    className="p-3 rounded-2xl border flex items-center justify-between gap-2.5"
                    style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setInspectedProfile(u)}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <SafeAvatar
                        src={u.avatarUrl}
                        name={u.displayName}
                        className="w-9 h-9 rounded-full object-cover shrink-0 text-xs"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{u.displayName}</div>
                        <div className="text-[11px] opacity-65 truncate">
                          @{u.handle} · 🔥 {u.stats.currentStreakDays}d
                        </div>
                      </div>
                    </button>

                    {u.isFollowing ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await unfollowUserApi(u.userId);
                          await refreshSocial();
                          await runUserSearch(searchQuery);
                        }}
                        className="px-3 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{ui.following}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await followUserApi(u.userId);
                          await refreshSocial();
                          await runUserSearch(searchQuery);
                          showToast(`${ui.toastFollowed} ${u.displayName}!`);
                        }}
                        className="onigiri-btn-primary px-3 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{ui.follow}</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Recent Nudges History */}
          {(overview?.nudges || []).length > 0 && (
            <section className="oni-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
                <h2 className="text-sm font-bold">{ui.nudgesWallTitle}</h2>
              </div>
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {overview!.nudges.slice(0, 8).map((n) => (
                  <div
                    key={n.id}
                    className="p-2.5 rounded-xl border text-xs flex items-start gap-2.5"
                    style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                  >
                    <SafeAvatar
                      src={n.fromAvatarUrl}
                      name={n.fromDisplayName}
                      className="w-7 h-7 rounded-full object-cover shrink-0 mt-0.5 text-[10px]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">
                        {n.fromDisplayName}{' '}
                        <span className="opacity-55 font-normal">@{n.fromHandle}</span>
                      </div>
                      <div className="opacity-80 mt-0.5">{n.message}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* PUBLIC FRIEND PROFILE MODAL */}
      {inspectedProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={() => setInspectedProfile(null)}
        >
          <div
            className="oni-modal-card w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="h-28 bg-cover bg-center relative z-0"
              style={{
                backgroundImage: `url("${resolveMediaUrl(
                  inspectedProfile.bannerUrl || DEFAULT_BANNER
                )}"), url("${DEFAULT_BANNER}")`,
              }}
            >
              <button
                type="button"
                onClick={() => setInspectedProfile(null)}
                className="absolute top-3 right-3 z-20 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 relative z-10">
              <div className="-mt-12 relative z-20 flex items-end justify-between gap-3">
                <SafeAvatar
                  src={inspectedProfile.avatarUrl}
                  name={inspectedProfile.displayName}
                  className="w-20 h-20 rounded-full object-cover border-4 shadow-lg text-xl"
                  style={{ borderColor: 'var(--canvas-inset)', background: 'var(--bg)' }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await sendNudgeApi(inspectedProfile.userId, 'encourage');
                      showToast(`${ui.toastNudgeSent} ${inspectedProfile.displayName}!`);
                    }}
                    className="px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>{ui.encourage}</span>
                  </button>

                  {inspectedProfile.isFollowing ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await unfollowUserApi(inspectedProfile.userId);
                        setInspectedProfile({ ...inspectedProfile, isFollowing: false });
                        await refreshSocial();
                      }}
                      className="px-3.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      {ui.following} ✓
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await followUserApi(inspectedProfile.userId);
                        setInspectedProfile({ ...inspectedProfile, isFollowing: true });
                        await refreshSocial();
                      }}
                      className="onigiri-btn-primary px-4 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      {ui.follow}
                    </button>
                  )}
                </div>
              </div>

              <div>
                <h3 className="text-lg font-bold">{inspectedProfile.displayName}</h3>
                <div className="text-xs opacity-65">
                  @{inspectedProfile.handle} ·{' '}
                  {ui.leagues[inspectedProfile.league] || ui.leagues.bronze}
                </div>
                {inspectedProfile.bio && (
                  <p className="text-xs opacity-85 mt-2">{inspectedProfile.bio}</p>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs">
                <div className="p-3 rounded-xl border" style={{ borderColor: 'var(--border)' }}>
                  <div className="font-bold text-sm text-orange-400">
                    🔥 {inspectedProfile.stats.currentStreakDays}d
                  </div>
                  <div className="text-[10.5px] opacity-65">{ui.streakLabel}</div>
                </div>
                <div className="p-3 rounded-xl border" style={{ borderColor: 'var(--border)' }}>
                  <div className="font-bold text-sm text-amber-400">
                    ⚡ {inspectedProfile.stats.totalXp}
                  </div>
                  <div className="text-[10.5px] opacity-65">{ui.totalXpLabel}</div>
                </div>
                <div className="p-3 rounded-xl border" style={{ borderColor: 'var(--border)' }}>
                  <div className="font-bold text-sm text-emerald-400">
                    {inspectedProfile.stats.trueRetentionPct}%
                  </div>
                  <div className="text-[10.5px] opacity-65">{ui.retentionLabel}</div>
                </div>
                <div className="p-3 rounded-xl border" style={{ borderColor: 'var(--border)' }}>
                  <div className="font-bold text-sm">{inspectedProfile.stats.matureCards}</div>
                  <div className="text-[10.5px] opacity-65">{ui.matureLabel}</div>
                </div>
              </div>

              {/* 90-day mini consistency strip */}
              <div className="space-y-1.5">
                <div className="text-[10.5px] uppercase tracking-wider opacity-60 font-semibold">
                  {ui.recentConsistency90d}
                </div>
                <div className="flex flex-wrap gap-[3px]">
                  {inspectedProfile.heatmap90d.map((day) => (
                    <span
                      key={day.date}
                      title={`${day.date}: ${day.count} ${ui.reviewsWord}`}
                      className="w-2.5 h-2.5 rounded-[2px]"
                      style={{
                        background:
                          day.count > 0 ? 'var(--heatmap-color)' : 'var(--heatmap-color-zero)',
                        opacity: day.count > 40 ? 1 : day.count > 0 ? 0.65 : 0.45,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
