import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  getStartOfStudyDayMs,
  type FriendStreakEntry,
  type HeatmapDay,
  type SocialLeaderboardEntry,
  type SocialLeagueTier,
  type SocialNudgeEntry,
  type SocialOverviewResponse,
  type SocialProfileSummary,
} from '@kortex/shared';
import { sanitizeMediaFilename, type OmusubiDatabase } from '../db.js';
import { requireAuth } from '../auth.js';
import { socialNudgeSchema, socialProfileSchema } from '../schemas.js';

export function computeLeagueFromXp(totalXp: number): SocialLeagueTier {
  if (totalXp >= 60_000) return 'diamond';
  if (totalXp >= 40_000) return 'obsidian';
  if (totalXp >= 25_000) return 'pearl';
  if (totalXp >= 16_000) return 'amethyst';
  if (totalXp >= 10_000) return 'emerald';
  if (totalXp >= 6_000) return 'ruby';
  if (totalXp >= 3_000) return 'sapphire';
  if (totalXp >= 1_500) return 'gold';
  if (totalXp >= 500) return 'silver';
  return 'bronze';
}

function sanitizeHandle(raw: string, fallbackUsername: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 28);
  return cleaned || fallbackUsername.toLowerCase().replace(/[^a-z0-9_.-]/g, '') || 'estudante';
}

function toDayKey(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function extractApiMediaFilename(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  const marker = '/api/media/';
  const idx = trimmed.indexOf(marker);
  if (idx < 0) return null;
  const after = trimmed.slice(idx + marker.length).split('?')[0].split('#')[0];
  if (!after) return null;
  try {
    return path.basename(decodeURIComponent(after));
  } catch {
    return path.basename(after);
  }
}

function guessImageMime(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.avif') return 'image/avif';
  return 'image/jpeg';
}

function shiftLocalDayMs(studyDayStartMs: number, deltaDays: number): number {
  const d = new Date(studyDayStartMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays, d.getHours(), 0, 0, 0).getTime();
}

interface CompactSocialMetrics {
  days: Set<string>;
  weeklyXp: number;
  totalReviews: number;
  currentStreakDays: number;
  longestStreakDays: number;
  trueRetentionPct: number;
  matureCards: number;
  heatmap90d: HeatmapDay[];
}

export async function registerSocialRoutes(
  app: FastifyInstance,
  db: OmusubiDatabase
): Promise<void> {
  const ensureSocialRow = (userId: string) => {
    const existing = db.db
      .prepare('SELECT user_id, handle, bio, is_public FROM social_profiles WHERE user_id = ?')
      .get(userId) as
      | { user_id: string; handle: string; bio: string; is_public: number }
      | undefined;
    if (existing) return existing;

    const uRow = db.db
      .prepare('SELECT username FROM users WHERE id = ?')
      .get(userId) as { username: string } | undefined;
    const baseHandle = sanitizeHandle(uRow?.username || userId, 'aluno');
    let candidate = baseHandle;
    if (db.db.prepare('SELECT 1 FROM social_profiles WHERE handle = ?').get(candidate)) {
      candidate = `${baseHandle}_${userId.slice(-4)}`;
    }
    const settings = db.getSettings(userId);
    const now = Date.now();
    db.db
      .prepare(
        'INSERT INTO social_profiles (user_id, handle, bio, is_public, updated_at) VALUES (?, ?, ?, 0, ?)'
      )
      .run(userId, candidate, settings.profile?.bio || '', now);

    return { user_id: userId, handle: candidate, bio: settings.profile?.bio || '', is_public: 0 };
  };

  const readSocialRowReadOnly = (userId: string, fallbackUsername: string, fallbackBio = '') => {
    const existing = db.db
      .prepare('SELECT user_id, handle, bio, is_public FROM social_profiles WHERE user_id = ?')
      .get(userId) as
      | { user_id: string; handle: string; bio: string; is_public: number }
      | undefined;
    if (existing) return existing;
    return {
      user_id: userId,
      handle: sanitizeHandle(fallbackUsername || userId, 'aluno'),
      bio: fallbackBio,
      is_public: 0,
    };
  };

  const computeCompactSocialMetrics = (
    userId: string,
    rolloverHour = 4,
    cache?: Map<string, CompactSocialMetrics>
  ): CompactSocialMetrics => {
    const cached = cache?.get(userId);
    if (cached) return cached;

    const nowMs = Date.now();
    const startOfToday = getStartOfStudyDayMs(nowMs, rolloverHour);
    const sevenDaysAgo = nowMs - 7 * 86_400_000;

    const revRows = db.db
      .prepare(
        'SELECT rating, reviewed_at, state_before, elapsed_days, scheduled_days_before, duration_ms FROM revlog WHERE user_id = ?'
      )
      .all(userId) as Array<{
      rating: number;
      reviewed_at: number;
      state_before: number;
      elapsed_days: number;
      scheduled_days_before: number | null;
      duration_ms: number;
    }>;

    const matureRow = db.db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM cards WHERE user_id = ? AND deleted = 0 AND state = 2 AND scheduled_days >= 21'
      )
      .get(userId) as { cnt: number };

    const days = new Set<string>();
    const dayBuckets = new Map<string, { count: number; durationMs: number }>();
    let weeklyXp = 0;
    let matureTotal = 0;
    let maturePass = 0;
    let revTotal = 0;
    let revPass = 0;

    for (const r of revRows) {
      const reviewedAt = Number(r.reviewed_at);
      const rating = Number(r.rating);
      const durationMs = Number(r.duration_ms || 0);
      const dayKey = toDayKey(getStartOfStudyDayMs(reviewedAt, rolloverHour));
      days.add(dayKey);

      const bucket = dayBuckets.get(dayKey) || { count: 0, durationMs: 0 };
      bucket.count += 1;
      bucket.durationMs += durationMs;
      dayBuckets.set(dayKey, bucket);

      if (reviewedAt >= sevenDaysAgo) {
        weeklyXp += rating >= 3 ? 12 : 6;
      }

      const schedBefore = r.scheduled_days_before !== null && r.scheduled_days_before !== undefined
        ? Number(r.scheduled_days_before)
        : null;
      const isMature =
        schedBefore !== null
          ? schedBefore >= 21
          : Number(r.state_before) === 2 && Number(r.elapsed_days) >= 21;

      if (isMature) {
        matureTotal += 1;
        if (rating >= 2) maturePass += 1;
      }
      if (Number(r.state_before) === 2) {
        revTotal += 1;
        if (rating >= 2) revPass += 1;
      }
    }

    let longestStreakDays = 0;
    let running = 0;
    const heatmap90d: HeatmapDay[] = [];
    for (let i = 364; i >= 0; i--) {
      const dayTs = shiftLocalDayMs(startOfToday, -i);
      const key = toDayKey(dayTs);
      const bucket = dayBuckets.get(key) || { count: 0, durationMs: 0 };
      if (i < 90) {
        heatmap90d.push({ date: key, count: bucket.count, durationMs: bucket.durationMs });
      }
      if (bucket.count > 0) {
        running += 1;
        if (running > longestStreakDays) longestStreakDays = running;
      } else if (i > 0) {
        running = 0;
      }
    }

    let currentStreakDays = 0;
    for (let i = 0; i < 365; i++) {
      const key = toDayKey(shiftLocalDayMs(startOfToday, -i));
      const hasCount = (dayBuckets.get(key)?.count || 0) > 0;
      if (hasCount) {
        currentStreakDays += 1;
      } else if (i === 0) {
        continue;
      } else {
        break;
      }
    }

    const trueRetentionPct =
      matureTotal > 0
        ? Math.round((maturePass / matureTotal) * 100)
        : revTotal > 0
          ? Math.round((revPass / revTotal) * 100)
          : 0;

    const metrics: CompactSocialMetrics = {
      days,
      weeklyXp,
      totalReviews: revRows.length,
      currentStreakDays,
      longestStreakDays,
      trueRetentionPct,
      matureCards: Number(matureRow?.cnt ?? 0),
      heatmap90d,
    };
    cache?.set(userId, metrics);
    return metrics;
  };

  const computeSharedFriendStreak = (daysA: Set<string>, daysB: Set<string>): number => {
    const now = new Date();
    const todayKey = toDayKey(now.getTime());
    const yesterdayKey = toDayKey(now.getTime() - 86_400_000);

    // Like Duolingo: streak stays alive today if both studied today OR both studied yesterday
    let cursorMs: number;
    if (daysA.has(todayKey) && daysB.has(todayKey)) {
      cursorMs = now.getTime();
    } else if (daysA.has(yesterdayKey) && daysB.has(yesterdayKey)) {
      cursorMs = now.getTime() - 86_400_000;
    } else {
      return 0;
    }

    let streak = 0;
    for (let i = 0; i < 3650; i++) {
      const k = toDayKey(cursorMs - i * 86_400_000);
      if (daysA.has(k) && daysB.has(k)) {
        streak += 1;
      } else {
        break;
      }
    }
    return streak;
  };

  const findUserMediaOnDisk = (userId: string, rawUrl?: string): string | null => {
    const fname = extractApiMediaFilename(rawUrl);
    if (!fname) return null;
    const safe = sanitizeMediaFilename(fname);
    if (!safe) return null;
    const userDir = path.resolve(db.paths.mediaDir, userId);
    const primary = path.resolve(userDir, safe);
    if (primary.startsWith(userDir + path.sep) && fs.existsSync(primary) && fs.statSync(primary).isFile()) {
      return primary;
    }
    return null;
  };

  const resolvePublicSocialMediaUrl = (
    targetUserId: string,
    kind: 'avatar' | 'banner',
    rawUrl: string | undefined,
    updatedAt: number,
    fallbackAsset: string
  ): string => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) return fallbackAsset;
    if (trimmed.startsWith('/assets/')) {
      return trimmed;
    }
    // Cap inline data URLs at 256 KB to prevent giant base64 DoS in social feeds
    if (trimmed.startsWith('data:image/') && trimmed.length <= 262_144) {
      return trimmed;
    }
    if (trimmed.includes('/api/media/')) {
      const diskPath = findUserMediaOnDisk(targetUserId, trimmed);
      if (diskPath) {
        return `/api/social/media/${encodeURIComponent(targetUserId)}/${kind}?v=${updatedAt || 1}`;
      }
      return fallbackAsset;
    }
    if (trimmed.startsWith('https://')) {
      return trimmed;
    }
    // Bare filename uploaded into user's media folder
    const diskPath = findUserMediaOnDisk(targetUserId, `/api/media/${trimmed}`);
    if (diskPath) {
      return `/api/social/media/${encodeURIComponent(targetUserId)}/${kind}?v=${updatedAt || 1}`;
    }
    return fallbackAsset;
  };

  const buildProfileSummary = (
    targetUserId: string,
    viewerUserId: string,
    caches?: {
      metrics?: Map<string, CompactSocialMetrics>;
      summaries?: Map<string, SocialProfileSummary>;
      createIfMissing?: boolean;
    }
  ): SocialProfileSummary | null => {
    const cachedSummary = caches?.summaries?.get(targetUserId);
    if (cachedSummary) return cachedSummary;

    const uRow = db.db
      .prepare('SELECT id, username, display_name, avatar_url, created_at FROM users WHERE id = ?')
      .get(targetUserId) as
      | {
          id: string;
          username: string;
          display_name: string;
          avatar_url: string;
          created_at: number;
        }
      | undefined;
    if (!uRow) return null;

    const settings = db.getSettings(targetUserId);
    const sRow = caches?.createIfMissing
      ? ensureSocialRow(targetUserId)
      : readSocialRowReadOnly(targetUserId, uRow.username, settings.profile?.bio || '');
    const metrics = computeCompactSocialMetrics(
      targetUserId,
      settings.gamification?.dayRolloverHour ?? 4,
      caches?.metrics
    );

    const followingCount = (
      db.db
        .prepare('SELECT COUNT(*) AS cnt FROM social_follows WHERE follower_id = ?')
        .get(targetUserId) as { cnt: number }
    ).cnt;
    const followersCount = (
      db.db
        .prepare('SELECT COUNT(*) AS cnt FROM social_follows WHERE following_id = ?')
        .get(targetUserId) as { cnt: number }
    ).cnt;
    const isFollowing = Boolean(
      db.db
        .prepare('SELECT 1 FROM social_follows WHERE follower_id = ? AND following_id = ?')
        .get(viewerUserId, targetUserId)
    );

    const totalXp = settings.gamification?.nookXp || 0;
    const displayName =
      settings.userName && settings.userName !== 'Estudante'
        ? settings.userName
        : uRow.display_name || uRow.username;
    const avatarUrl = resolvePublicSocialMediaUrl(
      targetUserId,
      'avatar',
      settings.profile?.avatarUrl || uRow.avatar_url,
      settings.updatedAt || 1,
      '/assets/kortex/avatar.svg'
    );
    const bannerUrl = resolvePublicSocialMediaUrl(
      targetUserId,
      'banner',
      settings.profile?.bannerUrl,
      settings.updatedAt || 1,
      '/assets/kortex/cover.svg'
    );

    const todayKey = toDayKey(
      getStartOfStudyDayMs(Date.now(), settings.gamification?.dayRolloverHour ?? 4)
    );

    const summary: SocialProfileSummary = {
      userId: targetUserId,
      username: uRow.username,
      handle: sRow.handle,
      displayName,
      avatarUrl,
      bannerUrl,
      bio: sRow.bio || settings.profile?.bio || '',
      isPublic: Boolean(sRow.is_public),
      league: computeLeagueFromXp(totalXp),
      joinedAt: Number(uRow.created_at),
      followingCount,
      followersCount,
      isFollowing,
      isMe: targetUserId === viewerUserId,
      stats: {
        currentStreakDays: metrics.currentStreakDays,
        longestStreakDays: metrics.longestStreakDays,
        studiedToday: metrics.days.has(todayKey),
        totalXp,
        weeklyXp: metrics.weeklyXp,
        trueRetentionPct: metrics.trueRetentionPct,
        totalReviews: metrics.totalReviews,
        matureCards: metrics.matureCards,
      },
      heatmap90d: metrics.heatmap90d,
    };
    caches?.summaries?.set(targetUserId, summary);
    return summary;
  };

  const getLightUserCards = (
    userIds: string[]
  ): Map<string, { userId: string; handle: string; displayName: string; avatarUrl: string }> => {
    const out = new Map<
      string,
      { userId: string; handle: string; displayName: string; avatarUrl: string }
    >();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return out;

    for (let i = 0; i < unique.length; i += 400) {
      const chunk = unique.slice(i, i + 400);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = db.db
        .prepare(
          `SELECT u.id AS user_id, u.username, u.display_name, u.avatar_url,
                  sp.handle, us.settings_json, us.updated_at AS settings_updated_at
           FROM users u
           LEFT JOIN social_profiles sp ON sp.user_id = u.id
           LEFT JOIN user_settings us ON us.user_id = u.id
           WHERE u.id IN (${placeholders})`
        )
        .all(...chunk) as Array<{
        user_id: string;
        username: string;
        display_name: string;
        avatar_url: string;
        handle: string | null;
        settings_json: string | null;
        settings_updated_at: number | null;
      }>;

      for (const r of rows) {
        let parsedSettings: { userName?: string; profile?: { avatarUrl?: string }; updatedAt?: number } = {};
        if (r.settings_json) {
          try {
            parsedSettings = JSON.parse(r.settings_json);
          } catch {
            // ignore malformed JSON
          }
        }
        const displayName =
          parsedSettings.userName && parsedSettings.userName !== 'Estudante'
            ? parsedSettings.userName
            : r.display_name || r.username;
        const avatarUrl = resolvePublicSocialMediaUrl(
          r.user_id,
          'avatar',
          parsedSettings.profile?.avatarUrl || r.avatar_url,
          Number(r.settings_updated_at || parsedSettings.updatedAt || 1),
          '/assets/kortex/avatar.svg'
        );
        out.set(r.user_id, {
          userId: r.user_id,
          handle: r.handle || sanitizeHandle(r.username || r.user_id, 'aluno'),
          displayName,
          avatarUrl,
        });
      }
    }
    return out;
  };

  // Serve a user's avatar or banner safely to authenticated viewers (fixes cross-user /api/media 404s)
  app.get<{ Params: { userId: string; kind: string } }>(
    '/api/social/media/:userId/:kind',
    async (req, reply) => {
      const viewer = requireAuth(req, reply);
      if (!viewer) return;
      const targetUserId = req.params.userId;
      const kind = req.params.kind === 'banner' ? 'banner' : 'avatar';
      const fallbackAsset =
        kind === 'banner'
          ? '/assets/kortex/cover.svg'
          : '/assets/kortex/avatar.svg';

      if (viewer.sub !== targetUserId) {
        const sRow = db.db
          .prepare('SELECT is_public FROM social_profiles WHERE user_id = ?')
          .get(targetUserId) as { is_public: number } | undefined;
        if (!sRow?.is_public) {
          return reply.redirect(fallbackAsset);
        }
      }

      const settings = db.getSettings(targetUserId);
      const uRow = db.db
        .prepare('SELECT avatar_url FROM users WHERE id = ?')
        .get(targetUserId) as { avatar_url?: string } | undefined;
      const rawUrl =
        kind === 'banner'
          ? settings.profile?.bannerUrl
          : settings.profile?.avatarUrl || uRow?.avatar_url;

      const diskPath =
        findUserMediaOnDisk(targetUserId, rawUrl) ||
        (rawUrl && !rawUrl.includes('/') ? findUserMediaOnDisk(targetUserId, `/api/media/${rawUrl}`) : null);

      if (!diskPath) {
        return reply.redirect(fallbackAsset);
      }

      reply.header('Cache-Control', 'private, max-age=300');
      reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
      reply.type(guessImageMime(diskPath));
      return reply.send(fs.createReadStream(diskPath));
    }
  );

  app.get('/api/social/overview', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;

    const reqCaches = {
      metrics: new Map<string, CompactSocialMetrics>(),
      summaries: new Map<string, SocialProfileSummary>(),
      createIfMissing: true,
    };

    const me = buildProfileSummary(user.sub, user.sub, reqCaches)!;
    const myDaysInfo = computeCompactSocialMetrics(user.sub, 4, reqCaches.metrics);
    const todayKey = toDayKey(getStartOfStudyDayMs(Date.now(), 4));

    const followingRows = db.db
      .prepare('SELECT following_id FROM social_follows WHERE follower_id = ? ORDER BY created_at DESC')
      .all(user.sub) as Array<{ following_id: string }>;
    const followerRows = db.db
      .prepare('SELECT follower_id FROM social_follows WHERE following_id = ? ORDER BY created_at DESC')
      .all(user.sub) as Array<{ follower_id: string }>;

    const followingSet = new Set(followingRows.map((r) => r.following_id));

    const following: SocialOverviewResponse['following'] = [];
    const friendStreaks: FriendStreakEntry[] = [];
    const leaderboardPool: Array<Omit<SocialLeaderboardEntry, 'rank'>> = [
      {
        userId: me.userId,
        handle: me.handle,
        displayName: me.displayName,
        avatarUrl: me.avatarUrl,
        league: me.league,
        weeklyXp: me.stats.weeklyXp,
        currentStreakDays: me.stats.currentStreakDays,
        isMe: true,
      },
    ];

    for (const row of followingRows) {
      const summary = buildProfileSummary(row.following_id, user.sub, {
        metrics: reqCaches.metrics,
        summaries: reqCaches.summaries,
      });
      if (!summary || !summary.isPublic) continue;

      const fDays = computeCompactSocialMetrics(row.following_id, 4, reqCaches.metrics);
      const sharedDays = computeSharedFriendStreak(myDaysInfo.days, fDays.days);

      following.push({
        userId: summary.userId,
        handle: summary.handle,
        displayName: summary.displayName,
        avatarUrl: summary.avatarUrl,
        league: summary.league,
        currentStreakDays: summary.stats.currentStreakDays,
        studiedToday: summary.stats.studiedToday,
      });

      friendStreaks.push({
        friendUserId: summary.userId,
        handle: summary.handle,
        displayName: summary.displayName,
        avatarUrl: summary.avatarUrl,
        league: summary.league,
        friendStreakDays: sharedDays,
        friendCurrentStreakDays: summary.stats.currentStreakDays,
        studiedTodayFriend: summary.stats.studiedToday,
        studiedTodayMe: myDaysInfo.days.has(todayKey),
        weeklyXp: summary.stats.weeklyXp,
      });

      leaderboardPool.push({
        userId: summary.userId,
        handle: summary.handle,
        displayName: summary.displayName,
        avatarUrl: summary.avatarUrl,
        league: summary.league,
        weeklyXp: summary.stats.weeklyXp,
        currentStreakDays: summary.stats.currentStreakDays,
        isMe: false,
      });
    }

    friendStreaks.sort(
      (a, b) => b.friendStreakDays - a.friendStreakDays || b.weeklyXp - a.weeklyXp
    );

    const weeklyLeaderboard: SocialLeaderboardEntry[] = leaderboardPool
      .sort((a, b) => b.weeklyXp - a.weeklyXp || b.currentStreakDays - a.currentStreakDays)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

    const nudgeRows = db.db
      .prepare(
        'SELECT id, from_user_id, kind, message, seen, created_at FROM social_nudges WHERE to_user_id = ? ORDER BY created_at DESC LIMIT 25'
      )
      .all(user.sub) as Array<{
      id: string;
      from_user_id: string;
      kind: 'encourage' | 'congrats' | 'streak_alert';
      message: string;
      seen: number;
      created_at: number;
    }>;

    // Batch-load lightweight user metadata for followers and nudges in 1 query (avoids N+1 revlog scans)
    const lightCards = getLightUserCards([
      ...followerRows.map((r) => r.follower_id),
      ...nudgeRows.map((n) => n.from_user_id),
    ]);

    const followers: SocialOverviewResponse['followers'] = [];
    for (const row of followerRows) {
      const card = lightCards.get(row.follower_id);
      if (!card) continue;
      followers.push({
        userId: card.userId,
        handle: card.handle,
        displayName: card.displayName,
        avatarUrl: card.avatarUrl,
        isFollowingBack: followingSet.has(card.userId),
      });
    }

    const nudges: SocialNudgeEntry[] = nudgeRows.map((n) => {
      const sender = lightCards.get(n.from_user_id);
      return {
        id: n.id,
        fromUserId: n.from_user_id,
        fromHandle: sender?.handle || 'amigo',
        fromDisplayName: sender?.displayName || 'Estudante',
        fromAvatarUrl: sender?.avatarUrl || '/assets/kortex/avatar.svg',
        kind: n.kind,
        message: n.message,
        seen: Boolean(n.seen),
        createdAt: Number(n.created_at),
      };
    });

    const response: SocialOverviewResponse = {
      me,
      friendStreaks,
      weeklyLeaderboard,
      nudges,
      following,
      followers,
    };
    return response;
  });

  app.patch('/api/social/profile', { schema: socialProfileSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;

    const current = ensureSocialRow(user.sub);
    const body = (req.body || {}) as {
      handle?: string;
      bio?: string;
      isPublic?: boolean;
      displayName?: string;
      avatarUrl?: string;
      bannerUrl?: string;
    };

    let nextHandle = current.handle;
    if (body.handle !== undefined) {
      const cleaned = sanitizeHandle(body.handle, current.handle);
      const conflict = db.db
        .prepare('SELECT user_id FROM social_profiles WHERE handle = ? AND user_id != ?')
        .get(cleaned, user.sub);
      if (conflict) {
        return reply.code(409).send({ error: 'Este @handle já está em uso por outro estudante.' });
      }
      nextHandle = cleaned;
    }

    const nextBio = body.bio !== undefined ? String(body.bio).slice(0, 180) : current.bio;
    const nextPublic = body.isPublic !== undefined ? (body.isPublic ? 1 : 0) : current.is_public;

    const now = Date.now();
    db.db
      .prepare(
        'UPDATE social_profiles SET handle = ?, bio = ?, is_public = ?, updated_at = ? WHERE user_id = ?'
      )
      .run(nextHandle, nextBio, nextPublic, now, user.sub);

    const currSettings = db.getSettings(user.sub);
    const nextSettings = {
      ...currSettings,
      ...(body.displayName?.trim() ? { userName: body.displayName.trim() } : {}),
      profile: {
        ...currSettings.profile!,
        bio: nextBio,
        ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl, avatarMode: 'image' as const } : {}),
        ...(body.bannerUrl !== undefined ? { bannerUrl: body.bannerUrl } : {}),
      },
      sectionUpdatedAt: {
        ...(currSettings.sectionUpdatedAt || {}),
        profile: Math.max(now, (currSettings.sectionUpdatedAt?.profile ?? 0) + 1),
      },
      updatedAt: Math.max(now, currSettings.updatedAt || 0),
    };
    db.saveSettings(user.sub, nextSettings);

    if (body.displayName?.trim()) {
      db.db
        .prepare('UPDATE users SET display_name = ? WHERE id = ?')
        .run(body.displayName.trim(), user.sub);
    }
    if (body.avatarUrl !== undefined) {
      db.db
        .prepare('UPDATE users SET avatar_url = ? WHERE id = ?')
        .run(body.avatarUrl, user.sub);
    }

    return { profile: buildProfileSummary(user.sub, user.sub) };
  });

  app.get('/api/social/search', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;

    const query = (req.query || {}) as { q?: string };
    const q = String(query.q || '')
      .trim()
      .toLowerCase()
      .replace(/^@+/, '');

    // Read-only SQL search (never mutates DB or iterates all users in JS)
    const escapedLike = q.replace(/[\\%_]/g, (m) => `\\${m}`);
    const likePattern = `%${escapedLike}%`;

    const publicRows = q
      ? (db.db
          .prepare(
            `SELECT sp.user_id
             FROM social_profiles sp
             JOIN users u ON u.id = sp.user_id
             LEFT JOIN user_settings us ON us.user_id = sp.user_id
             WHERE sp.is_public = 1
               AND sp.user_id != ?
               AND (
                 lower(sp.handle) LIKE ? ESCAPE '\\'
                 OR lower(u.username) LIKE ? ESCAPE '\\'
                 OR lower(u.display_name) LIKE ? ESCAPE '\\'
                 OR lower(coalesce(json_extract(us.settings_json, '$.userName'), '')) LIKE ? ESCAPE '\\'
               )
             ORDER BY sp.updated_at DESC
             LIMIT 25`
          )
          .all(user.sub, likePattern, likePattern, likePattern, likePattern) as Array<{
          user_id: string;
        }>)
      : (db.db
          .prepare(
            `SELECT sp.user_id
             FROM social_profiles sp
             JOIN users u ON u.id = sp.user_id
             WHERE sp.is_public = 1 AND sp.user_id != ?
             ORDER BY sp.updated_at DESC
             LIMIT 25`
          )
          .all(user.sub) as Array<{ user_id: string }>);

    const matches: SocialProfileSummary[] = [];
    for (const r of publicRows) {
      const summary = buildProfileSummary(r.user_id, user.sub);
      if (summary) matches.push(summary);
    }

    return { users: matches };
  });

  app.get('/api/social/users/:handleOrId', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { handleOrId } = req.params as { handleOrId: string };
    const clean = handleOrId.trim().replace(/^@+/, '').toLowerCase();

    const row =
      (db.db
        .prepare(
          'SELECT user_id FROM social_profiles WHERE lower(handle) = ? OR user_id = ? LIMIT 1'
        )
        .get(clean, handleOrId) as { user_id: string } | undefined) ||
      (db.db
        .prepare('SELECT id AS user_id FROM users WHERE lower(username) = ? OR id = ? LIMIT 1')
        .get(clean, handleOrId) as { user_id: string } | undefined);

    const targetId = row?.user_id || handleOrId;
    const summary = buildProfileSummary(targetId, user.sub);
    if (!summary) {
      return reply.code(404).send({ error: 'Perfil não encontrado.' });
    }
    if (!summary.isPublic && summary.userId !== user.sub) {
      return reply.code(403).send({
        error: 'Este perfil é privado.',
        restricted: true,
      });
    }
    return { profile: summary };
  });

  app.post('/api/social/follow/:targetUserId', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { targetUserId } = req.params as { targetUserId: string };
    if (targetUserId === user.sub) {
      return reply.code(400).send({ error: 'Você não pode seguir a si mesmo.' });
    }
    const target = buildProfileSummary(targetUserId, user.sub);
    if (!target || !target.isPublic) {
      return reply.code(403).send({ error: 'Só é possível seguir perfis públicos.' });
    }
    db.db
      .prepare(
        'INSERT OR IGNORE INTO social_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)'
      )
      .run(user.sub, targetUserId, Date.now());
    return { ok: true };
  });

  app.delete('/api/social/follow/:targetUserId', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { targetUserId } = req.params as { targetUserId: string };
    db.db
      .prepare('DELETE FROM social_follows WHERE follower_id = ? AND following_id = ?')
      .run(user.sub, targetUserId);
    return { ok: true };
  });

  app.post('/api/social/nudge/:targetUserId', { schema: socialNudgeSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { targetUserId } = req.params as { targetUserId: string };
    if (targetUserId === user.sub) {
      return reply.code(400).send({ error: 'Escolha um amigo para incentivar.' });
    }
    const target = buildProfileSummary(targetUserId, user.sub);
    if (!target || !target.isPublic) {
      return reply.code(403).send({ error: 'Este perfil não aceita incentivos públicos.' });
    }

    const body = (req.body || {}) as {
      kind?: 'encourage' | 'congrats' | 'streak_alert';
      message?: string;
    };
    const rawKind = body.kind;
    const kind: 'encourage' | 'congrats' | 'streak_alert' =
      rawKind === 'congrats' || rawKind === 'streak_alert' ? rawKind : 'encourage';
    const defaultMessages = {
      encourage: 'Bora manter nossa ofensiva de estudos hoje!',
      congrats: 'Mandou muito bem nas revisões de hoje!',
      streak_alert: 'Não deixe nossa ofensiva em dupla apagar hoje!',
    };
    const msg = String(body.message?.trim() || defaultMessages[kind]).slice(0, 140);

    db.db
      .prepare(
        'INSERT INTO social_nudges (id, from_user_id, to_user_id, kind, message, seen, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
      )
      .run(`ndg_${crypto.randomUUID().slice(0, 12)}`, user.sub, targetUserId, kind, msg, Date.now());

    return { ok: true };
  });

  app.post('/api/social/nudges/seen', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    db.db.prepare('UPDATE social_nudges SET seen = 1 WHERE to_user_id = ?').run(user.sub);
    return { ok: true };
  });
}
