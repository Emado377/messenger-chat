import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  CornerUpLeft,
  Edit3,
  Forward,
  Image as ImageIcon,
  Info,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  Mic,
  Moon,
  Paperclip,
  Phone,
  Pin,
  Plus,
  Search,
  Send,
  Smile,
  Square,
  Sun,
  Trash2,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { CallModal, type ActiveCallSession } from './components/CallModal';
import { ChatInfoDrawer } from './components/ChatInfoDrawer';
import { ForwardModal } from './components/ForwardModal';
import { GroupCallModal } from './components/GroupCallModal';
import { NewChatModal } from './components/NewChatModal';
import { ProfileModal } from './components/ProfileModal';
import { CreateStoryModal, StoryViewerModal } from './components/StoryModal';
import { apiRequest, formatLastSeen, formatShortTime } from './lib/api';
import type { Conversation, Message, Story, User } from './types';

const TOKEN_KEY = 'messenger_token';
const DARK_KEY = 'messenger_dark';
const SOUND_KEY = 'messenger_sound';
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const QUICK_EMOJIS = ['😀', '😂', '😍', '🔥', '🚀', '🎉', '👏', '❤️', '🙌', '🥳', '😎', '🤔'];

function playMessageChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
  } catch {
    // Ignore autoplay restrictions
  }
}

export function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<User | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.getItem(DARK_KEY) === '1');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    () => localStorage.getItem(SOUND_KEY) !== '0'
  );

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [people, setPeople] = useState<User[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [typingMap, setTypingMap] = useState<Record<string, Record<string, string>>>({});
  const [groupCallStatus, setGroupCallStatus] = useState<
    Record<string, Array<{ userId: string; name: string; callType: 'audio' | 'video' }>>
  >({});

  // UI controls
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'people'>('chats');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearch, setInChatSearch] = useState('');
  const [infoOpen, setInfoOpen] = useState(true);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [viewingStory, setViewingStory] = useState<Story | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<Message | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);

  // Composer state
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // WebRTC call state
  const [callSession, setCallSession] = useState<ActiveCallSession | null>(null);
  const [groupCallSession, setGroupCallSession] = useState<{
    conversationId: string;
    groupName: string;
    callType: 'audio' | 'video';
  } | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const conversationsRef = useRef<Conversation[]>([]);
  const typingTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  activeConvIdRef.current = activeConvId;
  soundEnabledRef.current = soundEnabled;
  conversationsRef.current = conversations;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem(DARK_KEY, darkMode ? '1' : '0');
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem(SOUND_KEY, soundEnabled ? '1' : '0');
  }, [soundEnabled]);

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  // Load initial user, conversations, stories, and people directory
  useEffect(() => {
    if (!token) {
      setUser(null);
      return;
    }

    Promise.all([
      apiRequest<{ user: User }>('/api/auth/me', { token }),
      apiRequest<{ conversations: Conversation[] }>('/api/conversations', { token }),
      apiRequest<{ stories: Story[] }>('/api/stories', { token }),
      apiRequest<{ users: User[] }>('/api/users', { token }),
    ])
      .then(([meRes, convRes, storyRes, usersRes]) => {
        setUser(meRes.user);
        setConversations(convRes.conversations);
        setStories(storyRes.stories);
        setPeople(usersRes.users);
        if (convRes.conversations.length > 0 && !activeConvIdRef.current) {
          setActiveConvId(convRes.conversations[0].id);
        }
      })
      .catch(() => {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
      });
  }, [token]);

  // Connect Socket.IO
  useEffect(() => {
    if (!token || !user) return;
    const socketUrl = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '') || undefined;
    const socket = io(socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('presence:update', (data: { onlineUserIds: string[] }) => {
      setOnlineIds(new Set(data.onlineUserIds));
    });

    socket.on('conversations:sync', (data: { conversations: Conversation[] }) => {
      setConversations(data.conversations);
    });

    socket.on('user:updated', (data: { user: User }) => {
      const updatedUser = data.user;
      setPeople((prev) => prev.map((p) => (p.id === updatedUser.id ? { ...p, ...updatedUser } : p)));
      setConversations((prev) =>
        prev.map((c) => ({
          ...c,
          members: c.members.map((m) =>
            m.id === updatedUser.id
              ? {
                  ...m,
                  name: updatedUser.name,
                  bio: updatedUser.bio,
                  avatar_color: updatedUser.avatar_color,
                  avatar_url: updatedUser.avatar_url,
                }
              : m
          ),
        }))
      );
    });

    socket.on('stories:refresh', () => {
      apiRequest<{ stories: Story[] }>('/api/stories', { token })
        .then((res) => setStories(res.stories))
        .catch(() => {});
    });

    socket.on('message:new', (data: { message: Message }) => {
      const msg = data.message;
      const targetConv = conversationsRef.current.find((c) => c.id === msg.conversation_id);
      if (msg.sender_id !== user.id && soundEnabledRef.current && !targetConv?.is_muted) {
        playMessageChime();
      }
      if (msg.conversation_id === activeConvIdRef.current) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        if (msg.sender_id !== user.id) {
          socket.emit('conversation:read', { conversationId: msg.conversation_id });
        }
      }
    });

    socket.on('message:updated', (data: { message: Message }) => {
      const updated = data.message;
      if (updated.conversation_id === activeConvIdRef.current) {
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      }
    });

    socket.on('conversation:bump', (data: { conversationId: string; lastMessage: Message }) => {
      setConversations((prev) => {
        const target = prev.find((c) => c.id === data.conversationId);
        if (!target) {
          apiRequest<{ conversations: Conversation[] }>('/api/conversations', { token })
            .then((res) => setConversations(res.conversations))
            .catch(() => {});
          return prev;
        }
        const isCurrent = data.conversationId === activeConvIdRef.current;
        const isFromOther = data.lastMessage.sender_id !== user.id;
        const updatedConv: Conversation = {
          ...target,
          updated_at: data.lastMessage.created_at,
          unread_count: isCurrent || !isFromOther ? 0 : target.unread_count + 1,
          last_message: {
            id: data.lastMessage.id,
            sender_id: data.lastMessage.sender_id,
            sender_name: data.lastMessage.sender_name,
            message_type: data.lastMessage.message_type,
            content: data.lastMessage.content,
            deleted_at: data.lastMessage.deleted_at,
            created_at: data.lastMessage.created_at,
          },
        };
        return [updatedConv, ...prev.filter((c) => c.id !== data.conversationId)];
      });
    });

    socket.on(
      'typing:update',
      (data: { conversationId: string; userId: string; userName: string; isTyping: boolean }) => {
        setTypingMap((prev) => {
          const convTyping = { ...(prev[data.conversationId] || {}) };
          if (data.isTyping) {
            convTyping[data.userId] = data.userName;
          } else {
            delete convTyping[data.userId];
          }
          return { ...prev, [data.conversationId]: convTyping };
        });
      }
    );

    socket.on(
      'conversation:read',
      (data: { conversationId: string; userId: string; lastReadAt: string }) => {
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== data.conversationId) return c;
            return {
              ...c,
              unread_count: data.userId === user.id ? 0 : c.unread_count,
              members: c.members.map((m) =>
                m.id === data.userId ? { ...m, last_read_at: data.lastReadAt } : m
              ),
            };
          })
        );
      }
    );

    socket.on(
      'call:incoming',
      (data: {
        fromUser: { id: string; name: string };
        conversationId: string;
        offer: RTCSessionDescriptionInit;
        callType: 'audio' | 'video';
      }) => {
        setCallSession({
          direction: 'incoming',
          callType: data.callType,
          peerId: data.fromUser.id,
          peerName: data.fromUser.name,
          peerColor: '#0084ff',
          conversationId: data.conversationId,
          offer: data.offer,
        });
      }
    );

    socket.on(
      'group-call:status',
      (data: {
        conversationId: string;
        participants: Array<{ userId: string; name: string; callType: 'audio' | 'video' }>;
      }) => {
        setGroupCallStatus((prev) => ({
          ...prev,
          [data.conversationId]: data.participants,
        }));
      }
    );

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, user?.id]);

  // Fetch messages when active conversation or search changes
  useEffect(() => {
    if (!token || !activeConvId) {
      setMessages([]);
      return;
    }
    const qParam = inChatSearch.trim() ? `?q=${encodeURIComponent(inChatSearch.trim())}` : '';
    apiRequest<{ messages: Message[] }>(`/api/conversations/${activeConvId}/messages${qParam}`, {
      token,
    })
      .then((res) => {
        setMessages(res.messages);
        socketRef.current?.emit('conversation:read', { conversationId: activeConvId });
        setConversations((prev) =>
          prev.map((c) => (c.id === activeConvId ? { ...c, unread_count: 0 } : c))
        );
      })
      .catch(() => {});
  }, [activeConvId, inChatSearch, token]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConvId]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const filteredConvs = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return conversations.filter((c) => {
      if (unreadOnly && c.unread_count === 0) return false;
      if (!q) return true;
      if (c.is_group) return c.name.toLowerCase().includes(q);
      const other = c.members.find((m) => m.id !== user?.id);
      return (
        other?.name.toLowerCase().includes(q) ||
        other?.nickname.toLowerCase().includes(q) ||
        other?.username.toLowerCase().includes(q)
      );
    });
  }, [conversations, chatSearch, unreadOnly, user?.id]);

  const sortedPeople = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return people
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.username.toLowerCase().includes(q)
      )
      .sort((a, b) => Number(onlineIds.has(b.id)) - Number(onlineIds.has(a.id)));
  }, [people, chatSearch, onlineIds]);

  const seenByMessageMap = useMemo(() => {
    const map: Record<string, Conversation['members']> = {};
    if (!activeConv || !user || messages.length === 0) return map;
    for (const member of activeConv.members) {
      if (member.id === user.id) continue;
      const readMs = new Date(member.last_read_at).getTime();
      let lastSeenMsgId: string | null = null;
      for (const msg of messages) {
        if (new Date(msg.created_at).getTime() <= readMs) {
          lastSeenMsgId = msg.id;
        }
      }
      if (lastSeenMsgId) {
        map[lastSeenMsgId] = [...(map[lastSeenMsgId] || []), member];
      }
    }
    return map;
  }, [activeConv, messages, user]);

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.is_pinned && !m.deleted_at),
    [messages]
  );

  if (!token || !user) {
    return (
      <AuthScreen
        onAuth={(newToken, loggedUser) => {
          localStorage.setItem(TOKEN_KEY, newToken);
          setToken(newToken);
          setUser(loggedUser);
        }}
      />
    );
  }

  function getConvTitle(conv: Conversation): string {
    if (conv.is_group) return conv.name || 'Group Chat';
    const other = conv.members.find((m) => m.id !== user?.id) || conv.members[0];
    return other?.nickname || other?.name || 'Direct Message';
  }

  function getConvOther(conv: Conversation) {
    if (conv.is_group) return null;
    return conv.members.find((m) => m.id !== user?.id) || conv.members[0] || null;
  }

  function getDisplaySenderName(msg: Message): string {
    const member = activeConv?.members.find((m) => m.id === msg.sender_id);
    return member?.nickname || msg.sender_name;
  }

  async function openDirectChat(targetUserId: string) {
    if (!token) return;
    const res = await apiRequest<{ conversation: Conversation }>('/api/conversations/dm', {
      method: 'POST',
      token,
      body: JSON.stringify({ targetUserId }),
    });
    setConversations((prev) =>
      prev.some((c) => c.id === res.conversation.id)
        ? prev
        : [res.conversation, ...prev]
    );
    setActiveConvId(res.conversation.id);
    setSidebarTab('chats');
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    if (!activeConvId || !socketRef.current) return;
    socketRef.current.emit('typing:start', { conversationId: activeConvId });
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      socketRef.current?.emit('typing:stop', { conversationId: activeConvId });
    }, 1500);
  }

  function sendMessage(e?: FormEvent, overrideContent?: string) {
    e?.preventDefault();
    if (!activeConvId || !socketRef.current) return;

    if (editingMsg) {
      if (!draft.trim()) return;
      socketRef.current.emit('message:edit', {
        messageId: editingMsg.id,
        content: draft.trim(),
      });
      setEditingMsg(null);
      setDraft('');
      return;
    }

    const text = (overrideContent ?? draft).trim();
    if (!text) return;

    socketRef.current.emit('typing:stop', { conversationId: activeConvId });
    socketRef.current.emit('message:send', {
      conversationId: activeConvId,
      messageType: 'text',
      content: text,
      replyToId: replyTo?.id ?? null,
    });
    if (!overrideContent) setDraft('');
    setReplyTo(null);
    setEmojiPickerOpen(false);
  }

  function handleImageSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeConvId || !socketRef.current) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      socketRef.current?.emit('message:send', {
        conversationId: activeConvId,
        messageType: 'image',
        content: file.name,
        mediaUrl: dataUrl,
        replyToId: replyTo?.id ?? null,
      });
      setReplyTo(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function toggleVoiceRecording() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          if (activeConvId) {
            socketRef.current?.emit('message:send', {
              conversationId: activeConvId,
              messageType: 'audio',
              content: `Voice note (${recordSeconds}s)`,
              mediaUrl: String(reader.result || ''),
            });
          }
          setRecordSeconds(0);
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordSeconds(0);
      setRecording(true);
    } catch {
      alert('Microphone access is needed to record voice notes.');
    }
  }

  function startCall(callType: 'audio' | 'video') {
    if (!activeConv) return;
    if (activeConv.is_group) {
      setGroupCallSession({
        conversationId: activeConv.id,
        groupName: activeConv.name || 'Group Call',
        callType,
      });
      return;
    }
    const peer = getConvOther(activeConv);
    if (!peer) return;
    setCallSession({
      direction: 'outgoing',
      callType,
      peerId: peer.id,
      peerName: peer.nickname || peer.name,
      peerColor: peer.avatar_color,
      conversationId: activeConv.id,
    });
  }

  function logout() {
    localStorage.removeItem(TOKEN_KEY);
    socketRef.current?.disconnect();
    setToken(null);
    setUser(null);
  }

  const activeTypingNames = activeConv ? Object.values(typingMap[activeConv.id] || {}) : [];
  const activeOther = activeConv ? getConvOther(activeConv) : null;
  const activeTheme = activeConv?.theme_color || '#0084ff';
  const activeGroupCallPeers = activeConv ? groupCallStatus[activeConv.id] || [] : [];

  return (
    <div className="flex h-screen overflow-hidden bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* LEFT SIDEBAR: Chats / People + Active Stories */}
      <aside className="flex w-80 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:w-96">
        <div className="flex items-center justify-between px-4 py-3.5">
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="flex items-center gap-2.5 rounded-xl p-1 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Edit profile"
          >
            <Avatar name={user.name} color={user.avatar_color} url={user.avatar_url} online />
            <div>
              <h1 className="text-base font-bold leading-tight">{user.name}</h1>
              <p className="text-[11px] text-slate-500">@{user.username} · Edit profile</p>
            </div>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              title={soundEnabled ? 'Mute sound chimes' : 'Enable sound chimes'}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              title="Toggle theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              className="rounded-full bg-slate-100 p-2 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
              title="New message or group"
            >
              <MessageSquarePlus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={logout}
              className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-red-50 hover:text-red-600 dark:bg-slate-800 dark:text-slate-300"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Chats vs People Switcher */}
        <div className="mx-4 mb-2 flex gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSidebarTab('chats')}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold ${
              sidebarTab === 'chats'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-500'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" /> Chats
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('people')}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold ${
              sidebarTab === 'people'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-500'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> People ({onlineIds.size} online)
          </button>
        </div>

        {/* Search Conversations / People */}
        <div className="flex items-center gap-2 px-4 pb-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
              placeholder={sidebarTab === 'chats' ? 'Search Messenger' : 'Search people'}
              className="w-full rounded-full bg-slate-100 py-2 pl-9 pr-4 text-sm focus:outline-none dark:bg-slate-800"
            />
          </div>
          {sidebarTab === 'chats' && (
            <button
              type="button"
              onClick={() => setUnreadOnly((u) => !u)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                unreadOnly
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Unread
            </button>
          )}
        </div>

        {/* Stories Strip */}
        <div className="flex gap-3 overflow-x-auto border-b border-slate-100 px-4 pb-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setCreateStoryOpen(true)}
            className="flex shrink-0 flex-col items-center gap-1"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-950/40">
              <Plus className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Your Story
            </span>
          </button>

          {stories.map((story) => (
            <button
              key={story.id}
              type="button"
              onClick={() => setViewingStory(story)}
              className="flex shrink-0 flex-col items-center gap-1"
            >
              <div className="rounded-full bg-gradient-to-tr from-blue-500 via-purple-500 to-pink-500 p-0.5">
                <Avatar
                  name={story.user_name}
                  color={story.user_avatar_color}
                  url={story.user_avatar_url}
                  size="lg"
                  online={onlineIds.has(story.user_id)}
                />
              </div>
              <span className="max-w-[54px] truncate text-[11px] font-medium">
                {story.user_name.split(' ')[0]}
              </span>
            </button>
          ))}
        </div>

        {/* Chats List OR People Directory */}
        {sidebarTab === 'chats' ? (
          <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
            {filteredConvs.map((conv) => {
              const other = getConvOther(conv);
              const isOnline = other ? onlineIds.has(other.id) : false;
              const isSelected = conv.id === activeConvId;
              const typingHere = Object.values(typingMap[conv.id] || {});
              const title = getConvTitle(conv);

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConvId(conv.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition ${
                    isSelected
                      ? 'bg-blue-50 dark:bg-blue-950/40'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  {other ? (
                    <Avatar
                      name={other.name}
                      color={other.avatar_color}
                      url={other.avatar_url}
                      size="lg"
                      online={isOnline}
                    />
                  ) : (
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-bold text-white"
                      style={{ backgroundColor: conv.theme_color }}
                    >
                      {title.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-sm ${
                          conv.unread_count > 0 ? 'font-bold' : 'font-semibold'
                        }`}
                      >
                        {title}
                      </span>
                      {conv.last_message && (
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {formatShortTime(conv.last_message.created_at)}
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p
                        className={`truncate text-xs ${
                          typingHere.length > 0
                            ? 'font-medium text-blue-600'
                            : conv.unread_count > 0
                              ? 'font-semibold text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {typingHere.length > 0
                          ? `${typingHere[0]} is typing...`
                          : conv.last_message
                            ? conv.last_message.message_type === 'image'
                              ? '📷 Sent a photo'
                              : conv.last_message.message_type === 'audio'
                                ? '🎤 Sent a voice note'
                                : conv.last_message.content
                            : 'Start a conversation'}
                      </p>
                      {conv.unread_count > 0 && (
                        <span
                          className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: conv.theme_color }}
                        >
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {sortedPeople.map((person) => {
              const isOnline = onlineIds.has(person.id);
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => openDirectChat(person.id)}
                  className="flex w-full items-center justify-between rounded-2xl px-3 py-2.5 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800/60"
                >
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={person.name}
                      color={person.avatar_color}
                      url={person.avatar_url}
                      size="md"
                      online={isOnline}
                    />
                    <div>
                      <div className="text-sm font-semibold">{person.name}</div>
                      <div className="text-xs text-slate-500">
                        {isOnline ? (
                          <span className="text-emerald-600">Active now</span>
                        ) : (
                          formatLastSeen(person.last_seen_at)
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-blue-600">Message</span>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* CENTER CHAT PANE */}
      <main className="flex flex-1 flex-col bg-slate-50/50 dark:bg-slate-950">
        {!activeConv ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-slate-400">
            <MessageSquarePlus className="h-12 w-12 opacity-40" />
            <p className="text-sm">Select a conversation or start a new chat.</p>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                {activeOther ? (
                  <Avatar
                    name={activeOther.name}
                    color={activeOther.avatar_color}
                    url={activeOther.avatar_url}
                    online={onlineIds.has(activeOther.id)}
                  />
                ) : (
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-full font-bold text-white"
                    style={{ backgroundColor: activeTheme }}
                  >
                    {getConvTitle(activeConv).slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <h2 className="text-sm font-bold">{getConvTitle(activeConv)}</h2>
                  <p className="text-xs text-slate-500">
                    {activeTypingNames.length > 0 ? (
                      <span className="font-medium text-blue-600">
                        {activeTypingNames.join(', ')} typing...
                      </span>
                    ) : activeOther ? (
                      onlineIds.has(activeOther.id) ? (
                        <span className="text-emerald-600">Active now</span>
                      ) : (
                        formatLastSeen(activeOther.last_seen_at)
                      )
                    ) : (
                      `${activeConv.members.length} members`
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5" style={{ color: activeTheme }}>
                <button
                  type="button"
                  onClick={() => setInChatSearchOpen((v) => !v)}
                  className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Search messages"
                >
                  <Search className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => startCall('audio')}
                  className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title={activeConv.is_group ? 'Start Group Voice Call' : 'Start Voice Call'}
                >
                  <Phone className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => startCall('video')}
                  className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title={activeConv.is_group ? 'Start Group Video Call' : 'Start Video Call'}
                >
                  <Video className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setInfoOpen((v) => !v)}
                  className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Chat Info"
                >
                  <Info className="h-5 w-5" />
                </button>
              </div>
            </header>

            {/* Active Group Call Banner */}
            {activeConv.is_group && activeGroupCallPeers.length > 0 && !groupCallSession && (
              <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Group {activeGroupCallPeers[0].callType} call active ({activeGroupCallPeers.length}{' '}
                  in call)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setGroupCallSession({
                      conversationId: activeConv.id,
                      groupName: activeConv.name || 'Group Call',
                      callType: activeGroupCallPeers[0].callType,
                    })
                  }
                  className="rounded-full bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-500"
                >
                  Join Call
                </button>
              </div>
            )}

            {/* In-chat Search Bar */}
            {inChatSearchOpen && (
              <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-5 py-2 dark:border-slate-800 dark:bg-slate-900">
                <Search className="h-4 w-4 text-slate-400" />
                <input
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  placeholder="Search inside this conversation..."
                  className="flex-1 bg-transparent text-sm focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setInChatSearch('');
                    setInChatSearchOpen(false);
                  }}
                  className="text-xs text-slate-400 hover:text-slate-600"
                >
                  Close
                </button>
              </div>
            )}

            {/* Pinned Message Banner */}
            {pinnedMessages.length > 0 && (
              <div className="flex items-center justify-between border-b border-slate-200 bg-amber-50/80 px-5 py-2 text-xs dark:border-slate-800 dark:bg-amber-950/30">
                <div className="flex items-center gap-2 truncate">
                  <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span className="font-semibold text-amber-700 dark:text-amber-300">Pinned:</span>
                  <span className="truncate text-slate-700 dark:text-slate-200">
                    {pinnedMessages[pinnedMessages.length - 1].content || 'Media'}
                  </span>
                </div>
              </div>
            )}

            {/* Message Thread */}
            <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4">
              {messages.map((msg) => {
                if (msg.message_type === 'system') {
                  return (
                    <div key={msg.id} className="py-2 text-center text-xs text-slate-400">
                      {msg.content}
                    </div>
                  );
                }

                const isMine = msg.sender_id === user.id;
                const seenMembers = seenByMessageMap[msg.id] || [];
                const reactionCounts = msg.reactions.reduce<Record<string, number>>((acc, r) => {
                  acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                  return acc;
                }, {});

                return (
                  <div key={msg.id} className="space-y-1">
                    <div
                      className={`group flex items-end gap-2 ${
                        isMine ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!isMine && (
                        <Avatar
                          name={msg.sender_name}
                          color={msg.sender_avatar_color}
                          url={msg.sender_avatar_url}
                          size="sm"
                        />
                      )}

                      {/* Hover Action Bar (left side for mine) */}
                      {isMine && !msg.deleted_at && (
                        <div className="hidden items-center gap-1 rounded-full bg-white px-2 py-1 shadow-sm group-hover:flex dark:bg-slate-800">
                          {REACTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() =>
                                socketRef.current?.emit('message:react', {
                                  messageId: msg.id,
                                  conversationId: msg.conversation_id,
                                  emoji: em,
                                })
                              }
                              className="text-xs transition hover:scale-125"
                            >
                              {em}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            className="p-1 text-slate-400 hover:text-slate-700"
                            title="Reply"
                          >
                            <CornerUpLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setForwardingMsg(msg)}
                            className="p-1 text-slate-400 hover:text-slate-700"
                            title="Forward"
                          >
                            <Forward className="h-3.5 w-3.5" />
                          </button>
                          {msg.message_type === 'text' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(msg);
                                setDraft(msg.content);
                              }}
                              className="p-1 text-slate-400 hover:text-slate-700"
                              title="Edit"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              socketRef.current?.emit('message:pin', {
                                messageId: msg.id,
                                conversationId: msg.conversation_id,
                              })
                            }
                            className="p-1 text-slate-400 hover:text-amber-500"
                            title={msg.is_pinned ? 'Unpin' : 'Pin'}
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              socketRef.current?.emit('message:unsend', { messageId: msg.id })
                            }
                            className="p-1 text-slate-400 hover:text-red-500"
                            title="Unsend"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      <div className={`max-w-[70%] space-y-1 ${isMine ? 'items-end' : 'items-start'}`}>
                        {activeConv.is_group && !isMine && (
                          <div className="px-2 text-[11px] font-medium text-slate-400">
                            {getDisplaySenderName(msg)}
                          </div>
                        )}

                        {msg.is_forwarded && !msg.deleted_at && (
                          <div className="flex items-center gap-1 px-2 text-[10px] italic text-slate-400">
                            <Forward className="h-3 w-3" /> Forwarded
                          </div>
                        )}

                        {msg.reply_to_id && !msg.deleted_at && (
                          <div className="rounded-xl bg-slate-200/70 px-3 py-1.5 text-xs text-slate-600 dark:bg-slate-800/80 dark:text-slate-300">
                            <span className="font-semibold">{msg.reply_to_sender_name}: </span>
                            <span className="truncate">
                              {msg.reply_to_type === 'image'
                                ? '📷 Photo'
                                : msg.reply_to_type === 'audio'
                                  ? '🎤 Voice note'
                                  : msg.reply_to_content}
                            </span>
                          </div>
                        )}

                        <div className="relative">
                          {msg.deleted_at ? (
                            <div className="rounded-2xl border border-slate-200 px-3.5 py-2 text-xs italic text-slate-400 dark:border-slate-700">
                              {getDisplaySenderName(msg)} unsent a message
                            </div>
                          ) : msg.message_type === 'image' ? (
                            <img
                              src={msg.media_url}
                              alt={msg.content || 'Attachment'}
                              onClick={() => setLightboxUrl(msg.media_url)}
                              className="max-h-72 cursor-pointer rounded-2xl object-cover shadow-sm transition hover:opacity-95"
                            />
                          ) : msg.message_type === 'audio' ? (
                            <div
                              className="rounded-2xl px-3 py-2"
                              style={{
                                backgroundColor: isMine ? activeTheme : undefined,
                              }}
                            >
                              <audio controls src={msg.media_url} className="h-8 max-w-[240px]" />
                            </div>
                          ) : (
                            <div
                              className={`rounded-2xl px-4 py-2 text-sm leading-relaxed shadow-sm ${
                                isMine
                                  ? 'text-white'
                                  : 'bg-white text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                              }`}
                              style={isMine ? { backgroundColor: activeTheme } : undefined}
                            >
                              {msg.content}
                              <span
                                className={`ml-2 text-[10px] ${
                                  isMine ? 'text-white/75' : 'text-slate-400'
                                }`}
                              >
                                {formatShortTime(msg.created_at)}
                                {msg.edited_at ? ' · edited' : ''}
                              </span>
                            </div>
                          )}

                          {Object.keys(reactionCounts).length > 0 && !msg.deleted_at && (
                            <div
                              className={`mt-1 flex w-fit gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs shadow-sm dark:border-slate-700 dark:bg-slate-900 ${
                                isMine ? 'ml-auto' : ''
                              }`}
                            >
                              {Object.entries(reactionCounts).map(([emoji, count]) => (
                                <span key={emoji}>
                                  {emoji}
                                  {count > 1 ? ` ${count}` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Hover Action Bar (right side for incoming) */}
                      {!isMine && !msg.deleted_at && (
                        <div className="hidden items-center gap-1 rounded-full bg-white px-2 py-1 shadow-sm group-hover:flex dark:bg-slate-800">
                          {REACTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() =>
                                socketRef.current?.emit('message:react', {
                                  messageId: msg.id,
                                  conversationId: msg.conversation_id,
                                  emoji: em,
                                })
                              }
                              className="text-xs transition hover:scale-125"
                            >
                              {em}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            className="p-1 text-slate-400 hover:text-slate-700"
                            title="Reply"
                          >
                            <CornerUpLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setForwardingMsg(msg)}
                            className="p-1 text-slate-400 hover:text-slate-700"
                            title="Forward"
                          >
                            <Forward className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              socketRef.current?.emit('message:pin', {
                                messageId: msg.id,
                                conversationId: msg.conversation_id,
                              })
                            }
                            className="p-1 text-slate-400 hover:text-amber-500"
                            title={msg.is_pinned ? 'Unpin' : 'Pin'}
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Read Receipts (Messenger tiny avatar row) */}
                    {seenMembers.length > 0 && (
                      <div className="flex justify-end gap-1 pr-1">
                        {seenMembers.map((m) => (
                          <Avatar
                            key={m.id}
                            name={m.name}
                            color={m.avatar_color}
                            url={m.avatar_url}
                            size="xs"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {activeTypingNames.length > 0 && (
                <div className="flex items-center gap-2 pl-10">
                  <div className="flex items-center gap-1 rounded-2xl bg-white px-3.5 py-2.5 shadow-sm dark:bg-slate-800">
                    <span className="typing-dot h-2 w-2 rounded-full bg-slate-400" />
                    <span className="typing-dot h-2 w-2 rounded-full bg-slate-400" />
                    <span className="typing-dot h-2 w-2 rounded-full bg-slate-400" />
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Reply / Edit Banner */}
            {(replyTo || editingMsg) && (
              <div className="flex items-center justify-between border-t border-slate-200 bg-white px-5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="truncate">
                  <span className="font-semibold text-blue-600">
                    {editingMsg
                      ? 'Editing message'
                      : `Replying to ${replyTo ? getDisplaySenderName(replyTo) : ''}`}
                    :{' '}
                  </span>
                  <span className="text-slate-500">
                    {(editingMsg || replyTo)?.content || 'Attachment'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    if (editingMsg) setDraft('');
                  }}
                  className="rounded-full p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Composer Footer */}
            <footer className="relative border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
              {emojiPickerOpen && (
                <div className="absolute bottom-16 right-16 flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => handleDraftChange(draft + em)}
                      className="rounded-lg p-1 text-xl hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={(e) => sendMessage(e)} className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageSelect}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  style={{ color: activeTheme }}
                  title="Send photo"
                >
                  <ImageIcon className="h-5 w-5" />
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="hidden rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800 sm:inline-flex"
                  style={{ color: activeTheme }}
                  title="Attach file"
                >
                  <Paperclip className="h-5 w-5" />
                </button>

                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  className={`rounded-full p-2 transition ${
                    recording
                      ? 'animate-pulse bg-red-100 text-red-600'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={!recording ? { color: activeTheme } : undefined}
                  title={recording ? 'Stop & send voice note' : 'Record voice note'}
                >
                  {recording ? <Square className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>

                {recording ? (
                  <div className="flex-1 rounded-full bg-red-50 px-4 py-2 text-sm font-medium text-red-600 dark:bg-red-950/50">
                    Recording voice note... {recordSeconds}s (click stop to send)
                  </div>
                ) : (
                  <div className="flex flex-1 items-center rounded-full bg-slate-100 px-4 py-2 dark:bg-slate-800">
                    <input
                      value={draft}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      placeholder="Aa"
                      className="w-full bg-transparent text-sm focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setEmojiPickerOpen((v) => !v)}
                      style={{ color: activeTheme }}
                    >
                      <Smile className="h-5 w-5" />
                    </button>
                  </div>
                )}

                {draft.trim() ? (
                  <button
                    type="submit"
                    className="rounded-full p-2.5 text-white transition hover:opacity-90"
                    style={{ backgroundColor: activeTheme }}
                    title="Send"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => sendMessage(undefined, activeConv.emoji_shortcut || '👍')}
                    className="rounded-full px-2 py-1 text-xl transition hover:scale-110"
                    title="Send quick reaction"
                  >
                    {activeConv.emoji_shortcut || '👍'}
                  </button>
                )}
              </form>
            </footer>
          </>
        )}
      </main>

      {/* RIGHT DRAWER: Chat Info, Nicknames & Theme Customization */}
      {activeConv && infoOpen && (
        <ChatInfoDrawer
          token={token}
          meId={user.id}
          conversation={activeConv}
          messages={messages}
          onlineIds={onlineIds}
          onClose={() => setInfoOpen(false)}
          onUpdated={(updated) =>
            setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
          }
          onLeftGroup={(leftId) => {
            setConversations((prev) => prev.filter((c) => c.id !== leftId));
            setActiveConvId(null);
          }}
        />
      )}

      {/* MODALS */}
      {profileOpen && (
        <ProfileModal
          token={token}
          user={user}
          onClose={() => setProfileOpen(false)}
          onUpdated={(updatedUser) => setUser(updatedUser)}
        />
      )}

      {forwardingMsg && (
        <ForwardModal
          token={token}
          meId={user.id}
          message={forwardingMsg}
          conversations={conversations}
          onClose={() => setForwardingMsg(null)}
        />
      )}

      {newChatOpen && (
        <NewChatModal
          token={token}
          onlineIds={onlineIds}
          onClose={() => setNewChatOpen(false)}
          onConversationReady={(conv) => {
            setConversations((prev) =>
              prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]
            );
            setActiveConvId(conv.id);
          }}
        />
      )}

      {createStoryOpen && (
        <CreateStoryModal
          token={token}
          onClose={() => setCreateStoryOpen(false)}
          onCreated={() => {
            apiRequest<{ stories: Story[] }>('/api/stories', { token })
              .then((res) => setStories(res.stories))
              .catch(() => {});
          }}
        />
      )}

      {viewingStory && (
        <StoryViewerModal story={viewingStory} onClose={() => setViewingStory(null)} />
      )}

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
        >
          <img src={lightboxUrl} alt="Full preview" className="max-h-full max-w-full rounded-xl" />
        </div>
      )}

      {callSession && socketRef.current && (
        <CallModal
          socket={socketRef.current}
          session={callSession}
          onClose={() => setCallSession(null)}
        />
      )}

      {groupCallSession && socketRef.current && (
        <GroupCallModal
          socket={socketRef.current}
          conversationId={groupCallSession.conversationId}
          groupName={groupCallSession.groupName}
          myName={user.name}
          callType={groupCallSession.callType}
          onClose={() => setGroupCallSession(null)}
        />
      )}
    </div>
  );
}
