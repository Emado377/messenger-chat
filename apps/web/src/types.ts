export interface User {
  id: string;
  email: string;
  name: string;
  username: string;
  avatar_color: string;
  avatar_url: string;
  bio: string;
  last_seen_at?: string;
}

export interface ConversationMember {
  id: string;
  name: string;
  username: string;
  avatar_color: string;
  avatar_url: string;
  bio: string;
  last_seen_at: string;
  role: 'admin' | 'member';
  nickname: string;
  last_read_at: string;
}

export interface LastMessageSummary {
  id: string;
  sender_id: string;
  sender_name: string;
  message_type: 'text' | 'image' | 'audio' | 'system';
  content: string;
  deleted_at: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  is_group: boolean;
  name: string;
  theme_color: string;
  emoji_shortcut: string;
  created_by: string | null;
  updated_at: string;
  created_at: string;
  is_muted: boolean;
  last_read_at: string;
  unread_count: number;
  members: ConversationMember[];
  last_message: LastMessageSummary | null;
}

export interface Reaction {
  emoji: string;
  user_id: string;
  user_name: string;
}

export interface Message {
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
  reactions: Reaction[];
}

export interface Story {
  id: string;
  user_id: string;
  user_name: string;
  user_username: string;
  user_avatar_color: string;
  user_avatar_url: string;
  caption: string;
  bg_gradient: string;
  media_url: string;
  expires_at: string;
  created_at: string;
}
