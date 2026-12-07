import { useState } from 'react';
import { Bell, BellOff, Check, Edit2, LogOut, Palette, UserPlus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Conversation, Message, User } from '../types';
import { Avatar } from './Avatar';

const THEME_COLORS = ['#0084ff', '#8b5cf6', '#ec4899', '#10b981', '#f59e0b'];
const QUICK_EMOJIS = ['👍', '❤️', '🔥', '🎉', '😂'];

interface ChatInfoDrawerProps {
  token: string;
  meId: string;
  conversation: Conversation;
  messages: Message[];
  onlineIds: Set<string>;
  onClose: () => void;
  onUpdated: (conv: Conversation) => void;
  onLeftGroup: (convId: string) => void;
}

export function ChatInfoDrawer({
  token,
  meId,
  conversation,
  messages,
  onlineIds,
  onClose,
  onUpdated,
  onLeftGroup,
}: ChatInfoDrawerProps) {
  const [addingMember, setAddingMember] = useState(false);
  const [candidates, setCandidates] = useState<User[]>([]);
  const [editingNickId, setEditingNickId] = useState<string | null>(null);
  const [nickValue, setNickValue] = useState('');

  const otherMember = !conversation.is_group
    ? conversation.members.find((m) => m.id !== meId) || conversation.members[0]
    : null;
  const title = conversation.is_group ? conversation.name : otherMember?.name || 'Chat';
  const sharedImages = messages.filter(
    (m) => m.message_type === 'image' && !m.deleted_at && m.media_url
  );

  async function patchConversation(body: Record<string, unknown>) {
    const res = await apiRequest<{ conversation: Conversation }>(
      `/api/conversations/${conversation.id}`,
      {
        method: 'PATCH',
        token,
        body: JSON.stringify(body),
      }
    );
    if (res.conversation) onUpdated(res.conversation);
  }

  async function openAddMember() {
    setAddingMember((v) => !v);
    if (!addingMember) {
      const res = await apiRequest<{ users: User[] }>('/api/users', { token });
      const existingIds = new Set(conversation.members.map((m) => m.id));
      setCandidates(res.users.filter((u) => !existingIds.has(u.id)));
    }
  }

  async function addMember(userId: string) {
    await apiRequest(`/api/conversations/${conversation.id}/members`, {
      method: 'POST',
      token,
      body: JSON.stringify({ userId }),
    });
    setAddingMember(false);
  }

  async function leaveGroup() {
    await apiRequest(`/api/conversations/${conversation.id}/members/${meId}`, {
      method: 'DELETE',
      token,
    });
    onLeftGroup(conversation.id);
  }

  async function saveNickname(userId: string) {
    await apiRequest(`/api/conversations/${conversation.id}/nickname`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ userId, nickname: nickValue }),
    });
    setEditingNickId(null);
    setNickValue('');
  }

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
        <span className="text-sm font-bold">Chat Details</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        <div className="flex flex-col items-center text-center">
          {otherMember ? (
            <Avatar
              name={otherMember.name}
              color={otherMember.avatar_color}
              url={otherMember.avatar_url}
              size="xl"
              online={onlineIds.has(otherMember.id)}
            />
          ) : (
            <div
              className="flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white"
              style={{ backgroundColor: conversation.theme_color }}
            >
              {title.slice(0, 2).toUpperCase()}
            </div>
          )}
          <h3 className="mt-3 text-base font-bold">{title}</h3>
          <p className="mt-1 text-xs text-slate-500">
            {otherMember ? otherMember.bio : `${conversation.members.length} members`}
          </p>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Palette className="h-3.5 w-3.5" /> Chat Theme Color
          </div>
          <div className="flex gap-2.5">
            {THEME_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => patchConversation({ themeColor: color })}
                className={`h-7 w-7 rounded-full ring-offset-2 dark:ring-offset-slate-900 ${
                  conversation.theme_color === color ? 'ring-2 ring-slate-900 dark:ring-white' : ''
                }`}
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Quick Reaction Emoji
          </div>
          <div className="flex gap-2">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => patchConversation({ emojiShortcut: em })}
                className={`rounded-xl px-2.5 py-1.5 text-lg transition ${
                  conversation.emoji_shortcut === em
                    ? 'bg-blue-50 ring-2 ring-blue-500 dark:bg-blue-950'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => patchConversation({ isMuted: !conversation.is_muted })}
          className="flex w-full items-center justify-between rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
        >
          <span className="flex items-center gap-2">
            {conversation.is_muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            {conversation.is_muted ? 'Notifications Muted' : 'Mute Notifications'}
          </span>
        </button>

        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Nicknames
          </div>
          <div className="space-y-1.5">
            {conversation.members.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-xl px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                {editingNickId === m.id ? (
                  <div className="flex flex-1 items-center gap-1.5">
                    <input
                      value={nickValue}
                      onChange={(e) => setNickValue(e.target.value)}
                      placeholder={m.name}
                      className="w-full rounded-lg border border-slate-300 bg-transparent px-2 py-1 text-xs focus:outline-none dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => saveNickname(m.id)}
                      className="rounded-lg bg-blue-600 p-1 text-white"
                      title="Save nickname"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">
                        {m.nickname || m.name}
                      </div>
                      {m.nickname && (
                        <div className="truncate text-[11px] text-slate-400">{m.name}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNickId(m.id);
                        setNickValue(m.nickname || '');
                      }}
                      className="rounded p-1 text-slate-400 hover:text-slate-700"
                      title="Edit nickname"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>

        {conversation.is_group && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Members ({conversation.members.length})
              </span>
              <button
                type="button"
                onClick={openAddMember}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600"
              >
                <UserPlus className="h-3.5 w-3.5" /> Add
              </button>
            </div>

            {addingMember && (
              <div className="mb-3 space-y-1 rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                {candidates.length === 0 ? (
                  <p className="text-xs text-slate-400">All users are already in this group.</p>
                ) : (
                  candidates.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => addMember(u.id)}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span>{u.name}</span>
                      <span className="text-blue-600">+ Add</span>
                    </button>
                  ))
                )}
              </div>
            )}

            <div className="space-y-2">
              {conversation.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Avatar
                      name={m.name}
                      color={m.avatar_color}
                      url={m.avatar_url}
                      size="sm"
                      online={onlineIds.has(m.id)}
                    />
                    <div>
                      <div className="text-xs font-semibold">{m.name}</div>
                      <div className="text-[11px] capitalize text-slate-400">{m.role}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={leaveGroup}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40"
            >
              <LogOut className="h-3.5 w-3.5" /> Leave Group
            </button>
          </div>
        )}

        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Shared Photos ({sharedImages.length})
          </div>
          {sharedImages.length === 0 ? (
            <p className="text-xs text-slate-400">No shared photos yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {sharedImages.map((img) => (
                <img
                  key={img.id}
                  src={img.media_url}
                  alt="Shared"
                  className="aspect-square rounded-lg object-cover"
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
