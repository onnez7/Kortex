import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { zipSync } from 'fflate';
import protobuf from 'protobufjs';
import { createServer } from '../index.js';
import { getJwtSecret } from '../auth.js';
import { ZipFileReader } from '../apkg/zipReader.js';

test('Server E2E: Auth, FSRS Review, Delta Sync, Legacy .apkg Roundtrip & Modern anki21b Zstd Import', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omusubi-test-'));
  const { app, db } = await createServer({ dataDir: tempDir, logger: false });

  try {
    // 1. Healthcheck
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(health.statusCode, 200);

    // 2. Login as default bootstrapped admin
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'omusubi123' },
    });
    assert.equal(loginRes.statusCode, 200);
    const { token } = loginRes.json() as { token: string };
    const authHeaders = { authorization: `Bearer ${token}` };

    // 3. Bootstrap check
    const bootRes = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: authHeaders,
    });
    assert.equal(bootRes.statusCode, 200);
    const boot = bootRes.json() as { cards: Array<{ id: string }>; decks: Array<{ id: string }> };
    assert.ok(boot.cards.length >= 3);

    // 4. Submit an FSRS Review & verify stats + XP increment
    const revRes = await app.inject({
      method: 'POST',
      url: '/api/reviews',
      headers: authHeaders,
      payload: { cardId: boot.cards[0].id, rating: 3, durationMs: 3500 },
    });
    assert.equal(revRes.statusCode, 200);
    const revBody = revRes.json() as {
      xpGained: number;
      stats: { studiedToday: number; currentStreakDays: number };
    };
    assert.equal(revBody.xpGained, 12);
    assert.equal(revBody.stats.studiedToday, 1);
    assert.equal(revBody.stats.currentStreakDays, 1);

    // 5. Export Collection to `.apkg` via streaming and re-import into a second user (Legacy format roundtrip)
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/apkg/export',
      headers: authHeaders,
    });
    assert.equal(exportRes.statusCode, 200);
    const exportedApkgBuf = exportRes.rawPayload;
    assert.ok(exportedApkgBuf.length > 200);
    assert.equal(Number(exportRes.headers['content-length']), exportedApkgBuf.length);

    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'homelab_user', password: 'secretpassword' },
    });
    assert.equal(regRes.statusCode, 200);
    const user2Token = (regRes.json() as { token: string }).token;
    const user2Headers = { authorization: `Bearer ${user2Token}` };

    // Upload via Chunked Upload Pipeline (simulating Cloudflare Tunnel chunked upload)
    const initUp = await app.inject({
      method: 'POST',
      url: '/api/apkg/upload/init',
      headers: user2Headers,
      payload: {},
    });
    const { uploadId } = initUp.json() as { uploadId: string };

    const chunkUp = await app.inject({
      method: 'POST',
      url: `/api/apkg/upload/chunk?uploadId=${uploadId}&index=0`,
      headers: {
        ...user2Headers,
        'content-type': 'application/octet-stream',
      },
      payload: exportedApkgBuf,
    });
    assert.equal(chunkUp.statusCode, 200);

    const completeUp = await app.inject({
      method: 'POST',
      url: '/api/apkg/upload/complete',
      headers: user2Headers,
      payload: { uploadId, preserveScheduling: true, deckPrefix: 'Importado' },
    });
    assert.equal(completeUp.statusCode, 200);
    const legacyResult = completeUp.json() as {
      importedNotes: number;
      importedCards: number;
      packageVersion: string;
    };
    assert.equal(legacyResult.packageVersion, 'legacy1');
    assert.ok(legacyResult.importedNotes >= 2);
    assert.ok(legacyResult.importedCards >= 3);

    // 6. Build & Import a genuine Modern Anki 23.10+ `anki21b` Package (Zstandard + Protobuf Schema v18 + WITHOUT ROWID + COLLATE unicase + Zstd Media)
    const tempV18Path = path.join(tempDir, 'synth-v18.sqlite');
    const v18Db = new DatabaseSync(tempV18Path);
    v18Db.exec(`
      CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
      INSERT INTO col VALUES (1, 1700000000, 1700000000, 1700000000, 18, 0, 0, 0, '{}', '{}', '{}', '{}', '{}');
      CREATE TABLE notetypes (id integer primary key not null, name text not null collate nocase , mtime_secs integer not null, usn integer not null, config blob not null);
      CREATE INDEX idx_notetypes_name ON notetypes (name);
      CREATE TABLE fields (ntid integer not null, ord integer not null, name text not null collate nocase , config blob not null, primary key (ntid, ord)) WITHOUT ROWID;
      CREATE INDEX idx_fields_name_ntid ON fields (name, ntid);
      CREATE TABLE templates (ntid integer not null, ord integer not null, name text not null collate nocase , mtime_secs integer not null, usn integer not null, config blob not null, primary key (ntid, ord)) WITHOUT ROWID;
      CREATE INDEX idx_templates_name_ntid ON templates (name, ntid);
      CREATE TABLE decks (id integer primary key not null, name text not null collate nocase , mtime_secs integer not null, usn integer not null, common blob not null, kind blob not null);
      CREATE UNIQUE INDEX idx_decks_name ON decks (name);
      CREATE TABLE tags (tag text not null primary key collate nocase , usn integer not null, collapsed boolean not null, config blob null) WITHOUT ROWID;
      CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
      CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
    `);

    const protoRoot = protobuf.Root.fromJSON({
      nested: {
        PackageMetadata: { fields: { version: { type: 'int32', id: 1 } } },
        MediaEntry: {
          fields: {
            name: { type: 'string', id: 1 },
            size: { type: 'uint32', id: 2 },
            sha1: { type: 'bytes', id: 3 },
          },
        },
        MediaEntries: { fields: { entries: { rule: 'repeated', type: 'MediaEntry', id: 1 } } },
        NotetypeConfig: { fields: { kind: { type: 'int32', id: 1 }, css: { type: 'string', id: 3 } } },
        TemplateConfig: {
          fields: { qFormat: { type: 'string', id: 1 }, aFormat: { type: 'string', id: 2 } },
        },
      },
    });

    const ntCfgBytes = protoRoot
      .lookupType('NotetypeConfig')
      .encode({ kind: 0, css: '.card { color: #fff; }' })
      .finish();
    const tmplCfgBytes = protoRoot
      .lookupType('TemplateConfig')
      .encode({ qFormat: '{{Kanji}}', aFormat: '{{FrontSide}}<hr>{{Significado}}' })
      .finish();

    v18Db.prepare('INSERT INTO notetypes VALUES (9901, ?, 0, 0, ?)').run('Kanji V18', ntCfgBytes);
    v18Db.prepare('INSERT INTO fields VALUES (9901, 0, ?, X\'00\')').run('Kanji');
    v18Db.prepare('INSERT INTO fields VALUES (9901, 1, ?, X\'00\')').run('Significado');
    v18Db.prepare('INSERT INTO templates VALUES (9901, 0, ?, 0, 0, ?)').run('Card 1', tmplCfgBytes);
    // Anki v18 uses \x1f separator in deck names!
    v18Db
      .prepare("INSERT INTO decks VALUES (8801, ?, 0, 0, X'00', X'00')")
      .run('Japonês\x1fJLPT N5');
    v18Db
      .prepare('INSERT INTO notes VALUES (7701, ?, 9901, 0, 0, ?, ?, ?, 0, 0, ?)')
      .run('guid_anki21b_test', ' jlpt ', 'お握り <img src="onigiri.svg">\x1fBolinho de arroz', 'お握り', '');
    v18Db
      .prepare('INSERT INTO cards VALUES (6601, 7701, 8801, 0, 0, 0, 2, 2, 10, 14, 2500, 5, 0, 0, 0, 0, 0, ?)')
      .run('{"s":18.5,"d":4.2}');
    v18Db.close();

    // Patch schema in raw SQLite bytes to exact Rust `COLLATE unicase` so tests enforce `no query solution` handling!
    const rawPrePatch = fs.readFileSync(tempV18Path);
    const rawV18Sqlite = Buffer.from(
      rawPrePatch.toString('latin1').replaceAll('collate nocase ', 'COLLATE unicase'),
      'latin1'
    );
    const zstdSqlite = zlib.zstdCompressSync(rawV18Sqlite);

    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
    const audio2Bytes = Buffer.from('FAKE_MP3_UNIQUE_SECOND_AUDIO_BYTES_0123456789', 'utf8');
    const zstdMedia0 = zlib.zstdCompressSync(svgBytes);
    const zstdMedia1 = zlib.zstdCompressSync(audio2Bytes);

    const metaBytes = protoRoot.lookupType('PackageMetadata').encode({ version: 3 }).finish();
    const mediaProtoBytes = protoRoot
      .lookupType('MediaEntries')
      .encode({
        entries: [
          { name: 'onigiri.svg', size: svgBytes.length, sha1: Buffer.alloc(20, 1) },
          { name: 'audio2.mp3', size: audio2Bytes.length, sha1: Buffer.alloc(20, 2) },
        ],
      })
      .finish();
    const zstdMediaMap = zlib.zstdCompressSync(Buffer.from(mediaProtoBytes));

    const anki21bZip = Buffer.from(
      zipSync({
        meta: metaBytes,
        'collection.anki21b': new Uint8Array(zstdSqlite),
        media: new Uint8Array(zstdMediaMap),
        '0': new Uint8Array(zstdMedia0),
        '1': new Uint8Array(zstdMedia1),
      })
    );

    // Upload via init/chunk/complete in ASYNC WORKER THREAD mode + poll status!
    const init21b = await app.inject({
      method: 'POST',
      url: '/api/apkg/upload/init',
      headers: user2Headers,
      payload: {},
    });
    const up21bId = (init21b.json() as { uploadId: string }).uploadId;
    await app.inject({
      method: 'POST',
      url: `/api/apkg/upload/chunk?uploadId=${up21bId}&index=0`,
      headers: { ...user2Headers, 'content-type': 'application/octet-stream' },
      payload: anki21bZip,
    });
    const fin21bAsync = await app.inject({
      method: 'POST',
      url: '/api/apkg/upload/complete',
      headers: user2Headers,
      payload: { uploadId: up21bId, preserveScheduling: true, async: true },
    });
    assert.equal(fin21bAsync.statusCode, 200);
    const { jobId } = fin21bAsync.json() as { async: boolean; jobId: string };
    assert.ok(jobId.startsWith('imp_'));

    type ApkgResult = {
      packageVersion: string;
      importedNotes: number;
      importedCards: number;
      importedMedia: number;
    };
    let res21b: ApkgResult | null = null;

    for (let attempt = 0; attempt < 40; attempt++) {
      await new Promise((r) => setTimeout(r, 80));
      const stRes = await app.inject({
        method: 'GET',
        url: `/api/apkg/upload/status/${jobId}`,
        headers: user2Headers,
      });
      assert.equal(stRes.statusCode, 200);
      const stBody = stRes.json() as {
        status: string;
        result?: ApkgResult;
        error?: string;
      };
      if (stBody.status === 'error') {
        assert.fail(`Worker failed: ${stBody.error}`);
      }
      if (stBody.status === 'done' && stBody.result) {
        res21b = stBody.result;
        break;
      }
    }
    if (!res21b) { assert.fail('Async APKG Worker Thread must finish cleanly'); return; }
    assert.equal(res21b.packageVersion, 'anki21b');
    assert.equal(res21b.importedNotes, 1);
    assert.equal(res21b.importedCards, 1);
    assert.equal(res21b.importedMedia, 2);

    // Verify media is served (including HTTP 206 Range streaming and distinct bytes for entries 0 & 1!) & deck hierarchy normalized \x1f -> ::
    const mediaGet = await app.inject({
      method: 'GET',
      url: '/api/media/onigiri.svg',
      headers: user2Headers,
    });
    assert.equal(mediaGet.statusCode, 200);
    assert.match(mediaGet.body, /<svg/);

    const media2Get = await app.inject({
      method: 'GET',
      url: '/api/media/audio2.mp3',
      headers: user2Headers,
    });
    assert.equal(media2Get.statusCode, 200);
    assert.equal(media2Get.body, 'FAKE_MP3_UNIQUE_SECOND_AUDIO_BYTES_0123456789');

    const mediaRangeGet = await app.inject({
      method: 'GET',
      url: '/api/media/onigiri.svg',
      headers: { ...user2Headers, range: 'bytes=0-9' },
    });
    assert.equal(mediaRangeGet.statusCode, 206);
    assert.match(String(mediaRangeGet.headers['content-range'] || ''), /^bytes 0-9\//);

    // 7. Delta Sync check
    const syncRes = await app.inject({
      method: 'POST',
      url: '/api/sync',
      headers: user2Headers,
      payload: {
        clientId: 'test-mobile',
        lastSyncUsn: 0,
        changes: {
          decks: [],
          notetypes: [],
          notes: [],
          cards: [],
          revlogs: [],
          hashiNotes: [],
        },
      },
    });
    assert.equal(syncRes.statusCode, 200);
    const syncPull = syncRes.json() as {
      changes: { decks: Array<{ name: string }>; cards: Array<{ stability: number }> };
    };
    assert.ok(syncPull.changes.decks.some((d) => d.name === 'Japonês::JLPT N5'));
    assert.ok(syncPull.changes.cards.some((c) => c.stability === 18.5));

    // Delete the imported root deck (`Japonês`), verify bootstrap is empty of it, then re-import the exact same .apkg!
    const rootJpDeck = syncPull.changes.decks.find((d) => d.name === 'Japonês') as
      | { id: string; name: string }
      | undefined;
    assert.ok(rootJpDeck);
    const delDeckRes = await app.inject({
      method: 'DELETE',
      url: `/api/decks/${rootJpDeck.id}`,
      headers: user2Headers,
    });
    assert.equal(delDeckRes.statusCode, 200);

    const reInit = await app.inject({
      method: 'POST',
      url: '/api/apkg/upload/init',
      headers: user2Headers,
      payload: {},
    });
    const reUpId = (reInit.json() as { uploadId: string }).uploadId;
    await app.inject({
      method: 'POST',
      url: `/api/apkg/upload/chunk?uploadId=${reUpId}&index=0`,
      headers: { ...user2Headers, 'content-type': 'application/octet-stream' },
      payload: anki21bZip,
    });
    const reComplete = await app.inject({
      method: 'POST',
      url: '/api/apkg/upload/complete',
      headers: user2Headers,
      payload: { uploadId: reUpId, preserveScheduling: true, async: false },
    });
    assert.equal(reComplete.statusCode, 200);
    const reBody = reComplete.json() as ApkgResult & { importedDecks: number };
    assert.ok(reBody.importedDecks >= 1);
    assert.ok(reBody.importedNotes >= 1);
    assert.ok(reBody.importedCards >= 1);
    const bootAfterReimport = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: user2Headers,
    });
    assert.equal(bootAfterReimport.statusCode, 200);
    const bootJson = bootAfterReimport.json() as {
      decks: Array<{ id: string; name: string }>;
      cards: Array<{ deckId: string }>;
    };
    assert.ok(bootJson.decks.some((d) => d.name === 'Japonês::JLPT N5'));
    const activeDeckIdSet = new Set(bootJson.decks.map((d) => d.id));
    assert.equal(bootJson.cards.filter((c) => !activeDeckIdSet.has(c.deckId)).length, 0);

    // 8. Deck Configs, CSV Batch Import, Full 12-Chart Stats & DB Integrity Check
    const csvRes = await app.inject({
      method: 'POST',
      url: '/api/csv/import',
      headers: authHeaders,
      payload: {
        deckId: boot.decks[0].id,
        notetypeId: 'nt-basic',
        rows: [
          { fields: ['Pergunta CSV 1', 'Resposta CSV 1'], tags: ['csv'] },
          { fields: ['Pergunta CSV 2', 'Resposta CSV 2'], tags: ['csv'] },
        ],
      },
    });
    assert.equal(csvRes.statusCode, 200);
    assert.equal((csvRes.json() as { importedNotes: number }).importedNotes, 2);

    const fullStatsRes = await app.inject({
      method: 'GET',
      url: '/api/stats/full?rangeDays=30',
      headers: authHeaders,
    });
    assert.equal(fullStatsRes.statusCode, 200);
    assert.equal((fullStatsRes.json() as { hourlyBreakdown: unknown[] }).hourlyBreakdown.length, 24);

    const dbCheckRes = await app.inject({
      method: 'POST',
      url: '/api/maintenance/check-db',
      headers: authHeaders,
      payload: {},
    });
    assert.equal(dbCheckRes.statusCode, 200);
    assert.equal((dbCheckRes.json() as { integrityOk: boolean }).integrityOk, true);

    // 9. Anti-Bot Honeypot & Orizn Academy Registration Lock checks
    const botRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'omusubi123', botTrap: 'http://spam.bot' },
    });
    assert.equal(botRes.statusCode, 403);

    // 10. Duolingo-Style Social Profile (Privacy Gate, Public Search, Follow, Shared Friend Streak & Nudge)
    // By default user2 (`homelab_user`) is private -> admin cannot view user2's profile
    const privGet = await app.inject({
      method: 'GET',
      url: '/api/social/users/homelab_user',
      headers: authHeaders,
    });
    assert.equal(privGet.statusCode, 403);

    // Make both admin and user2 public + record a review for user2 today so BOTH studied today!
    await app.inject({
      method: 'PATCH',
      url: '/api/social/profile',
      headers: authHeaders,
      payload: { handle: 'roni_sensei', bio: 'Criador Orizn', isPublic: true },
    });
    await app.inject({
      method: 'PATCH',
      url: '/api/social/profile',
      headers: user2Headers,
      payload: { handle: 'amigo_anki', bio: 'Estudando todos os dias', isPublic: true },
    });

    const u2Boot = (
      await app.inject({ method: 'GET', url: '/api/bootstrap', headers: user2Headers })
    ).json() as { cards: Array<{ id: string }>; user?: { id: string } };
    await app.inject({
      method: 'POST',
      url: '/api/reviews',
      headers: user2Headers,
      payload: { cardId: u2Boot.cards[0].id, rating: 4, durationMs: 2500 },
    });

    const silentRegRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'silent_observer', password: 'secretpassword' },
    });
    assert.equal(silentRegRes.statusCode, 200);
    const silentUserId = (silentRegRes.json() as { user: { id: string } }).user.id;
    const silentBefore = db.db
      .prepare('SELECT COUNT(*) AS cnt FROM social_profiles WHERE user_id = ?')
      .get(silentUserId) as { cnt: number };
    assert.equal(silentBefore.cnt, 0);

    const pubSearch = await app.inject({
      method: 'GET',
      url: '/api/social/search?q=amigo_anki',
      headers: authHeaders,
    });
    assert.equal(pubSearch.statusCode, 200);
    const foundFriend = (pubSearch.json() as { users: Array<{ userId: string; handle: string }> })
      .users[0];
    assert.equal(foundFriend.handle, 'amigo_anki');

    // GET /api/social/search MUST stay read-only and never auto-insert social_profiles rows
    const silentAfter = db.db
      .prepare('SELECT COUNT(*) AS cnt FROM social_profiles WHERE user_id = ?')
      .get(silentUserId) as { cnt: number };
    assert.equal(silentAfter.cnt, 0);

    const followRes = await app.inject({
      method: 'POST',
      url: `/api/social/follow/${foundFriend.userId}`,
      headers: authHeaders,
      payload: {},
    });
    assert.equal(followRes.statusCode, 200);

    const nudgeRes = await app.inject({
      method: 'POST',
      url: `/api/social/nudge/${foundFriend.userId}`,
      headers: authHeaders,
      payload: { kind: 'congrats' },
    });
    assert.equal(nudgeRes.statusCode, 200);

    const socialOv = await app.inject({
      method: 'GET',
      url: '/api/social/overview',
      headers: authHeaders,
    });
    assert.equal(socialOv.statusCode, 200);
    const ovJson = socialOv.json() as {
      friendStreaks: Array<{ friendStreakDays: number; avatarUrl: string }>;
      weeklyLeaderboard: Array<{ handle: string }>;
    };
    assert.equal(ovJson.friendStreaks.length, 1);
    assert.equal(ovJson.friendStreaks[0].friendStreakDays, 1);
    assert.equal(ovJson.weeklyLeaderboard.length, 2);

    // Cross-user public avatar serving must work without 404 even when friend uploaded a private /api/media avatar
    db.registerMediaFile(
      foundFriend.userId,
      'friend_pic.png',
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      'image/png'
    );
    const patchFriendAvatar = await app.inject({
      method: 'PATCH',
      url: '/api/social/profile',
      headers: user2Headers,
      payload: { avatarUrl: '/api/media/friend_pic.png' },
    });
    assert.equal(patchFriendAvatar.statusCode, 200);
    const socialOvAfterAvatar = await app.inject({
      method: 'GET',
      url: '/api/social/overview',
      headers: authHeaders,
    });
    const friendAvatarUrl = (
      socialOvAfterAvatar.json() as { friendStreaks: Array<{ avatarUrl: string }> }
    ).friendStreaks[0].avatarUrl;
    assert.ok(friendAvatarUrl.startsWith('/api/social/media/'));
    const fetchFriendAvatar = await app.inject({
      method: 'GET',
      url: friendAvatarUrl,
      headers: authHeaders,
    });
    assert.equal(fetchFriendAvatar.statusCode, 200);

    // 11. Manual-Only AnkiWeb Sync Bridge Cooldown Enforcement (60s anti-IP-ban guard)
    process.env.OMUSUBI_TEST_ANKIWEB = '1';
    const awConn = await app.inject({
      method: 'POST',
      url: '/api/ankiweb/connect',
      headers: authHeaders,
      payload: {
        username: 'roni@ankiweb.example',
        password: 'secret',
        mockHkeyForTest: 'hkey_test_123456',
      },
    });
    assert.equal(awConn.statusCode, 200);
    assert.equal((awConn.json() as { connected: boolean }).connected, true);

    // Immediate manual pull right after last_sync_at MUST return 429 cooldown!
    const awCooldown = await app.inject({
      method: 'POST',
      url: '/api/ankiweb/pull',
      headers: authHeaders,
      payload: {},
    });
    assert.equal(awCooldown.statusCode, 429);
    delete process.env.OMUSUBI_TEST_ANKIWEB;

    // 12. Server-backed Bug Reports (Admin sees all; regular users only see their own and get 403 on PATCH/DELETE)
    const userBugPost = await app.inject({
      method: 'POST',
      url: '/api/bug-reports',
      headers: user2Headers,
      payload: {
        category: 'audio',
        title: 'Áudio não toca no teste',
        description: 'Detalhes reproduzidos no card 1.',
      },
    });
    assert.equal(userBugPost.statusCode, 200);
    const createdBug = (userBugPost.json() as { report: { id: string } }).report;

    const userBugList = await app.inject({
      method: 'GET',
      url: '/api/bug-reports',
      headers: user2Headers,
    });
    assert.equal(userBugList.statusCode, 200);
    const uBugBody = userBugList.json() as { isAdmin: boolean; reports: Array<{ id: string }> };
    assert.equal(uBugBody.isAdmin, false);
    assert.ok(uBugBody.reports.some((r) => r.id === createdBug.id));

    const userPatchForbidden = await app.inject({
      method: 'PATCH',
      url: `/api/bug-reports/${createdBug.id}`,
      headers: user2Headers,
      payload: { status: 'resolved' },
    });
    assert.equal(userPatchForbidden.statusCode, 403);

    const adminBugList = await app.inject({
      method: 'GET',
      url: '/api/bug-reports',
      headers: authHeaders,
    });
    assert.equal(adminBugList.statusCode, 200);
    const aBugBody = adminBugList.json() as { isAdmin: boolean; reports: Array<{ id: string }> };
    assert.equal(aBugBody.isAdmin, true);
    assert.ok(aBugBody.reports.some((r) => r.id === createdBug.id));

    const adminPatch = await app.inject({
      method: 'PATCH',
      url: `/api/bug-reports/${createdBug.id}`,
      headers: authHeaders,
      payload: { status: 'resolved' },
    });
    assert.equal(adminPatch.statusCode, 200);

    const adminDel = await app.inject({
      method: 'DELETE',
      url: `/api/bug-reports/${createdBug.id}`,
      headers: authHeaders,
    });
    assert.equal(adminDel.statusCode, 200);

    // 13. Course Deck Sharing by Link (create, public unauthenticated preview, student import + media, idempotent GUID skip, bulk subdecks, revoke)
    const courseRootId = 'deck-curso-mv';
    const lesson1Id = 'deck-curso-mv-aula1';
    const lesson2Id = 'deck-curso-mv-aula2';
    const mvNoteId = 'note-mv-aula1-01';
    const mvCardId = 'card-mv-aula1-01';
    const mvAudioName = 'mv_aula1_example.mp3';
    const adminRow = db.db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get('admin') as { id: string };

    db.registerMediaFile(adminRow.id, mvAudioName, Buffer.from('ID3-FAKE-AUDIO-BYTES'), 'audio/mpeg');
    const coursePush = await app.inject({
      method: 'POST',
      url: '/api/sync',
      headers: authHeaders,
      payload: {
        lastSyncUsn: 0,
        changes: {
          decks: [
          {
            id: courseRootId,
            name: 'Curso Mairo Vergara',
            description: 'Curso completo',
            icon: '',
            accentColor: '',
            favorite: false,
            newLimitPerDay: 20,
            reviewLimitPerDay: 200,
            deleted: false,
            updatedAt: Date.now(),
            usn: 0,
          },
          {
            id: lesson1Id,
            name: 'Curso Mairo Vergara::Aula 01',
            description: 'Primeira aula',
            icon: '',
            accentColor: '',
            favorite: false,
            newLimitPerDay: 20,
            reviewLimitPerDay: 200,
            deleted: false,
            updatedAt: Date.now(),
            usn: 0,
          },
          {
            id: lesson2Id,
            name: 'Curso Mairo Vergara::Aula 02',
            description: 'Segunda aula',
            icon: '',
            accentColor: '',
            favorite: false,
            newLimitPerDay: 20,
            reviewLimitPerDay: 200,
            deleted: false,
            updatedAt: Date.now(),
            usn: 0,
          },
        ],
        notetypes: [],
        notes: [
          {
            id: mvNoteId,
            guid: 'guid-mv-aula1-01',
            notetypeId: 'basic',
            fields: [`I speak English [sound:${mvAudioName}]`, 'Eu falo inglês'],
            tags: ['mairo', 'aula-01'],
            deleted: false,
            updatedAt: Date.now(),
            usn: 0,
          },
          {
            id: 'note-mv-aula2-01',
            guid: 'guid-mv-aula2-01',
            notetypeId: 'basic',
            fields: ['How are you?', 'Como vai você?'],
            tags: ['mairo', 'aula-02'],
            deleted: false,
            updatedAt: Date.now(),
            usn: 0,
          },
        ],
        cards: [
          {
            id: mvCardId,
            noteId: mvNoteId,
            deckId: lesson1Id,
            ord: 0,
            state: 2,
            due: Date.now() + 86400_000,
            stability: 12,
            difficulty: 3.5,
            elapsedDays: 5,
            scheduledDays: 10,
            reps: 4,
            lapses: 1,
            flags: 2,
            suspended: false,
            buried: false,
            deleted: false,
            updatedAt: Date.now(),
            usn: 0,
          },
          {
            id: 'card-mv-aula2-01',
            noteId: 'note-mv-aula2-01',
            deckId: lesson2Id,
            ord: 0,
            state: 0,
            due: Date.now(),
            stability: 0,
            difficulty: 0,
            elapsedDays: 0,
            scheduledDays: 0,
            reps: 0,
            lapses: 0,
            flags: 0,
            suspended: false,
            buried: false,
            deleted: false,
            updatedAt: Date.now(),
            usn: 0,
          },
        ],
        revlogs: [],
        hashiNotes: [],
        },
      },
    });
    assert.equal(coursePush.statusCode, 200);

    const createShareRes = await app.inject({
      method: 'POST',
      url: '/api/shares',
      headers: authHeaders,
      payload: {
        deckId: lesson1Id,
        title: 'Aula 01 — Verbo To Be',
        defaultParentPrefix: 'Curso Mairo Vergara',
        includeSubdecks: true,
      },
    });
    assert.equal(createShareRes.statusCode, 200);
    const createdShare = (createShareRes.json() as {
      ok: boolean;
      share: { code: string; cardCount: number; mediaCount: number };
    }).share;
    assert.ok(createdShare.code.startsWith('sh_'));
    assert.equal(createdShare.cardCount, 1);
    assert.equal(createdShare.mediaCount, 1);

    // Public unauthenticated preview must work for WebAuthGate + return public Cache-Control
    const publicPreview = await app.inject({
      method: 'GET',
      url: `/api/shares/${createdShare.code}`,
    });
    assert.equal(publicPreview.statusCode, 200);
    assert.equal(publicPreview.headers['cache-control'], 'public, max-age=30');
    assert.equal(
      (publicPreview.json() as { share: { title: string; cardCount: number } }).share.title,
      'Aula 01 — Verbo To Be'
    );

    // Syncing a new card to the shared deck MUST invalidate cached summary via ownerUsn!
    const cacheInvalidationPush = await app.inject({
      method: 'POST',
      url: '/api/sync',
      headers: authHeaders,
      payload: {
        lastSyncUsn: 0,
        changes: {
          decks: [],
          notetypes: [],
          notes: [
            {
              id: 'note-mv-aula1-02',
              guid: 'guid-mv-aula1-02',
              notetypeId: 'basic',
              fields: ['You are welcome', 'De nada'],
              tags: ['mairo', 'aula-01'],
              deleted: false,
              updatedAt: Date.now(),
              usn: 0,
            },
          ],
          cards: [
            {
              id: 'card-mv-aula1-02',
              noteId: 'note-mv-aula1-02',
              deckId: lesson1Id,
              ord: 0,
              state: 0,
              due: Date.now(),
              stability: 0,
              difficulty: 0,
              elapsedDays: 0,
              scheduledDays: 0,
              reps: 0,
              lapses: 0,
              flags: 0,
              suspended: false,
              buried: false,
              deleted: false,
              updatedAt: Date.now(),
              usn: 0,
            },
          ],
          revlogs: [],
          hashiNotes: [],
        },
      },
    });
    assert.equal(cacheInvalidationPush.statusCode, 200);
    const previewAfterSync = await app.inject({
      method: 'GET',
      url: `/api/shares/${createdShare.code}`,
    });
    assert.equal(previewAfterSync.statusCode, 200);
    assert.equal(
      (previewAfterSync.json() as { share: { cardCount: number } }).share.cardCount,
      2
    );

    // Soft-delete the extra card so downstream assertions stay consistent
    await app.inject({
      method: 'POST',
      url: '/api/sync',
      headers: authHeaders,
      payload: {
        lastSyncUsn: 0,
        changes: {
          decks: [],
          notetypes: [],
          notes: [
            {
              id: 'note-mv-aula1-02',
              guid: 'guid-mv-aula1-02',
              notetypeId: 'basic',
              fields: ['You are welcome', 'De nada'],
              tags: ['mairo', 'aula-01'],
              deleted: true,
              updatedAt: Date.now() + 10,
              usn: 0,
            },
          ],
          cards: [
            {
              id: 'card-mv-aula1-02',
              noteId: 'note-mv-aula1-02',
              deckId: lesson1Id,
              ord: 0,
              state: 0,
              due: Date.now(),
              stability: 0,
              difficulty: 0,
              elapsedDays: 0,
              scheduledDays: 0,
              reps: 0,
              lapses: 0,
              flags: 0,
              suspended: false,
              buried: false,
              deleted: true,
              updatedAt: Date.now() + 10,
              usn: 0,
            },
          ],
          revlogs: [],
          hashiNotes: [],
        },
      },
    });

    // Second user (student) imports the shared deck
    const studentImport = await app.inject({
      method: 'POST',
      url: `/api/shares/${createdShare.code}/import`,
      headers: user2Headers,
      payload: {},
    });
    assert.equal(studentImport.statusCode, 200);
    const impJson = studentImport.json() as {
      ok: boolean;
      primaryDeckId: string;
      primaryDeckName: string;
      importedNotes: number;
      importedCards: number;
      linkedMediaFiles: number;
      skippedDuplicateNotes: number;
    };
    assert.equal(impJson.ok, true);
    assert.equal(impJson.primaryDeckName, 'Curso Mairo Vergara::Aula 01');
    assert.equal(impJson.importedNotes, 1);
    assert.equal(impJson.importedCards, 1);
    assert.equal(impJson.linkedMediaFiles, 1);

    // Student's imported card must start fresh (state = 0, reps = 0) and media must be downloadable
    const studentCards = db.getCards(foundFriend.userId);
    const importedStudentCard = studentCards.find(
      (c) => !c.deleted && c.deckId === impJson.primaryDeckId
    );
    assert.ok(importedStudentCard);
    assert.equal(importedStudentCard.state, 0);
    assert.equal(importedStudentCard.reps, 0);

    const studentMediaRes = await app.inject({
      method: 'GET',
      url: `/api/media/${mvAudioName}`,
      headers: user2Headers,
    });
    assert.equal(studentMediaRes.statusCode, 200);

    // Re-importing the same link skips duplicate GUID without duplicating notes
    const studentReimport = await app.inject({
      method: 'POST',
      url: `/api/shares/${createdShare.code}/import`,
      headers: user2Headers,
      payload: {},
    });
    assert.equal(studentReimport.statusCode, 200);
    const reimpJson = studentReimport.json() as { importedNotes: number; skippedDuplicateNotes: number };
    assert.equal(reimpJson.importedNotes, 0);
    assert.equal(reimpJson.skippedDuplicateNotes, 1);

    // Bulk share generation for direct subdecks (Aula 01 + Aula 02)
    const bulkRes = await app.inject({
      method: 'POST',
      url: '/api/shares/bulk-subdecks',
      headers: authHeaders,
      payload: { parentDeckId: courseRootId },
    });
    assert.equal(bulkRes.statusCode, 200);
    const bulkJson = bulkRes.json() as { ok: boolean; shares: Array<{ deckId: string; code: string }> };
    assert.equal(bulkJson.shares.length, 2);

    // 14. Moving a note's cards to another deck via PATCH /api/notes/:id
    const moveNoteRes = await app.inject({
      method: 'PATCH',
      url: `/api/notes/${mvNoteId}`,
      headers: authHeaders,
      payload: { deckId: lesson2Id },
    });
    assert.equal(moveNoteRes.statusCode, 200);
    const movedServerCard = db.getCards(adminRow.id).find((c) => c.id === mvCardId);
    assert.ok(movedServerCard);
    assert.equal(movedServerCard.deckId, lesson2Id);

    // Revoking link returns 404 on subsequent public preview
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/shares/${createdShare.code}`,
      headers: authHeaders,
    });
    assert.equal(revokeRes.statusCode, 200);
    const afterRevoke = await app.inject({
      method: 'GET',
      url: `/api/shares/${createdShare.code}`,
    });
    assert.equal(afterRevoke.statusCode, 404);

    // 15. Public /api/downloads listing & APK binary download
    const sampleApkPath = path.join(db.paths.downloadsDir, 'Kortex-Android.apk');
    fs.writeFileSync(sampleApkPath, Buffer.from('PK_FAKE_APK_PAYLOAD_OK', 'utf8'));
    fs.writeFileSync(path.join(db.paths.downloadsDir, 'secret.txt'), Buffer.from('NOPE', 'utf8'));
    const dlList = await app.inject({ method: 'GET', url: '/api/downloads' });
    assert.equal(dlList.statusCode, 200);
    const dlJson = dlList.json() as {
      ok: boolean;
      files: Array<{ filename: string; platform: string; downloadUrl: string; sizeBytes: number }>;
    };
    assert.equal(dlJson.ok, true);
    assert.equal(dlJson.files.length, 1);
    assert.equal(dlJson.files[0].platform, 'android');
    const dlGet = await app.inject({ method: 'GET', url: dlJson.files[0].downloadUrl });
    assert.equal(dlGet.statusCode, 200);
    assert.equal(dlGet.body, 'PK_FAKE_APK_PAYLOAD_OK');
    assert.match(String(dlGet.headers['content-type'] || ''), /android\.package-archive/i);

    // Disallowed extension in /api/downloads MUST be rejected (HTTP 400)
    const dlBlocked = await app.inject({ method: 'GET', url: '/api/downloads/secret.txt' });
    assert.equal(dlBlocked.statusCode, 400);

    // 16. Security hardening checks:
    // - non-admin cannot trigger /api/admin/backup
    // - SVG has sandbox CSP
    // - hardlink shared media overwrite by student cannot clobber owner's file
    // - private profile 403 does not leak displayName or handle
    // - path traversal on /api/media rejected
    const nonAdminBackup = await app.inject({
      method: 'POST',
      url: '/api/admin/backup',
      headers: user2Headers,
    });
    assert.equal(nonAdminBackup.statusCode, 403);
    const svgCspCheck = await app.inject({
      method: 'GET',
      url: '/api/media/onigiri.svg',
      headers: user2Headers,
    });
    assert.equal(svgCspCheck.statusCode, 200);
    assert.match(String(svgCspCheck.headers['content-security-policy'] || ''), /sandbox/i);

    db.registerMediaFile(
      foundFriend.userId,
      mvAudioName,
      Buffer.from('STUDENT-OVERWRITTEN-BYTES'),
      'audio/mpeg'
    );
    const ownerAudioAfterStudentWrite = await app.inject({
      method: 'GET',
      url: `/api/media/${mvAudioName}`,
      headers: authHeaders,
    });
    assert.equal(ownerAudioAfterStudentWrite.statusCode, 200);
    assert.equal(ownerAudioAfterStudentWrite.body, 'ID3-FAKE-AUDIO-BYTES');

    const badMediaSlash = await app.inject({
      method: 'GET',
      url: '/api/media/..%2F..%2Fetc%2Fpasswd',
      headers: authHeaders,
    });
    assert.ok(badMediaSlash.statusCode === 400 || badMediaSlash.statusCode === 404);
    const badMediaDotDot = await app.inject({
      method: 'GET',
      url: '/api/media/%252e%252e',
      headers: authHeaders,
    });
    assert.equal(badMediaDotDot.statusCode, 400);

    // Private profile 403 must not leak displayName/handle
    await app.inject({
      method: 'PATCH',
      url: '/api/social/profile',
      headers: user2Headers,
      payload: { isPublic: false },
    });
    const priv403 = await app.inject({
      method: 'GET',
      url: '/api/social/users/amigo_anki',
      headers: authHeaders,
    });
    assert.equal(priv403.statusCode, 403);
    const privBody = priv403.json() as Record<string, unknown>;
    assert.equal('displayName' in privBody, false);
    assert.equal('handle' in privBody, false);

    // LearnHouse SSO MUST NOT hijack local admin account by matching username
    const ssoUser = db.upsertLearnHouseAccount({
      learnhouseId: 'lh_ext_999',
      username: 'admin',
      email: 'attacker@example.com',
      displayName: 'Impostor',
      passwordPlain: 'sso-pass-1234',
    });
    assert.notEqual(ssoUser.id, adminRow.id);
    assert.notEqual(ssoUser.username, 'admin');
    const localAdminStillWorks = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'omusubi123' },
    });
    assert.equal(localAdminStillWorks.statusCode, 200);
  } finally {
    await app.close();
    db.db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Security Regressions: ZipFileReader bounds/zip-bomb & Production fail-closed JWT secret', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kortex-sec-test-'));
  try {
    // 1. ZipFileReader rejects truncated STORED entry (prevents uninitialized heap disclosure)
    const validZip = Buffer.from(
      zipSync({ 'tiny.txt': new Uint8Array(Buffer.from('ABCD')) }, { level: 0 })
    );
    const truncZipPath = path.join(tempDir, 'truncated.zip');
    // Inflate declared compressedSize & uncompressedSize in central directory to 4096 while file stays tiny
    const cdOffset = validZip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    assert.ok(cdOffset > 0);
    const tampered = Buffer.from(validZip);
    tampered.writeUInt32LE(4096, cdOffset + 20);
    tampered.writeUInt32LE(4096, cdOffset + 24);
    fs.writeFileSync(truncZipPath, tampered);

    const reader = new ZipFileReader(truncZipPath);
    try {
      assert.equal(reader.has('tiny.txt'), true);
      assert.throws(() => reader.readEntry('tiny.txt'), /truncad|ultrapassa|corrompido/i);
    } finally {
      reader.close();
    }

    // 2. ZipFileReader rejects DEFLATE zip bomb exceeding maxOutputBytes (even if header lies about uncompressedSize)
    const bombPayload = Buffer.alloc(2 * 1024 * 1024, 0x41);
    const bombZipBuf = Buffer.from(
      zipSync({ 'bomb.bin': new Uint8Array(bombPayload) }, { level: 9 })
    );
    const bombCdOff = bombZipBuf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    assert.ok(bombCdOff > 0);
    // Forge small uncompressedSize (100 bytes) in header so inflateRawSync maxOutputLength is tested too!
    bombZipBuf.writeUInt32LE(100, bombCdOff + 24);
    const bombZipPath = path.join(tempDir, 'bomb.zip');
    fs.writeFileSync(bombZipPath, bombZipBuf);
    const bombReader = new ZipFileReader(bombZipPath);
    try {
      assert.equal(bombReader.has('bomb.bin'), true);
      assert.throws(
        () => bombReader.readEntry('bomb.bin', 64 * 1024),
        /cannot create a Buffer|maxOutputLength|exceed|limite|excede/i
      );
    } finally {
      bombReader.close();
    }

    // 3. Production fail-closed JWT secret
    const prevNodeEnv = process.env.NODE_ENV;
    const prevKortexSecret = process.env.KORTEX_JWT_SECRET;
    const prevLegacySecret = process.env.OMUSUBI_JWT_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.KORTEX_JWT_SECRET;
      delete process.env.OMUSUBI_JWT_SECRET;
      assert.throws(() => getJwtSecret(), /KORTEX_JWT_SECRET/);

      process.env.KORTEX_JWT_SECRET = 'too-short';
      assert.throws(() => getJwtSecret(), /KORTEX_JWT_SECRET/);

      process.env.KORTEX_JWT_SECRET = 'a'.repeat(48);
      assert.equal(getJwtSecret(), 'a'.repeat(48));
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevKortexSecret === undefined) delete process.env.KORTEX_JWT_SECRET;
      else process.env.KORTEX_JWT_SECRET = prevKortexSecret;
      if (prevLegacySecret === undefined) delete process.env.OMUSUBI_JWT_SECRET;
      else process.env.OMUSUBI_JWT_SECRET = prevLegacySecret;
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Anti-Bot Rate Limiter blocks brute-force auth spam with HTTP 429', async () => {
  process.env.LEARNHOUSE_INTERNAL_URL = 'http://127.0.0.1:1';
  process.env.LEARNHOUSE_PUBLIC_URL = 'http://127.0.0.1:1';
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omusubi-rl-test-'));
  const { app, db } = await createServer({
    dataDir: tempDir,
    logger: false,
    rateLimits: { authMaxPer15Min: 3, apiMaxPerMinute: 50 },
  });
  try {
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'cf-connecting-ip': '203.0.113.77' },
        payload: { username: 'admin', password: 'wrong' },
      });
      assert.notEqual(r.statusCode, 429);
    }
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '203.0.113.77' },
      payload: { username: 'admin', password: 'wrong' },
    });
    assert.equal(blocked.statusCode, 429);
    assert.ok(blocked.headers['retry-after']);
  } finally {
    await app.close();
    db.db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('P2: Fastify JSON Schema validation & Server domain-level settings merge during /api/sync', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kortex-p2-test-'));
  const { app, db } = await createServer({ dataDir: tempDir, logger: false });
  try {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'p2_tester', password: 'password123' },
    });
    assert.equal(reg.statusCode, 200);
    const { token } = reg.json() as { token: string };
    const headers = { authorization: `Bearer ${token}` };

    // 1. JSON Schema rejects invalid rating on /api/reviews with 400
    const badReview = await app.inject({
      method: 'POST',
      url: '/api/reviews',
      headers,
      payload: { cardId: 'c1', rating: 9 },
    });
    assert.equal(badReview.statusCode, 400);
    assert.ok((badReview.json() as { error?: string }).error);

    // 2. JSON Schema rejects empty deck name on /api/decks with 400
    const badDeck = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers,
      payload: { name: '' },
    });
    assert.equal(badDeck.statusCode, 400);
    assert.ok((badDeck.json() as { error?: string }).error);

    // 3. Anti-bot honeypot on /api/auth/login still returns 403
    const botLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'p2_tester', password: 'password123', botTrap: 'filled-by-bot' },
    });
    assert.equal(botLogin.statusCode, 403);

    // 4. Domain-level settings merge on /api/sync preserves UI from Device A + Gamification from Device B
    const boot = await app.inject({ method: 'GET', url: '/api/bootstrap', headers });
    const baseSettings = (boot.json() as { settings: Record<string, unknown> }).settings;
    const t0 = Date.now() + 10_000;

    const pushDeviceA = await app.inject({
      method: 'POST',
      url: '/api/sync',
      headers,
      payload: {
        clientId: 'pc-a',
        lastSyncUsn: 0,
        changes: {
          decks: [],
          notetypes: [],
          notes: [],
          cards: [],
          revlogs: [],
          hashiNotes: [],
          settings: {
            ...baseSettings,
            themeName: 'Nord',
            sectionUpdatedAt: { ui: t0 + 5000, gamification: t0 + 1000 },
            updatedAt: t0 + 5000,
          },
        },
      },
    });
    assert.equal(pushDeviceA.statusCode, 200);

    const pushDeviceB = await app.inject({
      method: 'POST',
      url: '/api/sync',
      headers,
      payload: {
        clientId: 'mobile-b',
        lastSyncUsn: 0,
        changes: {
          decks: [],
          notetypes: [],
          notes: [],
          cards: [],
          revlogs: [],
          hashiNotes: [],
          settings: {
            ...baseSettings,
            themeName: 'Kortex',
            gamification: {
              ...(baseSettings.gamification as Record<string, unknown>),
              nookXp: 500,
              nookLevel: 3,
              achievementsEarned: ['first_review'],
            },
            sectionUpdatedAt: { ui: t0 + 1000, gamification: t0 + 6000 },
            updatedAt: t0 + 6000,
          },
        },
      },
    });
    assert.equal(pushDeviceB.statusCode, 200);

    const bootAfter = await app.inject({ method: 'GET', url: '/api/bootstrap', headers });
    assert.equal(bootAfter.statusCode, 200);
    const mergedSettings = (
      bootAfter.json() as {
        settings: {
          themeName: string;
          gamification: { nookXp: number; achievementsEarned: string[] };
        };
      }
    ).settings;
    assert.equal(mergedSettings.themeName, 'Nord');
    assert.ok(mergedSettings.gamification.nookXp >= 500);
    assert.ok(mergedSettings.gamification.achievementsEarned.includes('first_review'));
  } finally {
    await app.close();
    db.db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Fase 1 Security: POST /api/auth/logout-all bumps token_version and immediately revokes active JWTs', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kortex-revocation-test-'));
  const { app, db } = await createServer({ dataDir: tempDir, logger: false });
  try {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'session_user', password: 'password123' },
    });
    assert.equal(reg.statusCode, 200);
    const { token: token1 } = reg.json() as { token: string };

    const meBefore = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token1}` },
    });
    assert.equal(meBefore.statusCode, 200);

    const logoutAll = await app.inject({
      method: 'POST',
      url: '/api/auth/logout-all',
      headers: { authorization: `Bearer ${token1}` },
    });
    assert.equal(logoutAll.statusCode, 200);
    assert.deepEqual(logoutAll.json(), { ok: true, revoked: true });

    const meRevoked = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token1}` },
    });
    assert.equal(meRevoked.statusCode, 401);

    const login2 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'session_user', password: 'password123' },
    });
    assert.equal(login2.statusCode, 200);
    const { token: token2 } = login2.json() as { token: string };
    assert.notEqual(token2, token1);

    const meFresh = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token2}` },
    });
    assert.equal(meFresh.statusCode, 200);
  } finally {
    await app.close();
    db.db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Audit Onda 2: private share isPublic:false, PUT /api/settings malformed payload resilience, DB is_admin & SUBSTITUA_ secret guard', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSecret = process.env.KORTEX_JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    process.env.KORTEX_JWT_SECRET =
      'SUBSTITUA_POR_UM_SEGREDO_ALEATORIO_COM_64_CARACTERES_MINIMO';
    assert.throws(() => getJwtSecret(), /FATAL SECURITY/);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.KORTEX_JWT_SECRET;
    else process.env.KORTEX_JWT_SECRET = prevSecret;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kortex-audit-onda2-'));
  const { app, db } = await createServer({ dataDir: tempDir, logger: false });
  try {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'regular_user', password: 'password123' },
    });
    assert.equal(reg.statusCode, 200);
    const { token, user } = reg.json() as { token: string; user: { id: string } };
    const headers = { authorization: `Bearer ${token}` };

    assert.equal(db.isUserAdmin(user.id), false);
    const backupRes = await app.inject({
      method: 'POST',
      url: '/api/admin/backup',
      headers,
      payload: {},
    });
    assert.equal(backupRes.statusCode, 403);

    // Partial PUT /api/settings preserves nested profile fields & survives null bentoWidgets
    const putProfile = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers,
      payload: {
        profile: { bio: 'Audit Bio', avatarUrl: 'https://example.com/av.png' },
      },
    });
    assert.equal(putProfile.statusCode, 200);

    const putBadWidgets = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers,
      payload: {
        profile: { bio: 'Updated Bio' },
        bentoWidgets: [null, { invalid: true }],
      },
    });
    assert.equal(putBadWidgets.statusCode, 200);
    const bodySettings = (
      putBadWidgets.json() as {
        settings: {
          profile: { bio: string; avatarUrl: string };
          bentoWidgets: Array<{ id: string }>;
        };
      }
    ).settings;
    assert.equal(bodySettings.profile.bio, 'Updated Bio');
    assert.equal(bodySettings.profile.avatarUrl, 'https://example.com/av.png');
    assert.ok(bodySettings.bentoWidgets.every((w) => w && typeof w.id === 'string'));

    // Private share isPublic:false must not leak publicly
    const deck = db.upsertDeck(user.id, {
      id: 'd-priv',
      name: 'Privado',
      description: '',
      icon: '',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 20,
      reviewLimitPerDay: 200,
      updatedAt: Date.now(),
      usn: 0,
    });
    const createdShare = await app.inject({
      method: 'POST',
      url: '/api/shares',
      headers,
      payload: { deckId: deck.id, title: 'Privado', isPublic: false },
    });
    assert.equal(createdShare.statusCode, 200);
    const shareObj = (createdShare.json() as { share: { code: string; isPublic: boolean } }).share;
    assert.equal(shareObj.isPublic, false);

    const pubGet = await app.inject({
      method: 'GET',
      url: `/api/shares/${shareObj.code}`,
    });
    assert.equal(pubGet.statusCode, 404);
  } finally {
    await app.close();
    db.db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Audit Onda 3: created_at persistence, social profile sectionUpdatedAt, safe check-media, filtered deck preservation & Kortex starter pack', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kortex-onda3-test-'));
  const { app, db } = await createServer({ dataDir: tempDir, logger: false });

  try {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'onda3_user', password: 'password12345' },
    });
    assert.equal(reg.statusCode, 200);
    const { token, user } = reg.json() as { token: string; user: { id: string; username: string } };
    const headers = { authorization: `Bearer ${token}` };

    // 1. Starter pack uses Kortex branding (no Onigiri/Omusubi text)
    const bootstrapRes = await app.inject({ method: 'GET', url: '/api/bootstrap', headers });
    assert.equal(bootstrapRes.statusCode, 200);
    const bootstrapBody = bootstrapRes.json() as {
      decks: Array<{ id: string; name: string; isFiltered?: boolean }>;
      notes: Array<{ fields: string[]; tags: string[]; createdAt?: number }>;
      cards: Array<{ createdAt?: number }>;
    };
    assert.ok(bootstrapBody.decks.some((d) => d.name === 'Bem-vindo ao Kortex'));
    assert.ok(!bootstrapBody.decks.some((d) => d.name.includes('Onigiri')));
    assert.ok(
      bootstrapBody.notes.every(
        (n) => !n.fields.some((f) => f.includes('Omusubi') || f.includes('Onigiri'))
      )
    );
    assert.ok(bootstrapBody.notes.every((n) => typeof n.createdAt === 'number' && n.createdAt > 0));
    assert.ok(bootstrapBody.cards.every((c) => typeof c.createdAt === 'number' && c.createdAt > 0));

    // 2. notes.created_at and cards.created_at are persisted and never overwritten on edit
    const createdAtInitial = 1_700_000_123_456;
    const savedNote = db.upsertNote(user.id, {
      id: 'n-created-test',
      guid: 'g-created-test',
      notetypeId: 'nt-basic',
      fields: ['<img src="100%_chart.png"> [sound:50%_audio.mp3]', 'Verso'],
      tags: ['test'],
      createdAt: createdAtInitial,
      updatedAt: createdAtInitial,
      usn: 0,
    });
    assert.equal(savedNote.createdAt, createdAtInitial);

    db.upsertNote(user.id, {
      ...savedNote,
      fields: ['<img src="100%_chart.png"> [sound:50%_audio.mp3]', 'Verso Editado'],
      createdAt: createdAtInitial + 999_999,
      updatedAt: createdAtInitial + 999_999,
      usn: 0,
    });
    const noteRow = db.db
      .prepare('SELECT created_at FROM notes WHERE user_id = ? AND id = ?')
      .get(user.id, 'n-created-test') as { created_at: number };
    assert.equal(noteRow.created_at, createdAtInitial);

    const savedCard = db.upsertCard(user.id, {
      id: 'c-created-test',
      noteId: 'n-created-test',
      deckId: 'deck-welcome',
      ord: 0,
      state: 0,
      due: createdAtInitial,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      lastReview: null,
      flags: 0,
      suspended: false,
      buried: false,
      createdAt: createdAtInitial,
      updatedAt: createdAtInitial,
      usn: 0,
    });
    db.upsertCard(user.id, {
      ...savedCard,
      reps: 3,
      createdAt: createdAtInitial + 888_888,
      updatedAt: createdAtInitial + 888_888,
      usn: 0,
    });
    const cardRow = db.db
      .prepare('SELECT created_at FROM cards WHERE user_id = ? AND id = ?')
      .get(user.id, 'c-created-test') as { created_at: number };
    assert.equal(cardRow.created_at, createdAtInitial);

    // 3. check-media does not throw URIError on filenames containing raw '%'
    const checkMediaRes = await app.inject({
      method: 'GET',
      url: '/api/maintenance/check-media',
      headers,
    });
    assert.equal(checkMediaRes.statusCode, 200);
    const mediaBody = checkMediaRes.json() as { missingFiles: string[] };
    assert.ok(mediaBody.missingFiles.includes('100%_chart.png'));
    assert.ok(mediaBody.missingFiles.includes('50%_audio.mp3'));

    // 4. User filtered decks named "Hoje" or "Tag: ..." survive cleanup, while legacy "Onigiri Ready — Today" is removed
    const now = Date.now();
    for (const fd of [
      { id: 'd-hoje', name: 'Hoje' },
      { id: 'd-tag', name: 'Tag: revisao' },
      { id: 'd-legacy', name: 'Onigiri Ready — Today' },
    ]) {
      db.upsertDeck(user.id, {
        id: fd.id,
        name: fd.name,
        description: '',
        icon: '',
        accentColor: '',
        favorite: false,
        newLimitPerDay: 25,
        reviewLimitPerDay: 200,
        isFiltered: true,
        filteredConfig: { searchQuery: 'is:due', limit: 20, sortOrder: 'due_asc', reschedule: true },
        updatedAt: now,
        usn: 0,
      });
    }
    const afterCleanup = await app.inject({ method: 'GET', url: '/api/bootstrap', headers });
    assert.equal(afterCleanup.statusCode, 200);
    const activeIds = new Set(
      (afterCleanup.json() as { decks: Array<{ id: string }> }).decks.map((d) => d.id)
    );
    assert.ok(activeIds.has('d-hoje'));
    assert.ok(activeIds.has('d-tag'));
    assert.ok(!activeIds.has('d-legacy'));

    // 5. PATCH /api/social/profile stamps sectionUpdatedAt.profile so older sync does not revert bio
    const patchSocial = await app.inject({
      method: 'PATCH',
      url: '/api/social/profile',
      headers,
      payload: {
        bio: 'Focado em Neurologia',
        displayName: 'Dra. Maria',
      },
    });
    assert.equal(patchSocial.statusCode, 200);
    const staleProfileSettings = db.getSettings(user.id);
    const staleClientSettings = {
      ...staleProfileSettings,
      userName: 'Antigo Nome',
      profile: {
        ...staleProfileSettings.profile!,
        bio: 'Bio Antiga',
      },
      sectionUpdatedAt: {
        ...(staleProfileSettings.sectionUpdatedAt || {}),
        profile: 1000,
      },
      updatedAt: Date.now() + 60_000,
    };
    const syncAfterSocial = await app.inject({
      method: 'POST',
      url: '/api/sync',
      headers,
      payload: {
        clientId: 'cli_onda3',
        lastSyncUsn: 0,
        changes: {
          decks: [],
          notetypes: [],
          notes: [],
          cards: [],
          revlogs: [],
          hashiNotes: [],
          settings: staleClientSettings,
        },
      },
    });
    assert.equal(syncAfterSocial.statusCode, 200);
    const syncedSettings = (
      syncAfterSocial.json() as {
        changes: { settings?: { userName?: string; profile?: { bio?: string } } };
      }
    ).changes.settings;
    assert.equal(syncedSettings?.profile?.bio, 'Focado em Neurologia');
    assert.equal(syncedSettings?.userName, 'Dra. Maria');
  } finally {
    await app.close();
    db.db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Audit Onda 4+5: pre-body chunk auth, relearning APKG export queue, private share update preservation, media safety & check-db gating', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kortex-onda45-test-'));
  const { app, db } = await createServer({ dataDir: tempDir, logger: false });

  try {
    // 1. Unauthenticated chunk upload must fail with 401 before buffering body
    const unauthChunk = await app.inject({
      method: 'POST',
      url: '/api/apkg/upload/chunk?uploadId=up_fake&index=0',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from('hello-unauth'),
    });
    assert.equal(unauthChunk.statusCode, 401);

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'onda45_user', password: 'password12345' },
    });
    assert.equal(reg.statusCode, 200);
    const { token, user } = reg.json() as { token: string; user: { id: string; username: string } };
    const headers = { authorization: `Bearer ${token}` };

    // 2. Updating a private share without specifying `isPublic` must preserve `isPublic: false`
    const createdShare = await app.inject({
      method: 'POST',
      url: '/api/shares',
      headers,
      payload: { deckId: 'deck-welcome', title: 'Link Privado', isPublic: false },
    });
    assert.equal(createdShare.statusCode, 200);
    const code = (createdShare.json() as { share: { code: string; isPublic: boolean } }).share.code;
    const updatedShare = await app.inject({
      method: 'POST',
      url: '/api/shares',
      headers,
      payload: { deckId: 'deck-welcome', title: 'Link Privado v2' },
    });
    assert.equal(updatedShare.statusCode, 200);
    assert.equal((updatedShare.json() as { share: { isPublic: boolean } }).share.isPublic, false);
    const pubCheck = await app.inject({ method: 'GET', url: `/api/shares/${code}` });
    assert.equal(pubCheck.statusCode, 404);

    // 3. checkMedia detects <audio>/<video> and bare IO filenames; deleteUnusedMedia refuses deleting live media
    db.registerMediaFile(user.id, 'live_audio.mp3', Buffer.from('mp3'), 'audio/mpeg');
    db.registerMediaFile(user.id, 'live_io.png', Buffer.from('png'), 'image/png');
    db.registerMediaFile(user.id, 'orphan.png', Buffer.from('old'), 'image/png');
    const now = Date.now();
    db.upsertNote(user.id, {
      id: 'n-media-tags',
      guid: 'g-media-tags',
      notetypeId: 'nt-basic',
      fields: ['<audio src="/api/media/live_audio.mp3"></audio>', 'Back'],
      tags: [],
      createdAt: now,
      updatedAt: now,
      usn: 0,
    });
    db.upsertNote(user.id, {
      id: 'n-io-bare',
      guid: 'g-io-bare',
      notetypeId: 'nt-image-occlusion',
      fields: ['live_io.png', '[]'],
      tags: [],
      createdAt: now,
      updatedAt: now,
      usn: 0,
    });
    const mediaReport = db.checkMedia(user.id);
    assert.ok(!mediaReport.unusedFiles.includes('live_audio.mp3'));
    assert.ok(!mediaReport.unusedFiles.includes('live_io.png'));
    assert.ok(mediaReport.unusedFiles.includes('orphan.png'));

    const deletedCount = db.deleteUnusedMedia(user.id, ['live_audio.mp3', 'live_io.png', 'orphan.png']);
    assert.equal(deletedCount, 1);
    const remainingNames = db.getMediaManifest(user.id).map((m) => m.filename);
    assert.ok(remainingNames.includes('live_audio.mp3'));
    assert.ok(remainingNames.includes('live_io.png'));
    assert.ok(!remainingNames.includes('orphan.png'));

    // 4. Non-admin check-db skips global PRAGMA integrity_check safely
    const checkDbRes = await app.inject({
      method: 'POST',
      url: '/api/maintenance/check-db',
      headers,
    });
    assert.equal(checkDbRes.statusCode, 200);
    assert.equal((checkDbRes.json() as { pragmaChecked: boolean }).pragmaChecked, false);

    // 5. Relearning cards export with queue=1 (intraday epoch secs) / queue=3 (interday day offset)
    const intradayDue = now + 600_000;
    const interdayDue = now + 3 * 86_400_000;
    db.upsertCard(user.id, {
      id: 'c-relearn-intra',
      noteId: 'n-media-tags',
      deckId: 'deck-welcome',
      ord: 0,
      state: 3,
      due: intradayDue,
      stability: 2,
      difficulty: 5,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 3,
      lapses: 1,
      lastReview: now,
      flags: 0,
      suspended: false,
      buried: false,
      createdAt: now,
      updatedAt: now,
      usn: 0,
    });
    db.upsertCard(user.id, {
      id: 'c-relearn-inter',
      noteId: 'n-io-bare',
      deckId: 'deck-welcome',
      ord: 0,
      state: 3,
      due: interdayDue,
      stability: 4,
      difficulty: 5,
      elapsedDays: 1,
      scheduledDays: 3,
      reps: 4,
      lapses: 1,
      lastReview: now,
      flags: 0,
      suspended: false,
      buried: false,
      createdAt: now,
      updatedAt: now,
      usn: 0,
    });

    const expRes = await app.inject({
      method: 'GET',
      url: '/api/apkg/export?deckId=deck-welcome&format=apkg',
      headers,
    });
    assert.equal(expRes.statusCode, 200);
    const zipPath = path.join(tempDir, 'relearn-export.apkg');
    fs.writeFileSync(zipPath, expRes.rawPayload);
    const reader = new ZipFileReader(zipPath);
    try {
      const colBytes = reader.readEntry('collection.anki21') || reader.readEntry('collection.anki2');
      assert.ok(colBytes);
      const colPath = path.join(tempDir, 'exported-col.sqlite');
      fs.writeFileSync(colPath, colBytes);
      const colDb = new DatabaseSync(colPath, { readOnly: true });
      try {
        const relearnRows = colDb
          .prepare('SELECT type, queue, due, ivl FROM cards WHERE type = 3 ORDER BY ivl ASC')
          .all() as Array<{ type: number; queue: number; due: number; ivl: number }>;
        assert.equal(relearnRows.length, 2);
        // Intraday relearning -> queue=1 with epoch seconds
        assert.equal(relearnRows[0].queue, 1);
        assert.ok(relearnRows[0].due > 1_000_000_000);
        // Interday relearning -> queue=3 with small day offset
        assert.equal(relearnRows[1].queue, 3);
        assert.ok(relearnRows[1].due >= 2 && relearnRows[1].due <= 4);
      } finally {
        colDb.close();
      }
    } finally {
      reader.close();
    }
  } finally {
    await app.close();
    db.db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
