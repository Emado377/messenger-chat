import { queryPool } from '../db/pool.js';

export interface HydratedMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_username: string;
  sender_avatar_color: string;
  sender_avatar_url: string;
  reply_to_id: string | null;
  reply_to_content: string | null;
  reply_to_sender_name: string | null;
  reply_to_type: string | null;
  message_type: 'text' | 'image' | 'audio' | 'system';
  content: string;
  media_url: string;
  is_pinned: boolean;
  is_forwarded: boolean;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
  reactions: Array<{ emoji: string; user_id: string; user_name: string }>;
}

export async function isConversationMember(conversationId: string, userId: string): Promise<boolean> {
  const res = await queryPool(
    `SELECT 1 FROM chat_members WHERE conversation_id = $1 AND user_id = $2 LIMIT 1`,
    [conversationId, userId]
  );
  return res.rows.length > 0;
}

export async function getConversationMemberIds(conversationId: string): Promise<string[]> {
  const res = await queryPool<{ user_id: string }>(
    `SELECT user_id FROM chat_members WHERE conversation_id = $1`,
    [conversationId]
  );
  return res.rows.map((r) => r.user_id);
}

export async function getConversationsForUser(userId: string) {
  const res = await queryPool(
    `SELECT
       c.id,
       c.is_group,
       c.name,
       c.theme_color,
       c.emoji_shortcut,
       c.created_by,
       c.updated_at,
       c.created_at,
       me.is_muted,
       me.last_read_at,
       (
         SELECT count(*)::int
         FROM chat_messages m
         WHERE m.conversation_id = c.id
           AND m.created_at > me.last_read_at
           AND m.sender_id <> $1
           AND m.deleted_at IS NULL
       ) AS unread_count,
       (
         SELECT json_agg(
           json_build_object(
             'id', u.id,
             'name', u.name,
             'username', u.username,
             'avatar_color', u.avatar_color,
             'avatar_url', u.avatar_url,
             'bio', u.bio,
             'last_seen_at', u.last_seen_at,
             'role', cm.role,
             'nickname', cm.nickname,
             'last_read_at', cm.last_read_at
           )
           ORDER BY cm.joined_at ASC
         )
         FROM chat_members cm
         JOIN chat_users u ON u.id = cm.user_id
         WHERE cm.conversation_id = c.id
       ) AS members,
       (
         SELECT json_build_object(
           'id', lm.id,
           'sender_id', lm.sender_id,
           'sender_name', lu.name,
           'message_type', lm.message_type,
           'content', CASE WHEN lm.deleted_at IS NOT NULL THEN 'Message unsent' ELSE lm.content END,
           'deleted_at', lm.deleted_at,
           'created_at', lm.created_at
         )
         FROM chat_messages lm
         JOIN chat_users lu ON lu.id = lm.sender_id
         WHERE lm.conversation_id = c.id
         ORDER BY lm.created_at DESC
         LIMIT 1
       ) AS last_message
     FROM chat_conversations c
     JOIN chat_members me ON me.conversation_id = c.id AND me.user_id = $1
     ORDER BY c.updated_at DESC`,
    [userId]
  );
  return res.rows;
}

export async function getMessagesForConversation(
  conversationId: string,
  options: { limit?: number; search?: string } = {}
): Promise<HydratedMessage[]> {
  const limit = Math.min(options.limit ?? 80, 200);
  const search = options.search?.trim();

  const params: unknown[] = [conversationId, limit];
  const searchClause = search
    ? `AND m.deleted_at IS NULL AND m.content ILIKE $3`
    : '';
  if (search) {
    params.push(`%${search}%`);
  }

  const res = await queryPool<HydratedMessage>(
    `SELECT * FROM (
       SELECT
         m.id,
         m.conversation_id,
         m.sender_id,
         u.name AS sender_name,
         u.username AS sender_username,
         u.avatar_color AS sender_avatar_color,
         u.avatar_url AS sender_avatar_url,
         m.reply_to_id,
         CASE WHEN rm.deleted_at IS NOT NULL THEN 'Message unsent' ELSE rm.content END AS reply_to_content,
         ru.name AS reply_to_sender_name,
         rm.message_type AS reply_to_type,
         m.message_type,
         CASE WHEN m.deleted_at IS NOT NULL THEN '' ELSE m.content END AS content,
         CASE WHEN m.deleted_at IS NOT NULL THEN '' ELSE m.media_url END AS media_url,
         m.is_pinned,
         m.is_forwarded,
         m.edited_at,
         m.deleted_at,
         m.created_at,
         COALESCE(
           (
             SELECT json_agg(
               json_build_object(
                 'emoji', r.emoji,
                 'user_id', r.user_id,
                 'user_name', r_user.name
               )
               ORDER BY r.created_at ASC
             )
             FROM chat_reactions r
             JOIN chat_users r_user ON r_user.id = r.user_id
             WHERE r.message_id = m.id
           ),
           '[]'::json
         ) AS reactions
       FROM chat_messages m
       JOIN chat_users u ON u.id = m.sender_id
       LEFT JOIN chat_messages rm ON rm.id = m.reply_to_id
       LEFT JOIN chat_users ru ON ru.id = rm.sender_id
       WHERE m.conversation_id = $1 ${searchClause}
       ORDER BY m.created_at DESC
       LIMIT $2
     ) sub
     ORDER BY sub.created_at ASC`,
    params
  );

  return res.rows;
}

export async function getHydratedMessage(messageId: string): Promise<HydratedMessage | null> {
  const res = await queryPool<HydratedMessage>(
    `SELECT
       m.id,
       m.conversation_id,
       m.sender_id,
       u.name AS sender_name,
       u.username AS sender_username,
       u.avatar_color AS sender_avatar_color,
       u.avatar_url AS sender_avatar_url,
       m.reply_to_id,
       CASE WHEN rm.deleted_at IS NOT NULL THEN 'Message unsent' ELSE rm.content END AS reply_to_content,
       ru.name AS reply_to_sender_name,
       rm.message_type AS reply_to_type,
       m.message_type,
       CASE WHEN m.deleted_at IS NOT NULL THEN '' ELSE m.content END AS content,
       CASE WHEN m.deleted_at IS NOT NULL THEN '' ELSE m.media_url END AS media_url,
       m.is_pinned,
       m.is_forwarded,
       m.edited_at,
       m.deleted_at,
       m.created_at,
       COALESCE(
         (
           SELECT json_agg(
             json_build_object(
               'emoji', r.emoji,
               'user_id', r.user_id,
               'user_name', r_user.name
             )
             ORDER BY r.created_at ASC
           )
           FROM chat_reactions r
           JOIN chat_users r_user ON r_user.id = r.user_id
           WHERE r.message_id = m.id
         ),
         '[]'::json
       ) AS reactions
     FROM chat_messages m
     JOIN chat_users u ON u.id = m.sender_id
     LEFT JOIN chat_messages rm ON rm.id = m.reply_to_id
     LEFT JOIN chat_users ru ON ru.id = rm.sender_id
     WHERE m.id = $1
     LIMIT 1`,
    [messageId]
  );

  return res.rows[0] || null;
}
