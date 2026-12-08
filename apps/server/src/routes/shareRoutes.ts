import type { FastifyInstance } from 'fastify';
import type { OmusubiDatabase } from '../db.js';
import { requireAuth } from '../auth.js';
import { shareCreateSchema, shareImportSchema, sharePatchSchema } from '../schemas.js';

export async function registerShareRoutes(
  app: FastifyInstance,
  db: OmusubiDatabase
): Promise<void> {
  // Public endpoint so WebAuthGate / share landing can preview a deck before login
  app.get<{ Params: { code: string } }>('/api/shares/:code', async (req, reply) => {
    const code = (req.params.code || '').trim();
    if (!code) {
      return reply.code(400).send({ error: 'Código de compartilhamento inválido.' });
    }
    const share = db.getPublicDeckShare(code);
    if (!share) {
      return reply.code(404).send({ error: 'Link de baralho não encontrado ou desativado.' });
    }
    reply.header('Cache-Control', 'public, max-age=30');
    return { ok: true, share };
  });

  // List shares created by the logged-in user
  app.get('/api/shares', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return { ok: true, shares: db.listUserDeckShares(user.sub) };
  });

  // Create or update share link for a single deck (and optional subdecks)
  app.post<{
    Body: {
      deckId?: string;
      title?: string;
      description?: string;
      defaultParentPrefix?: string;
      includeSubdecks?: boolean;
      isPublic?: boolean;
    };
  }>('/api/shares', { schema: shareCreateSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = req.body || {};
    if (!body.deckId) {
      return reply.code(400).send({ error: 'deckId é obrigatório.' });
    }
    const share = db.createOrUpdateDeckShare({
      ownerUserId: user.sub,
      deckId: body.deckId,
      title: body.title,
      description: body.description,
      defaultParentPrefix: body.defaultParentPrefix,
      includeSubdecks: body.includeSubdecks ?? true,
      isPublic: body.isPublic,
    });
    if (!share) {
      return reply.code(404).send({ error: 'Baralho não encontrado ou ainda não sincronizado.' });
    }
    return { ok: true, share };
  });

  // Bulk-create share links for every direct child subdeck (perfect for course modules/lessons)
  app.post<{
    Body: {
      parentDeckId?: string;
      defaultParentPrefix?: string;
      includeSubdecks?: boolean;
      isPublic?: boolean;
    };
  }>('/api/shares/bulk-subdecks', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = req.body || {};
    if (!body.parentDeckId) {
      return reply.code(400).send({ error: 'parentDeckId é obrigatório.' });
    }
    const allDecks = db.getDecks(user.sub).filter((d) => !d.deleted && !d.isFiltered);
    const parentDeck = allDecks.find((d) => d.id === body.parentDeckId);
    if (!parentDeck) {
      return reply.code(404).send({ error: 'Baralho pai não encontrado na nuvem.' });
    }
    const prefix = `${parentDeck.name}::`;
    const directChildren = allDecks
      .filter((d) => d.name.startsWith(prefix) && !d.name.slice(prefix.length).includes('::'))
      .sort((a, b) => a.name.localeCompare(b.name));

    const parentDefault =
      body.defaultParentPrefix !== undefined
        ? body.defaultParentPrefix
        : parentDeck.name;

    const shares = directChildren
      .map((child) =>
        db.createOrUpdateDeckShare({
          ownerUserId: user.sub,
          deckId: child.id,
          title: child.name.slice(prefix.length),
          description: child.description || '',
          defaultParentPrefix: parentDefault,
          includeSubdecks: body.includeSubdecks ?? true,
          ...(typeof body.isPublic === 'boolean' ? { isPublic: body.isPublic } : {}),
        })
      )
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    return { ok: true, shares };
  });

  // Update metadata / toggle visibility of an owned share link
  app.patch<{
    Params: { code: string };
    Body: {
      title?: string;
      description?: string;
      defaultParentPrefix?: string;
      includeSubdecks?: boolean;
      isPublic?: boolean;
    };
  }>('/api/shares/:code', { schema: sharePatchSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const updated = db.updateDeckShare(user.sub, req.params.code, req.body || {});
    if (!updated) {
      return reply.code(404).send({ error: 'Link compartilhado não encontrado.' });
    }
    return { ok: true, share: updated };
  });

  // Revoke/delete an owned share link
  app.delete<{ Params: { code: string } }>('/api/shares/:code', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const deleted = db.deleteDeckShare(user.sub, req.params.code);
    if (!deleted) {
      return reply.code(404).send({ error: 'Link compartilhado não encontrado.' });
    }
    return { ok: true };
  });

  // Authenticated student imports a shared deck into their own account
  app.post<{
    Params: { code: string };
    Body: { targetParentPrefix?: string };
  }>('/api/shares/:code/import', { schema: shareImportSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const code = (req.params.code || '').trim();
    if (!code) {
      return reply.code(400).send({ error: 'Código inválido.' });
    }
    const result = db.importSharedDeckToUser(user.sub, code, {
      targetParentPrefix: req.body?.targetParentPrefix,
    });
    if (!result) {
      return reply.code(404).send({ error: 'Baralho compartilhado não encontrado ou indisponível.' });
    }
    return result;
  });
}
