import type { Server, Socket } from 'socket.io';
import { queryPool } from '../db/pool.js';
import { verifyToken } from '../middleware/auth.js';
import {
  getConversationMemberIds,
  getHydratedMessage,
  isConversationMember,
} from '../services/chatService.js';
import type { AuthUser } from '../types.js';

const onlineSockets = new Map<string, Set<string>>();

interface GroupCallParticipant {
  userId: string;
  name: string;
  callType: 'audio' | 'video';
}

const activeGroupCalls = new Map<string, Map<string, GroupCallParticipant>>();

function getOnlineUserIds(): string[] {
  return Array.from(onlineSockets.keys());
}

export function attachSocketHandlers(io: Server) {
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) {
      return next(new Error('Unauthorized'));
    }
    try {
      const user = verifyToken(token);
      socket.data.user = user;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const user = socket.data.user as AuthUser;

    // Track multi-tab online presence
    const sockets = onlineSockets.get(user.id) || new Set<string>();
    sockets.add(socket.id);
    onlineSockets.set(user.id, sockets);

    socket.join(`user:${user.id}`);

    // Join all conversation rooms
    const memberConvs = await queryPool<{ conversation_id: string }>(
      `SELECT conversation_id FROM chat_members WHERE user_id = $1`,
      [user.id]
    );
    for (const row of memberConvs.rows) {
      socket.join(`conv:${row.conversation_id}`);
    }

    io.emit('presence:update', { onlineUserIds: getOnlineUserIds() });

    socket.on(
      'message:send',
      async (
        payload: {
          conversationId: string;
          messageType?: 'text' | 'image' | 'audio';
          content?: string;
          mediaUrl?: string;
          replyToId?: string | null;
        },
        ack?: (res: { ok: boolean; error?: string; message?: unknown }) => void
      ) => {
        try {
          const { conversationId, messageType = 'text', content = '', mediaUrl = '', replyToId = null } =
            payload;
          if (!(await isConversationMember(conversationId, user.id))) {
            ack?.({ ok: false, error: 'Not a member' });
            return;
          }
          if (messageType === 'text' && !content.trim()) {
            ack?.({ ok: false, error: 'Empty message' });
            return;
          }

          const inserted = await queryPool<{ id: string }>(
            `INSERT INTO chat_messages (conversation_id, sender_id, reply_to_id, message_type, content, media_url)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [conversationId, user.id, replyToId, messageType, content.trim(), mediaUrl]
          );

          await queryPool(`UPDATE chat_conversations SET updated_at = now() WHERE id = $1`, [
            conversationId,
          ]);
          await queryPool(
            `UPDATE chat_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2`,
            [conversationId, user.id]
          );

          const message = await getHydratedMessage(inserted.rows[0].id);
          io.to(`conv:${conversationId}`).emit('message:new', { message });

          const memberIds = await getConversationMemberIds(conversationId);
          for (const memberId of memberIds) {
            io.to(`user:${memberId}`).emit('conversation:bump', {
              conversationId,
              lastMessage: message,
            });
          }

          ack?.({ ok: true, message });
        } catch (err) {
          ack?.({ ok: false, error: err instanceof Error ? err.message : 'Failed to send' });
        }
      }
    );

    socket.on(
      'message:edit',
      async (payload: { messageId: string; content: string }) => {
        const clean = payload.content.trim();
        if (!clean) return;
        const res = await queryPool<{ id: string; conversation_id: string }>(
          `UPDATE chat_messages
           SET content = $1, edited_at = now()
           WHERE id = $2 AND sender_id = $3 AND deleted_at IS NULL
           RETURNING id, conversation_id`,
          [clean, payload.messageId, user.id]
        );
        if (res.rows.length > 0) {
          const message = await getHydratedMessage(res.rows[0].id);
          io.to(`conv:${res.rows[0].conversation_id}`).emit('message:updated', { message });
        }
      }
    );

    socket.on('message:unsend', async (payload: { messageId: string }) => {
      const res = await queryPool<{ id: string; conversation_id: string }>(
        `UPDATE chat_messages
         SET deleted_at = now(), content = '', media_url = ''
         WHERE id = $1 AND sender_id = $2 AND deleted_at IS NULL
         RETURNING id, conversation_id`,
        [payload.messageId, user.id]
      );
      if (res.rows.length > 0) {
        const message = await getHydratedMessage(res.rows[0].id);
        io.to(`conv:${res.rows[0].conversation_id}`).emit('message:updated', { message });
      }
    });

    socket.on(
      'message:react',
      async (payload: { messageId: string; conversationId: string; emoji: string }) => {
        if (!(await isConversationMember(payload.conversationId, user.id))) return;

        const existing = await queryPool<{ emoji: string }>(
          `SELECT emoji FROM chat_reactions WHERE message_id = $1 AND user_id = $2`,
          [payload.messageId, user.id]
        );

        if (existing.rows[0]?.emoji === payload.emoji) {
          await queryPool(`DELETE FROM chat_reactions WHERE message_id = $1 AND user_id = $2`, [
            payload.messageId,
            user.id,
          ]);
        } else {
          await queryPool(
            `INSERT INTO chat_reactions (message_id, user_id, emoji)
             VALUES ($1, $2, $3)
             ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji`,
            [payload.messageId, user.id, payload.emoji]
          );
        }

        const message = await getHydratedMessage(payload.messageId);
        if (message) {
          io.to(`conv:${payload.conversationId}`).emit('message:updated', { message });
        }
      }
    );

    socket.on(
      'message:pin',
      async (payload: { messageId: string; conversationId: string }) => {
        if (!(await isConversationMember(payload.conversationId, user.id))) return;
        const res = await queryPool<{ id: string }>(
          `UPDATE chat_messages
           SET is_pinned = NOT is_pinned
           WHERE id = $1 AND conversation_id = $2 AND deleted_at IS NULL
           RETURNING id`,
          [payload.messageId, payload.conversationId]
        );
        if (res.rows.length > 0) {
          const message = await getHydratedMessage(res.rows[0].id);
          io.to(`conv:${payload.conversationId}`).emit('message:updated', { message });
        }
      }
    );

    socket.on('typing:start', (payload: { conversationId: string }) => {
      socket.to(`conv:${payload.conversationId}`).emit('typing:update', {
        conversationId: payload.conversationId,
        userId: user.id,
        userName: user.name,
        isTyping: true,
      });
    });

    socket.on('typing:stop', (payload: { conversationId: string }) => {
      socket.to(`conv:${payload.conversationId}`).emit('typing:update', {
        conversationId: payload.conversationId,
        userId: user.id,
        userName: user.name,
        isTyping: false,
      });
    });

    socket.on('conversation:read', async (payload: { conversationId: string }) => {
      if (!(await isConversationMember(payload.conversationId, user.id))) return;
      const updated = await queryPool<{ last_read_at: string }>(
        `UPDATE chat_members SET last_read_at = now()
         WHERE conversation_id = $1 AND user_id = $2
         RETURNING last_read_at`,
        [payload.conversationId, user.id]
      );
      io.to(`conv:${payload.conversationId}`).emit('conversation:read', {
        conversationId: payload.conversationId,
        userId: user.id,
        lastReadAt: updated.rows[0]?.last_read_at,
      });
    });

    // =========================================================
    // WebRTC 1-on-1 Audio / Video Call Signaling
    // =========================================================
    socket.on(
      'call:offer',
      (payload: {
        toUserId: string;
        conversationId: string;
        offer: unknown;
        callType: 'audio' | 'video';
      }) => {
        io.to(`user:${payload.toUserId}`).emit('call:incoming', {
          fromUser: user,
          conversationId: payload.conversationId,
          offer: payload.offer,
          callType: payload.callType,
        });
      }
    );

    socket.on('call:answer', (payload: { toUserId: string; answer: unknown }) => {
      io.to(`user:${payload.toUserId}`).emit('call:answered', {
        fromUserId: user.id,
        answer: payload.answer,
      });
    });

    socket.on('call:ice-candidate', (payload: { toUserId: string; candidate: unknown }) => {
      io.to(`user:${payload.toUserId}`).emit('call:ice-candidate', {
        fromUserId: user.id,
        candidate: payload.candidate,
      });
    });

    socket.on('call:reject', (payload: { toUserId: string }) => {
      io.to(`user:${payload.toUserId}`).emit('call:rejected', { fromUserId: user.id });
    });

    socket.on('call:end', (payload: { toUserId: string }) => {
      io.to(`user:${payload.toUserId}`).emit('call:ended', { fromUserId: user.id });
    });

    // =========================================================
    // WebRTC Group Audio / Video Call Signaling (Mesh)
    // =========================================================
    socket.on(
      'group-call:join',
      async (payload: { conversationId: string; callType: 'audio' | 'video' }) => {
        const { conversationId, callType } = payload;
        if (!(await isConversationMember(conversationId, user.id))) return;

        let room = activeGroupCalls.get(conversationId);
        const isFirst = !room || room.size === 0;
        if (!room) {
          room = new Map();
          activeGroupCalls.set(conversationId, room);
        }

        const existingPeers = Array.from(room.values()).filter((p) => p.userId !== user.id);
        room.set(user.id, { userId: user.id, name: user.name, callType });
        socket.join(`gcall:${conversationId}`);

        socket.emit('group-call:peers', { conversationId, peers: existingPeers });
        socket.to(`gcall:${conversationId}`).emit('group-call:user-joined', {
          conversationId,
          participant: { userId: user.id, name: user.name, callType },
        });

        if (isFirst) {
          socket.to(`conv:${conversationId}`).emit('group-call:ring', {
            conversationId,
            startedBy: { id: user.id, name: user.name },
            callType,
          });
        }
        io.to(`conv:${conversationId}`).emit('group-call:status', {
          conversationId,
          participants: Array.from(room.values()),
        });
      }
    );

    socket.on(
      'group-call:signal',
      (payload: { conversationId: string; toUserId: string; signal: unknown }) => {
        io.to(`user:${payload.toUserId}`).emit('group-call:signal', {
          conversationId: payload.conversationId,
          fromUserId: user.id,
          fromName: user.name,
          signal: payload.signal,
        });
      }
    );

    socket.on('group-call:leave', (payload: { conversationId: string }) => {
      const room = activeGroupCalls.get(payload.conversationId);
      if (!room) return;
      room.delete(user.id);
      socket.leave(`gcall:${payload.conversationId}`);
      socket.to(`gcall:${payload.conversationId}`).emit('group-call:user-left', {
        conversationId: payload.conversationId,
        userId: user.id,
      });
      if (room.size === 0) activeGroupCalls.delete(payload.conversationId);
      io.to(`conv:${payload.conversationId}`).emit('group-call:status', {
        conversationId: payload.conversationId,
        participants: Array.from(room.values()),
      });
    });

    socket.on('disconnect', async () => {
      for (const [convId, room] of activeGroupCalls.entries()) {
        if (room.has(user.id)) {
          room.delete(user.id);
          socket.to(`gcall:${convId}`).emit('group-call:user-left', {
            conversationId: convId,
            userId: user.id,
          });
          if (room.size === 0) activeGroupCalls.delete(convId);
          io.to(`conv:${convId}`).emit('group-call:status', {
            conversationId: convId,
            participants: Array.from(room.values()),
          });
        }
      }
      const set = onlineSockets.get(user.id);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          onlineSockets.delete(user.id);
          await queryPool(`UPDATE chat_users SET last_seen_at = now() WHERE id = $1`, [user.id]).catch(
            () => {}
          );
        }
      }
      io.emit('presence:update', { onlineUserIds: getOnlineUserIds() });
    });
  });
}
