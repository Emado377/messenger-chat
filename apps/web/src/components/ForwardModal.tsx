import { useState } from 'react';
import { Check, Forward, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Conversation, Message } from '../types';
import { Avatar } from './Avatar';

export function ForwardModal({
  token,
  meId,
  message,
  conversations,
  onClose,
}: {
  token: string;
  meId: string;
  message: Message;
  conversations: Conversation[];
  onClose: () => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  function toggle(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleForward() {
    if (selectedIds.length === 0) return;
    setSending(true);
    try {
      await apiRequest(`/api/messages/${message.id}/forward`, {
        method: 'POST',
        token,
        body: JSON.stringify({ targetConversationIds: selectedIds }),
      });
      onClose();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-bold">
            <Forward className="h-4 w-4 text-blue-600" /> Forward Message
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {message.message_type === 'image'
            ? '📷 Photo attachment'
            : message.message_type === 'audio'
              ? '🎤 Voice note'
              : message.content}
        </div>

        <div className="max-h-64 space-y-1 overflow-y-auto">
          {conversations.map((conv) => {
            const other = !conv.is_group
              ? conv.members.find((m) => m.id !== meId) || conv.members[0]
              : null;
            const title = conv.is_group ? conv.name : other?.name || 'Chat';
            const checked = selectedIds.includes(conv.id);

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => toggle(conv.id)}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <div className="flex items-center gap-3">
                  {other ? (
                    <Avatar name={other.name} color={other.avatar_color} url={other.avatar_url} size="sm" />
                  ) : (
                    <div
                      className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: conv.theme_color }}
                    >
                      {title.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <span className="text-sm font-medium">{title}</span>
                </div>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                    checked
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {checked && <Check className="h-3 w-3" />}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={sending || selectedIds.length === 0}
          onClick={handleForward}
          className="mt-4 w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
        >
          {sending ? 'Forwarding...' : `Forward to ${selectedIds.length} chat(s)`}
        </button>
      </div>
    </div>
  );
}
