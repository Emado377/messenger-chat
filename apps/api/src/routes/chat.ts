import { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { pool, queryPool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import {
  getConversationMemberIds,
  getConversationsForUser,
  getHydratedMessage,
  getMessagesForConversation,
  isConversationMember,
} from '../services/chatService.js';

export const chatRouter = Router();
chatRouter.use(requireAuth);

const createDmSchema = z.object({
  targetUserId: z.string().uuid(),
});

const createGroupSchema = z.object({
  name: z.string().min(2).max(60),
  memberIds: z.array(z.string().uuid()).min(1),
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0084ff'),
});

const updateConvSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  emojiShortcut: z.string().min(1).max(8).optional(),
  isMuted: z.boolean().optional(),
});

const addMemberSchema = z.object({
  userId: z.string().uuid(),
});

const nicknameSchema = z.object({
  userId: z.string().uuid(),
  nickname: z.string().max(40),
});

const forwardSchema = z.object({
  targetConversationIds: z.array(z.string().uuid()).min(1).max(10),
});

const storySchema = z.object({
  caption: z.string().min(1).max(200),
  bgGradient: z.string().max(150).default('linear-gradient(135deg, #0084ff, #a855f7)'),
  mediaUrl: z.string().max(2_000_000).default(''),
});

function getIo(req: { app: { get: (name: string) => unknown } }): Server | undefined {
  return req.app.get('io') as Server | undefined;
}

async function notifyConversationRefresh(io: Server | undefined, conversationId: string) {
  if (!io) return;
  const memberIds = await getConversationMemberIds(conversationId);
  for (const uid of memberIds) {
    const convs = await getConversationsForUser(uid);
    io.to(`user:${uid}`).emit('conversations:sync', { conversations: convs });
    io.to(`user:${uid}`).socketsJoin(`conv:${conversationId}`);
  }
}

chatRouter.get('/conversations', async (req, res, next) => {
  try {
    const conversations = await getConversationsForUser(req.user!.id);
    res.json({ conversations });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/conversations/dm', async (req, res, next) => {
  try {
    const { targetUserId } = createDmSchema.parse(req.body);
    const myId = req.user!.id;

    if (targetUserId === myId) {
      res.status(400).json({ error: 'Cannot start a DM with yourself' });
      return;
    }

    // Find existing 1-on-1 DM between the two users
    const existing = await queryPool<{ id: string }>(
      `SELECT c.id
       FROM chat_conversations c
       JOIN chat_members m1 ON m1.conversation_id = c.id AND m1.user_id = $1
       JOIN chat_members m2 ON m2.conversation_id = c.id AND m2.user_id = $2
       WHERE c.is_group = false
       LIMIT 1`,
      [myId, targetUserId]
    );

    let convId = existing.rows[0]?.id;
    if (!convId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const created = await client.query<{ id: string }>(
          `INSERT INTO chat_conversations (is_group, created_by) VALUES (false, $1) RETURNING id`,
          [myId]
        );
        convId = created.rows[0].id;
        await client.query(
          `INSERT INTO chat_members (conversation_id, user_id, role)
           VALUES ($1, $2, 'member'), ($1, $3, 'member')`,
          [convId, myId, targetUserId]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }

      await notifyConversationRefresh(getIo(req), convId);
    }

    const conversations = await getConversationsForUser(myId);
    const conversation = conversations.find((c) => c.id === convId);
    res.status(existing.rows.length > 0 ? 200 : 201).json({ conversation });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/conversations/group', async (req, res, next) => {
  try {
    const body = createGroupSchema.parse(req.body);
    const myId = req.user!.id;
    const uniqueMembers = Array.from(new Set([myId, ...body.memberIds]));

    const client = await pool.connect();
    let convId = '';
    try {
      await client.query('BEGIN');
      const created = await client.query<{ id: string }>(
        `INSERT INTO chat_conversations (is_group, name, theme_color, created_by)
         VALUES (true, $1, $2, $3)
         RETURNING id`,
        [body.name.trim(), body.themeColor, myId]
      );
      convId = created.rows[0].id;

      for (const uid of uniqueMembers) {
        await client.query(
          `INSERT INTO chat_members (conversation_id, user_id, role)
           VALUES ($1, $2, $3)`,
          [convId, uid, uid === myId ? 'admin' : 'member']
        );
      }

      await client.query(
        `INSERT INTO chat_messages (conversation_id, sender_id, message_type, content)
         VALUES ($1, $2, 'system', $3)`,
        [convId, myId, `${req.user!.name} created the group "${body.name.trim()}"`]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    await notifyConversationRefresh(getIo(req), convId);

    const conversations = await getConversationsForUser(myId);
    const conversation = conversations.find((c) => c.id === convId);
    res.status(201).json({ conversation });
  } catch (err) {
    next(err);
  }
});

chatRouter.patch('/conversations/:id', async (req, res, next) => {
  try {
    const convId = req.params.id;
    const myId = req.user!.id;
    if (!(await isConversationMember(convId, myId))) {
      res.status(403).json({ error: 'Not a member of this conversation' });
      return;
    }

    const body = updateConvSchema.parse(req.body);
    if (body.name || body.themeColor || body.emojiShortcut) {
      await queryPool(
        `UPDATE chat_conversations
         SET name = CASE WHEN is_group AND $1::text IS NOT NULL THEN $1 ELSE name END,
             theme_color = COALESCE($2, theme_color),
             emoji_shortcut = COALESCE($3, emoji_shortcut)
         WHERE id = $4`,
        [body.name?.trim() ?? null, body.themeColor ?? null, body.emojiShortcut ?? null, convId]
      );
    }

    if (typeof body.isMuted === 'boolean') {
      await queryPool(
        `UPDATE chat_members SET is_muted = $1 WHERE conversation_id = $2 AND user_id = $3`,
        [body.isMuted, convId, myId]
      );
    }

    await notifyConversationRefresh(getIo(req), convId);
    const conversations = await getConversationsForUser(myId);
    res.json({ conversation: conversations.find((c) => c.id === convId) });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/conversations/:id/members', async (req, res, next) => {
  try {
    const convId = req.params.id;
    const myId = req.user!.id;
    if (!(await isConversationMember(convId, myId))) {
      res.status(403).json({ error: 'Not a member of this conversation' });
      return;
    }

    const { userId } = addMemberSchema.parse(req.body);
    await queryPool(
      `INSERT INTO chat_members (conversation_id, user_id, role)
       VALUES ($1, $2, 'member')
       ON CONFLICT (conversation_id, user_id) DO NOTHING`,
      [convId, userId]
    );

    const addedUser = await queryPool<{ name: string }>(
      `SELECT name FROM chat_users WHERE id = $1`,
      [userId]
    );
    await queryPool(
      `INSERT INTO chat_messages (conversation_id, sender_id, message_type, content)
       VALUES ($1, $2, 'system', $3)`,
      [convId, myId, `${req.user!.name} added ${addedUser.rows[0]?.name || 'a member'} to the group`]
    );

    await notifyConversationRefresh(getIo(req), convId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

chatRouter.delete('/conversations/:id/members/:userId', async (req, res, next) => {
  try {
    const { id: convId, userId } = req.params;
    const myId = req.user!.id;
    if (!(await isConversationMember(convId, myId))) {
      res.status(403).json({ error: 'Not a member of this conversation' });
      return;
    }

    await queryPool(
      `DELETE FROM chat_members WHERE conversation_id = $1 AND user_id = $2`,
      [convId, userId]
    );
    await notifyConversationRefresh(getIo(req), convId);
    getIo(req)?.to(`user:${userId}`).socketsLeave(`conv:${convId}`);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

chatRouter.get('/conversations/:id/messages', async (req, res, next) => {
  try {
    const convId = req.params.id;
    if (!(await isConversationMember(convId, req.user!.id))) {
      res.status(403).json({ error: 'Not a member of this conversation' });
      return;
    }
    const search = typeof req.query.q === 'string' ? req.query.q : undefined;
    const messages = await getMessagesForConversation(convId, { search });
    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/conversations/:id/read', async (req, res, next) => {
  try {
    const convId = req.params.id;
    const myId = req.user!.id;
    if (!(await isConversationMember(convId, myId))) {
      res.status(403).json({ error: 'Not a member of this conversation' });
      return;
    }

    const updated = await queryPool<{ last_read_at: string }>(
      `UPDATE chat_members
       SET last_read_at = now()
       WHERE conversation_id = $1 AND user_id = $2
       RETURNING last_read_at`,
      [convId, myId]
    );

    getIo(req)?.to(`conv:${convId}`).emit('conversation:read', {
      conversationId: convId,
      userId: myId,
      lastReadAt: updated.rows[0]?.last_read_at,
    });

    res.json({ ok: true, lastReadAt: updated.rows[0]?.last_read_at });
  } catch (err) {
    next(err);
  }
});

chatRouter.patch('/conversations/:id/nickname', async (req, res, next) => {
  try {
    const convId = req.params.id;
    const myId = req.user!.id;
    if (!(await isConversationMember(convId, myId))) {
      res.status(403).json({ error: 'Not a member of this conversation' });
      return;
    }

    const body = nicknameSchema.parse(req.body);
    const cleanNick = body.nickname.trim();

    await queryPool(
      `UPDATE chat_members
       SET nickname = $1
       WHERE conversation_id = $2 AND user_id = $3`,
      [cleanNick, convId, body.userId]
    );

    const targetRes = await queryPool<{ name: string }>(
      `SELECT name FROM chat_users WHERE id = $1`,
      [body.userId]
    );
    const targetName = targetRes.rows[0]?.name || 'member';
    const sysText = cleanNick
      ? `${req.user!.name} set ${targetName}'s nickname to "${cleanNick}"`
      : `${req.user!.name} cleared ${targetName}'s nickname`;

    const msgRes = await queryPool<{ id: string }>(
      `INSERT INTO chat_messages (conversation_id, sender_id, message_type, content)
       VALUES ($1, $2, 'system', $3)
       RETURNING id`,
      [convId, myId, sysText]
    );

    const io = getIo(req);
    const hydrated = await getHydratedMessage(msgRes.rows[0].id);
    if (hydrated) {
      io?.to(`conv:${convId}`).emit('message:new', { message: hydrated });
    }
    await notifyConversationRefresh(io, convId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/messages/:id/forward', async (req, res, next) => {
  try {
    const messageId = req.params.id;
    const myId = req.user!.id;
    const { targetConversationIds } = forwardSchema.parse(req.body);

    const source = await getHydratedMessage(messageId);
    if (!source || source.deleted_at) {
      res.status(404).json({ error: 'Source message not found' });
      return;
    }
    if (!(await isConversationMember(source.conversation_id, myId))) {
      res.status(403).json({ error: 'Access denied to source message' });
      return;
    }

    const io = getIo(req);
    const forwardedMessages = [];

    for (const targetConvId of targetConversationIds) {
      if (!(await isConversationMember(targetConvId, myId))) continue;
      const inserted = await queryPool<{ id: string }>(
        `INSERT INTO chat_messages (conversation_id, sender_id, message_type, content, media_url, is_forwarded)
         VALUES ($1, $2, $3, $4, $5, true)
         RETURNING id`,
        [targetConvId, myId, source.message_type === 'system' ? 'text' : source.message_type, source.content, source.media_url]
      );
      await queryPool(`UPDATE chat_conversations SET updated_at = now() WHERE id = $1`, [targetConvId]);
      const hydrated = await getHydratedMessage(inserted.rows[0].id);
      if (hydrated) {
        forwardedMessages.push(hydrated);
        io?.to(`conv:${targetConvId}`).emit('message:new', { message: hydrated });
        const memberIds = await getConversationMemberIds(targetConvId);
        for (const memberId of memberIds) {
          io?.to(`user:${memberId}`).emit('conversation:bump', {
            conversationId: targetConvId,
            lastMessage: hydrated,
          });
        }
      }
    }

    res.status(201).json({ forwarded: forwardedMessages });
  } catch (err) {
    next(err);
  }
});

chatRouter.get('/stories', async (_req, res, next) => {
  try {
    const result = await queryPool(
      `SELECT
         s.id,
         s.user_id,
         u.name AS user_name,
         u.username AS user_username,
         u.avatar_color AS user_avatar_color,
         u.avatar_url AS user_avatar_url,
         s.caption,
         s.bg_gradient,
         s.media_url,
         s.expires_at,
         s.created_at
       FROM chat_stories s
       JOIN chat_users u ON u.id = s.user_id
       WHERE s.expires_at > now()
       ORDER BY s.created_at DESC`
    );
    res.json({ stories: result.rows });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/stories', async (req, res, next) => {
  try {
    const body = storySchema.parse(req.body);
    const result = await queryPool(
      `INSERT INTO chat_stories (user_id, caption, bg_gradient, media_url)
       VALUES ($1, $2, $3, $4)
       RETURNING id, user_id, caption, bg_gradient, media_url, expires_at, created_at`,
      [req.user!.id, body.caption.trim(), body.bgGradient, body.mediaUrl]
    );

    getIo(req)?.emit('stories:refresh');
    res.status(201).json({ story: result.rows[0] });
  } catch (err) {
    next(err);
  }
});
