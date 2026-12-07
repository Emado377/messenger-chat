import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Story } from '../types';
import { Avatar } from './Avatar';

const GRADIENTS = [
  'linear-gradient(135deg, #0084ff, #a855f7)',
  'linear-gradient(135deg, #ec4899, #f59e0b)',
  'linear-gradient(135deg, #10b981, #06b6d4)',
  'linear-gradient(135deg, #0f172a, #334155)',
];

export function StoryViewerModal({
  story,
  onClose,
}: {
  story: Story;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div
        className="relative flex h-[480px] w-full max-w-sm flex-col justify-between overflow-hidden rounded-3xl p-6 text-white shadow-2xl"
        style={{ background: story.bg_gradient }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Avatar
              name={story.user_name}
              color={story.user_avatar_color}
              url={story.user_avatar_url}
              size="sm"
            />
            <div>
              <div className="text-sm font-semibold">{story.user_name}</div>
              <div className="text-[11px] text-white/80">
                {new Date(story.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-black/25 p-1.5 hover:bg-black/40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="my-auto text-center text-2xl font-bold leading-snug drop-shadow">
          {story.caption}
        </div>

        <div className="text-center text-[11px] text-white/75">24h Story · Active now</div>
      </div>
    </div>
  );
}

export function CreateStoryModal({
  token,
  onClose,
  onCreated,
}: {
  token: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [caption, setCaption] = useState('');
  const [bgGradient, setBgGradient] = useState(GRADIENTS[0]);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!caption.trim()) return;
    setSaving(true);
    try {
      await apiRequest('/api/stories', {
        method: 'POST',
        token,
        body: JSON.stringify({ caption, bgGradient }),
      });
      onCreated();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-bold">Add to Your Story</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className="flex h-48 items-center justify-center rounded-2xl p-5 text-center text-white"
          style={{ background: bgGradient }}
        >
          <textarea
            required
            rows={3}
            maxLength={180}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Share a quick 24h status update..."
            className="w-full resize-none bg-transparent text-center text-lg font-semibold placeholder:text-white/70 focus:outline-none"
          />
        </div>

        <div className="flex justify-center gap-2.5">
          {GRADIENTS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setBgGradient(g)}
              className={`h-8 w-8 rounded-full ring-offset-2 ${
                bgGradient === g ? 'ring-2 ring-blue-500' : ''
              }`}
              style={{ background: g }}
            />
          ))}
        </div>

        <button
          type="submit"
          disabled={saving || !caption.trim()}
          className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
        >
          {saving ? 'Sharing...' : 'Share Story (24h)'}
        </button>
      </form>
    </div>
  );
}
