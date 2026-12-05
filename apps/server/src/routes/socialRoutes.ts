import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type {
  FriendStreakEntry,
  SocialLeaderboardEntry,
  SocialLeagueTier,
  SocialNudgeEntry,
  SocialOverviewResponse,
  SocialProfileSummary,
} from '@kortex/shared';
import { sanitizeMediaFilename, type OmusubiDatabase } from '../db.js';
import { requireAuth } from '../auth.js';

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

  const getStudyDaySetAndWeeklyXp = (userId: string): { days: Set<string>; weeklyXp: number; totalReviews: number } => {
    const rows = db.db
      .prepare('SELECT rating, reviewed_at FROM revlog WHERE user_id = ?')
      .all(userId) as Array<{ rating: number; reviewed_at: number }>;
    const days = new Set<string>();
    const sevenDaysAgo = Date.now() - 7 * 86_400_000;
    let weeklyXp = 0;
    for (const r of rows) {
      days.add(toDayKey(Number(r.reviewed_at)));
      if (Number(r.reviewed_at) >= sevenDaysAgo) {
        weeklyXp += Number(r.rating) >= 3 ? 12 : 6;
      }
    }
    return { days, weeklyXp, totalReviews: rows.length };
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

  const buildProfileSummary = (targetUserId: string, viewerUserId: string): SocialProfileSummary | null => {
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

    const sRow = ensureSocialRow(targetUserId);
    const settings = db.getSettings(targetUserId);
    const dash = db.computeDashboardStats(targetUserId);
    const { days, weeklyXp, totalReviews } = getStudyDaySetAndWeeklyXp(targetUserId);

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

    const todayKey = toDayKey(Date.now());
    const heatmap90d = dash.heatmap.slice(-90);

    return {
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
        currentStreakDays: dash.currentStreakDays,
        longestStreakDays: dash.longestStreakDays,
        studiedToday: days.has(todayKey),
        totalXp,
        weeklyXp,
        trueRetentionPct: dash.trueRetentionPct,
        totalReviews,
        matureCards: dash.maturityBreakdown.matureCards,
      },
      heatmap90d,
    };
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

    const me = buildProfileSummary(user.sub, user.sub)!;
    const myDaysInfo = getStudyDaySetAndWeeklyXp(user.sub);
    const todayKey = toDayKey(Date.now());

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
      const summary = buildProfileSummary(row.following_id, user.sub);
      if (!summary || !summary.isPublic) continue;

      const fDays = getStudyDaySetAndWeeklyXp(row.following_id);
      const sharedDays = computeSharedFriendStreak(myDaysInfo.days, fDays.days);

      following.push({
        userId: summary.userId,
        handle: summary.handle,
        displayName: summary.displayName,
        avatarUrl: summary.avatarUrl,
        league: summary.league,
        currentStreakDays: summary.stats.currentStreakDays,
        studiedToday: fDays.days.has(todayKey),
      });

      friendStreaks.push({
        friendUserId: summary.userId,
        handle: summary.handle,
        displayName: summary.displayName,
        avatarUrl: summary.avatarUrl,
        league: summary.league,
        friendStreakDays: sharedDays,
        friendCurrentStreakDays: summary.stats.currentStreakDays,
        studiedTodayFriend: fDays.days.has(todayKey),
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

    const followers: SocialOverviewResponse['followers'] = [];
    for (const row of followerRows) {
      const summary = buildProfileSummary(row.follower_id, user.sub);
      if (!summary) continue;
      followers.push({
        userId: summary.userId,
        handle: summary.handle,
        displayName: summary.displayName,
        avatarUrl: summary.avatarUrl,
        isFollowingBack: followingSet.has(summary.userId),
      });
    }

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

    const nudges: SocialNudgeEntry[] = nudgeRows.map((n) => {
      const sender = buildProfileSummary(n.from_user_id, user.sub);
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

  app.patch('/api/social/profile', async (req, reply) => {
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

    db.db
      .prepare(
        'UPDATE social_profiles SET handle = ?, bio = ?, is_public = ?, updated_at = ? WHERE user_id = ?'
      )
      .run(nextHandle, nextBio, nextPublic, Date.now(), user.sub);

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

    // Ensure all users have a social row so public ones can be discovered
    const allUserIds = db.db.prepare('SELECT id FROM users').all() as Array<{ id: string }>;
    for (const u of allUserIds) {
      ensureSocialRow(u.id);
    }

    const publicRows = db.db
      .prepare(
        `SELECT sp.user_id
         FROM social_profiles sp
         JOIN users u ON u.id = sp.user_id
         WHERE sp.is_public = 1 AND sp.user_id != ?`
      )
      .all(user.sub) as Array<{ user_id: string }>;

    const matches: SocialProfileSummary[] = [];
    for (const r of publicRows) {
      const summary = buildProfileSummary(r.user_id, user.sub);
      if (!summary) continue;
      if (
        !q ||
        summary.handle.toLowerCase().includes(q) ||
        summary.displayName.toLowerCase().includes(q) ||
        summary.username.toLowerCase().includes(q)
      ) {
        matches.push(summary);
      }
      if (matches.length >= 25) break;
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

  app.post('/api/social/nudge/:targetUserId', async (req, reply) => {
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
