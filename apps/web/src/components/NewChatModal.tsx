import { useEffect, useState } from 'react';
import { Check, Search, Users, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Conversation, User } from '../types';
import { Avatar } from './Avatar';

interface NewChatModalProps {
  token: string;
  onlineIds: Set<string>;
  onClose: () => void;
  onConversationReady: (conv: Conversation) => void;
}

export function NewChatModal({
  token,
  onlineIds,
  onClose,
  onConversationReady,
}: NewChatModalProps) {
  const [tab, setTab] = useState<'dm' | 'group'>('dm');
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      apiRequest<{ users: User[] }>(`/api/users?q=${encodeURIComponent(query)}`, { token })
        .then((res) => setUsers(res.users))
        .catch(() => {});
    }, 150);
    return () => clearTimeout(t);
  }, [query, token]);

  async function startDm(targetUserId: string) {
    setSubmitting(true);
    try {
      const res = await apiRequest<{ conversation: Conversation }>('/api/conversations/dm', {
        method: 'POST',
        token,
        body: JSON.stringify({ targetUserId }),
      });
      onConversationReady(res.conversation);
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function createGroup() {
    if (!groupName.trim() || selectedIds.length === 0) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{ conversation: Conversation }>('/api/conversations/group', {
        method: 'POST',
        token,
        body: JSON.stringify({ name: groupName.trim(), memberIds: selectedIds }),
      });
      onConversationReady(res.conversation);
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  function toggleMember(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold">New Message</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 flex gap-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab('dm')}
            className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${
              tab === 'dm'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-500'
            }`}
          >
            Direct Message
          </button>
          <button
            type="button"
            onClick={() => setTab('group')}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold ${
              tab === 'group'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-500'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Group Chat
          </button>
        </div>

        {tab === 'group' && (
          <input
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            placeholder="Group name (e.g. Weekend Trip)"
            className="mb-3 w-full rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-slate-700"
          />
        )}

        <div className="relative mb-3">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people by name or @username..."
            className="w-full rounded-xl bg-slate-100 py-2 pl-9 pr-3 text-sm focus:outline-none dark:bg-slate-800"
          />
        </div>

        <div className="max-h-64 space-y-1 overflow-y-auto">
          {users.map((u) => {
            const selected = selectedIds.includes(u.id);
            return (
              <button
                key={u.id}
                type="button"
                disabled={submitting}
                onClick={() => (tab === 'dm' ? startDm(u.id) : toggleMember(u.id))}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <div className="flex items-center gap-3">
                  <Avatar
                    name={u.name}
                    color={u.avatar_color}
                    url={u.avatar_url}
                    online={onlineIds.has(u.id)}
                  />
                  <div>
                    <div className="text-sm font-semibold">{u.name}</div>
                    <div className="text-xs text-slate-500">@{u.username}</div>
                  </div>
                </div>
                {tab === 'group' && (
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                      selected
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {selected && <Check className="h-3 w-3" />}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {tab === 'group' && (
          <button
            type="button"
            disabled={submitting || !groupName.trim() || selectedIds.length === 0}
            onClick={createGroup}
            className="mt-4 w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
          >
            Create Group ({selectedIds.length} selected)
          </button>
        )}
      </div>
    </div>
  );
}
