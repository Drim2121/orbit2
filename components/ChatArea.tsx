import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { UserStatus } from '../types';
import type { Channel, Message, MessageAttachment, User } from '../types';
import { backend } from '../services/backend';
import { Icons } from './Icons';
import { translations } from '../translations';
import { sounds } from '../services/soundService';
import { isNewDay, formatFullDate, formatLastSeen } from '../utils/dateUtils';
import { ImageLightbox } from './Modals';
import { VirtualizedMessageList } from './VirtualizedMessageList';
import { LazyImage } from './LazyMedia';
import { useChannelMessages, useChannelPins, useChannelSearch, useGlobalSearch } from '../services/messageQueries';
import type { VariableSizeList } from 'react-window';
import { MessageContent } from './MessageContent';

interface ChatAreaProps {
  lang: 'en' | 'ru';
  channel: Channel;
  currentUser: User;
  onOpenProfile: (user: User) => void;
  onNavigateToChannel?: (channelId: string) => void;
  onRequestJump?: (channelId: string, messageId: string) => void;
  pendingJumpMessageId?: string | null;
  onClearPendingJump?: () => void;
  isActive?: boolean;
}

type PendingAttachment = {
  url: string;
  kind: 'image' | 'file';
  name?: string;
  size?: number;
  mime?: string;
};

type RenderItem =
  | { kind: 'day'; id: string; key: string; createdAt: string }
  | { kind: 'message'; id: string; key: string; message: Message; isSequential: boolean; time: string; isMe: boolean };

type MessageListProps = {
  channelId: string;
  items: RenderItem[];
  itemKey: (item: RenderItem, index: number) => string;
  renderItem: (item: RenderItem, index: number) => React.ReactNode;
  listRef: React.RefObject<VariableSizeList>;
  outerRef: React.RefObject<HTMLDivElement>;
  sizeMapRef: React.MutableRefObject<Map<string, number>>;
  initialScrollOffset: number | null;
  onScrollOffsetChange: (offset: number, atBottom: boolean) => void;
};

const MessageList = React.memo<MessageListProps>(({
  channelId,
  items,
  itemKey,
  renderItem,
  listRef,
  outerRef,
  sizeMapRef,
  initialScrollOffset,
  onScrollOffsetChange
}) => (
  <div className="flex-1 min-h-0 min-w-0 w-full overflow-x-hidden">
    <VirtualizedMessageList
      key={channelId}
      items={items}
      itemKey={itemKey}
      listRef={listRef}
      outerRef={outerRef}
      sizeMapRef={sizeMapRef}
      initialScrollOffset={initialScrollOffset ?? 0}
      onScrollOffsetChange={onScrollOffsetChange}
      className="h-full px-4 py-4 w-full min-w-0"
      estimatedItemSize={96}
      renderItem={renderItem}
    />
  </div>
));

MessageList.displayName = 'MessageList';

export const ChatArea: React.FC<ChatAreaProps> = ({
  lang,
  channel,
  currentUser,
  onOpenProfile,
  onNavigateToChannel,
  onRequestJump,
  pendingJumpMessageId,
  onClearPendingJump,
  isActive
}) => {
  const queryClient = useQueryClient();
  const { data: messagesData } = useChannelMessages(channel.id);
  const messages = messagesData?.messages || [];
  const { data: pins = [] } = useChannelPins(channel.id);
  const [authors, setAuthors] = useState<Record<string, User>>({});
  const [inputValue, setInputValue] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [liveParticipant, setLiveParticipant] = useState<User | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [threadRootId, setThreadRootId] = useState<string | null>(null);
  const [threadReplyTo, setThreadReplyTo] = useState<Message | null>(null);
  const [threadInput, setThreadInput] = useState('');
  const [isThreadSending, setIsThreadSending] = useState(false);
  const [sendBlockedUntil, setSendBlockedUntil] = useState<number | null>(null);
  const [sendBlockMessage, setSendBlockMessage] = useState<string | null>(null);
  const [sendBlockTick, setSendBlockTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [openReaction, setOpenReaction] = useState<{ messageId: string; emoji: string } | null>(null);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [reactionUsers, setReactionUsers] = useState<Record<string, User>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [historyMessage, setHistoryMessage] = useState<Message | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [isFetchingOlder, setIsFetchingOlder] = useState(false);
  const [imageMetaTick, setImageMetaTick] = useState(0);
  const listRef = useRef<VariableSizeList>(null);
  const listOuterRef = useRef<HTMLDivElement>(null);
  const sizeMapRef = useRef<Map<string, number>>(new Map());
  const imageMetaRef = useRef<Map<string, number>>(new Map());
  const atBottomRef = useRef(true);
  const blockLoadOlderRef = useRef(true);
  const lastItemCountRef = useRef(0);
  const autoScrollRef = useRef<{ channelId: string | null; pending: boolean }>({ channelId: null, pending: false });
  const autoScrollTimersRef = useRef<{ raf: number | null; timeout: number | null }>({ raf: null, timeout: null });
  const renderItemsRef = useRef<RenderItem[]>([]);
  const channelIdRef = useRef(channel.id);
  const prevIsActiveRef = useRef(true);
  const lastPasteRef = useRef<{ sig: string; ts: number } | null>(null);
  const scrollMemoryRef = useRef(new Map<string, { offset: number; atBottom: boolean }>());
  const scrollSaveTimerRef = useRef<number | null>(null);
  const pendingScrollSaveRef = useRef<{ channelId: string; offset: number; atBottom: boolean } | null>(null);
  const restoreTargetRef = useRef<{ channelId: string; offset: number; atBottom: boolean } | null>(null);
  const restoredChannelsRef = useRef(new Set<string>());
  const activeChannelIdRef = useRef(channel.id);
  const remeasureRef = useRef<{ raf: number | null; index: number | null }>({ raf: null, index: null });
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const authorsRef = useRef(authors);
  const t = translations[lang];
  const channelSearch = useChannelSearch(channel.id, searchQuery);
  const globalSearch = useGlobalSearch(currentUser?.id || null, globalSearchQuery);
  const [initialScrollOffset, setInitialScrollOffset] = useState<number | null>(null);
  const isVirtualized = true;

  const isSendBlocked = Boolean(sendBlockedUntil && sendBlockedUntil > Date.now());
  const remainingBlockMs = sendBlockedUntil
    ? Math.max(0, sendBlockedUntil - (sendBlockTick || Date.now()))
    : 0;

  useEffect(() => {
    if (!sendBlockedUntil) return;
    const timer = window.setInterval(() => {
      setSendBlockTick(Date.now());
      if (sendBlockedUntil <= Date.now()) {
        setSendBlockedUntil(null);
        setSendBlockMessage(null);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [sendBlockedUntil]);

  const formatRetry = (ms: number) => `${Math.max(1, Math.ceil(ms / 1000))}s`;

  const handleSendError = (err: any) => {
    const code = err?.code || err?.message;
    if (code === 'RATE_LIMIT') {
      const retryAfterMs = Number(err?.retryAfterMs) || 1000;
      setSendBlockedUntil(Date.now() + retryAfterMs);
      setSendBlockMessage(t.spamRateLimit.replace('{seconds}', formatRetry(retryAfterMs)));
      return true;
    }
    if (code === 'MUTED') {
      const mutedUntil = Number(err?.mutedUntil) || 0;
      const retryAfterMs = Number(err?.retryAfterMs) || Math.max(0, mutedUntil - Date.now());
      setSendBlockedUntil(Date.now() + retryAfterMs);
      setSendBlockMessage(t.spamMuted.replace('{seconds}', formatRetry(retryAfterMs)));
      return true;
    }
    if (code === 'EMPTY_MESSAGE') {
      setSendBlockMessage(t.spamEmpty);
      return true;
    }
    return false;
  };

  useEffect(() => {
    authorsRef.current = authors;
  }, [authors]);

  const isUploading = uploadingCount > 0;

  function getApiBaseUrl() {
    const v = import.meta.env as any;
    const fromEnv =
      (v.VITE_API_URL as string | undefined) ||
      (v.VITE_API_BASE_URL as string | undefined) ||
      (v.VITE_SIGNALING_URL as string | undefined) ||
      (v.VITE_SOCKET_URL as string | undefined);
    return fromEnv && String(fromEnv).trim() ? String(fromEnv).trim() : '';
  }

  function buildApiUrl(path: string) {
    const base = getApiBaseUrl();
    if (!base) return path;
    return `${base.replace(/\/$/, '')}${path}`;
  }

  function resolveAttachmentUrl(url: string) {
    if (url.startsWith('http') || url.startsWith('data:')) return url;
    return buildApiUrl(url);
  }

  function extractFileName(value: string) {
    if (value.startsWith('data:')) return 'attachment';
    const clean = value.split('?')[0].split('#')[0];
    const parts = clean.split('/');
    return parts[parts.length - 1] || 'file';
  }

  function formatFileSize(size?: number) {
    if (!size || Number.isNaN(size)) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let current = size;
    let unitIndex = 0;
    while (current >= 1024 && unitIndex < units.length - 1) {
      current /= 1024;
      unitIndex += 1;
    }
    return `${current.toFixed(current >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
  }

  function normalizeAttachment(attachment: string | MessageAttachment): PendingAttachment | null {
    const value = typeof attachment === 'string' ? { url: attachment } : attachment;
    if (!value?.url) return null;
    const url = value.url;
    const mime = value.mime;
    const name = value.name || extractFileName(url);
    const isImage =
      value.kind === 'image' ||
      (mime ? mime.startsWith('image/') : false) ||
      url.startsWith('data:image/') ||
      /\.(png|jpe?g|webp|gif)$/i.test(url);
    return {
      url,
      name,
      mime,
      size: value.size,
      kind: isImage ? 'image' : 'file'
    };
  }

  function getReactionMap(reactions: Message['reactions']) {
    if (!reactions) return {};
    if (Array.isArray(reactions)) {
      return reactions.reduce<Record<string, string[]>>((acc, r) => {
        if (r?.emoji) acc[r.emoji] = Array.isArray(r.userIds) ? r.userIds : [];
        return acc;
      }, {});
    }
    return reactions as Record<string, string[]>;
  }

  const normalizedMessages = useMemo(() => {
    const map = new Map<string, Message>();
    messages.forEach((msg) => {
      if (!msg?.id) return;
      map.set(msg.id, msg);
    });
    const list = Array.from(map.values());
    list.sort((a, b) => {
      const ta = Date.parse(a.createdAt || '') || 0;
      const tb = Date.parse(b.createdAt || '') || 0;
      if (ta !== tb) return ta - tb;
      return a.id.localeCompare(b.id);
    });
    return list;
  }, [messages]);

  const messagesById = useMemo(() => {
    const map: Record<string, Message> = {};
    normalizedMessages.forEach((msg) => {
      map[msg.id] = msg;
    });
    return map;
  }, [normalizedMessages]);

  function truncateText(value: string, max = 120) {
    const singleLine = value.replace(/\s+/g, ' ').trim();
    if (singleLine.length <= max) return singleLine;
    const sliceLength = Math.max(0, max - 3);
    return `${singleLine.slice(0, sliceLength)}...`;
  }

  function getReplyPreview(message: Message | null) {
    if (!message) return lang === 'ru' ? 'Сообщение удалено' : 'Message deleted';
    if (message.content && message.content.trim()) {
      return truncateText(message.content, 120);
    }
    const attachments = message.attachments || [];
    if (attachments.length > 0) {
      const normalized = attachments.map(normalizeAttachment).filter(Boolean) as PendingAttachment[];
      const hasImage = normalized.some((item) => item.kind === 'image');
      if (hasImage) return lang === 'ru' ? '[image] Изображение' : '[image] Image';
      return lang === 'ru' ? '[file] Вложение' : '[file] Attachment';
    }
    return lang === 'ru' ? 'Сообщение удалено' : 'Message deleted';
  }

  function buildRenderItems(source: Message[]) {
    const items: RenderItem[] = [];
    let prev: Message | null = null;
    source.forEach((msg) => {
      const showNewDay = !prev || isNewDay(prev.createdAt, msg.createdAt);
      if (showNewDay) {
        const dayKey = msg.createdAt ? new Date(msg.createdAt).toISOString().slice(0, 10) : msg.id;
        const key = `${channel.id}:day:${dayKey}`;
        items.push({ kind: 'day', id: key, key, createdAt: msg.createdAt });
      }
      const isSequential = !showNewDay && prev && prev.authorId === msg.authorId && !msg.replyToId;
      const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const clientId = (msg as any)?.clientId;
      const baseId = msg.id || clientId || `${msg.authorId}-${msg.createdAt}`;
      const key = `${channel.id}:msg:${baseId}`;
      items.push({
        kind: 'message',
        id: key,
        key,
        message: msg,
        isSequential: Boolean(isSequential),
        time,
        isMe: msg.authorId === currentUser.id
      });
      prev = msg;
    });
    return items;
  }

  const renderItems = useMemo<RenderItem[]>(() => buildRenderItems(normalizedMessages), [normalizedMessages, currentUser.id, channel.id]);
  useEffect(() => {
    renderItemsRef.current = renderItems;
  }, [renderItems]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const firstIds = renderItems.slice(0, 3).map((item) => item.key);
    console.info('[ChatArea] list', `count=${renderItems.length}`, `virtualized=${isVirtualized}`, `firstIds=${firstIds.join(',')}`);
  }, [renderItems, isVirtualized]);

  const itemKey = useCallback((item: RenderItem) => item.key, []);

  const requestRemeasureFrom = useCallback((index: number) => {
    const nextIndex = Math.max(0, index);
    const state = remeasureRef.current;
    if (state.index === null || nextIndex < state.index) {
      state.index = nextIndex;
    }
    if (state.raf != null) return;
    state.raf = window.requestAnimationFrame(() => {
      const start = remeasureRef.current.index ?? 0;
      remeasureRef.current.index = null;
      remeasureRef.current.raf = null;
      if (!listRef.current) return;
      listRef.current.resetAfterIndex(start, true);
      if (atBottomRef.current || autoScrollRef.current.pending) {
        requestScrollToBottom('remeasure');
      }
    });
  }, []);
  useEffect(() => {
    return () => {
      const raf = remeasureRef.current.raf;
      if (raf != null) {
        window.cancelAnimationFrame(raf);
        remeasureRef.current.raf = null;
      }
    };
  }, []);

  const flushScrollSave = useCallback((channelId: string) => {
    const pending = pendingScrollSaveRef.current;
    let payload: { offset: number; atBottom: boolean } | null = null;
    if (pending && pending.channelId === channelId) {
      payload = { offset: pending.offset, atBottom: pending.atBottom };
    } else {
      const el = listOuterRef.current;
      const offset = el ? el.scrollTop : 0;
      const atBottom = el ? el.scrollHeight - (el.scrollTop + el.clientHeight) < 8 : true;
      payload = { offset, atBottom };
    }
    scrollMemoryRef.current.set(channelId, payload);
    try {
      sessionStorage.setItem(
        `scroll:${channelId}`,
        JSON.stringify({
          offset: Math.max(0, Math.floor(payload.offset)),
          atBottom: payload.atBottom
        })
      );
    } catch {}
  }, []);

  useEffect(() => {
    activeChannelIdRef.current = channel.id;
    channelIdRef.current = channel.id;
    setInitialScrollOffset(0);
    setIsAtBottom(true);
    atBottomRef.current = true;
    blockLoadOlderRef.current = true;
    autoScrollRef.current = { channelId: channel.id, pending: true };
    lastItemCountRef.current = 0;
    restoreTargetRef.current = { channelId: channel.id, offset: 0, atBottom: true };
    restoredChannelsRef.current.delete(channel.id);
    const timers = autoScrollTimersRef.current;
    if (timers.raf != null) {
      window.cancelAnimationFrame(timers.raf);
      timers.raf = null;
    }
    if (timers.timeout != null) {
      window.clearTimeout(timers.timeout);
      timers.timeout = null;
    }
  }, [channel.id]);

  useEffect(() => {
    if (renderItems.length === 0) return;
    requestRemeasureFrom(Math.max(0, renderItems.length - 10));
  }, [renderItems.length, requestRemeasureFrom]);

  useEffect(() => {
    const el = listOuterRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      requestRemeasureFrom(0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [requestRemeasureFrom]);

  const messageIndexById = useMemo(() => {
    const map = new Map<string, number>();
    renderItems.forEach((item, index) => {
      if (item.kind === 'message') map.set(item.message.id, index);
    });
    return map;
  }, [renderItems]);

  async function ensureReactionUsers(userIds: string[]) {
    const missing = userIds.filter((id) => !authorsRef.current[id] && !reactionUsers[id]);
    if (missing.length === 0) return;
    const fetched: Record<string, User> = {};
    for (const id of missing) {
      const user = await backend.getUserById(id);
      if (user) fetched[id] = user;
    }
    if (Object.keys(fetched).length > 0) {
      setReactionUsers((prev) => ({ ...prev, ...fetched }));
    }
  }

  function getAttachmentAspectRatio(attachment: MessageAttachment, url: string) {
    const cached = imageMetaRef.current.get(url);
    if (typeof cached === 'number' && cached > 0) return cached;
    const anyAttachment = attachment as MessageAttachment & { width?: number; height?: number; aspectRatio?: number };
    if (typeof anyAttachment.aspectRatio === 'number' && anyAttachment.aspectRatio > 0) return anyAttachment.aspectRatio;
    if (typeof anyAttachment.width === 'number' && typeof anyAttachment.height === 'number' && anyAttachment.height > 0) {
      return anyAttachment.width / anyAttachment.height;
    }
    return null;
  }

  function scrollToBottom(reason: string) {
    const items = renderItemsRef.current;
    if (!listRef.current || items.length === 0) return false;
    const lastIndex = items.length - 1;
    blockLoadOlderRef.current = true;
    listRef.current.scrollToItem(lastIndex, 'end');
    atBottomRef.current = true;
    setIsAtBottom(true);
    const timers = autoScrollTimersRef.current;
    if (timers.raf != null) window.cancelAnimationFrame(timers.raf);
    if (timers.timeout != null) window.clearTimeout(timers.timeout);
    timers.raf = window.requestAnimationFrame(() => {
      listRef.current?.scrollToItem(lastIndex, 'end');
    });
    timers.timeout = window.setTimeout(() => {
      listRef.current?.scrollToItem(lastIndex, 'end');
      blockLoadOlderRef.current = false;
    }, 0);
    if (import.meta.env.DEV) {
      console.info('[ChatArea] scrollToBottom', reason);
    }
    return true;
  }

  function requestScrollToBottom(reason: string, options?: { force?: boolean }) {
    const shouldForce = Boolean(options?.force);
    if (!shouldForce && !atBottomRef.current && !autoScrollRef.current.pending) return;
    const timers = autoScrollTimersRef.current;
    if (timers.raf != null) {
      window.cancelAnimationFrame(timers.raf);
      timers.raf = null;
    }
    if (timers.timeout != null) {
      window.clearTimeout(timers.timeout);
      timers.timeout = null;
    }
    autoScrollRef.current = { channelId: channelIdRef.current, pending: true };
    blockLoadOlderRef.current = true;
    if (import.meta.env.DEV) {
      console.info('[ChatArea] requestScrollToBottom start', reason, `items=${renderItemsRef.current.length}`, `hasList=${Boolean(listRef.current)}`);
    }
    const maxTries = 10;
    let tries = 0;
    const attempt = () => {
      tries += 1;
      if (scrollToBottom(reason)) {
        autoScrollRef.current.pending = false;
        if (import.meta.env.DEV) {
          console.info('[ChatArea] requestScrollToBottom done', reason);
        }
        return;
      }
      if (tries >= maxTries) return;
      autoScrollTimersRef.current.timeout = window.setTimeout(attempt, 50);
    };
    timers.timeout = window.setTimeout(attempt, 0);
    timers.raf = window.requestAnimationFrame(attempt);
  }

  const renderMessageItem = useCallback((item: RenderItem, index: number) => {
    const handleMediaResize = () => {
      requestRemeasureFrom(index);
      if ((atBottomRef.current || autoScrollRef.current.pending) && renderItems.length - index <= 30) {
        requestScrollToBottom('media-load-bottom');
      }
    };
    if (item.kind === 'day') {
      return (
        <div className="py-6">
          <div className="flex items-center">
            <div className="flex-1 h-[1px] bg-orbit-700"></div>
            <div className="mx-4 text-[10px] font-black text-gray-500 uppercase tracking-widest bg-orbit-800 px-2 py-1 rounded">{formatFullDate(item.createdAt, lang)}</div>
            <div className="flex-1 h-[1px] bg-orbit-700"></div>
          </div>
        </div>
      );
    }

    const msg = item.message;
    const author = getAuthorInfo(msg.authorId);
    const isSequential = item.isSequential;
    const time = item.time;
    const isMe = item.isMe;
    const isHighlighted = highlightedMessageId === msg.id;
    const isDeleted = Boolean(msg.deletedAt);
    const canModify = isMe || Boolean(currentUser.isDeveloper);

    const authorFrame = author.activeFrameId ? backend.getShopItemById(author.activeFrameId) : null;
    const hasVetBadge = author.badges?.some((b) => b.id === 'lvl50');

    const normalizedAttachments = (msg.attachments || [])
      .map(normalizeAttachment)
      .filter(Boolean) as PendingAttachment[];
    const imageAttachments = normalizedAttachments.filter((att) => att.kind === 'image');
    const fileAttachments = normalizedAttachments.filter((att) => att.kind === 'file');
    const replyParent = msg.replyToId ? messagesById[msg.replyToId] : null;
    const replyRoot = replyParent?.replyToId ? messagesById[replyParent.replyToId] : null;

    return (
      <div data-message-id={msg.id} className={`${isSequential ? 'pt-0.5' : 'pt-4'}`}>
        <div className={`flex group relative hover:bg-white/[0.02] -mx-4 px-4 py-0.5 transition-colors ${isHighlighted ? 'ring-2 ring-orbit-accent' : ''}`}>
          <div className="absolute right-4 -top-4 bg-orbit-800 border border-orbit-700 rounded-lg shadow-xl flex items-center p-1 space-x-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
            <button
              className="p-1.5 hover:bg-orbit-700 rounded text-gray-400 hover:text-white"
              onClick={() => { setReplyingTo(msg); inputRef.current?.focus(); }}
              title={lang === 'ru' ? 'Ответить' : 'Reply'}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7"></polyline><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg>
            </button>
            <button
              className="p-1.5 hover:bg-orbit-700 rounded text-gray-400 hover:text-white"
              onClick={() => setThreadRootId(resolveThreadRootId(msg))}
              title={lang === 'ru' ? 'Открыть тред' : 'Open thread'}
            >
              <Icons.MessageSquare />
            </button>
            <button
              className="p-1.5 hover:bg-orbit-700 rounded text-gray-400 hover:text-white"
              onClick={() => setReactionPickerFor((prev) => (prev === msg.id ? null : msg.id))}
              title={lang === 'ru' ? 'Реакция' : 'Add reaction'}
            >
              <span className="text-xs">+</span>
            </button>
            {canModify && (
              <button
                className="p-1.5 hover:bg-orbit-700 rounded text-gray-400 hover:text-white"
                onClick={() => togglePin(msg)}
                title={msg.pinned ? (lang === 'ru' ? 'Открепить' : 'Unpin') : (lang === 'ru' ? 'Закрепить' : 'Pin')}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5"></path><path d="M8 3h8l-2 7h-4l-2-7z"></path><path d="M6 10h12"></path></svg>
              </button>
            )}
            {canModify && !isDeleted && (
              <>
                <button className="p-1.5 hover:bg-orbit-700 rounded text-gray-400 hover:text-white" onClick={() => { setEditingId(msg.id); setEditValue(msg.content); }}><Icons.Settings /></button>
                {Array.isArray(msg.editHistory) && msg.editHistory.length > 0 && (
                  <button className="p-1.5 hover:bg-orbit-700 rounded text-gray-400 hover:text-white" onClick={() => setHistoryMessage(msg)} title={lang === 'ru' ? 'История' : 'History'}>
                    <span className="text-[10px]">H</span>
                  </button>
                )}
                <button className="p-1.5 hover:bg-orbit-700 rounded text-red-500/70" onClick={() => { if (confirm(t.confirmDelete)) backend.deleteMessage(channel.id, msg.id, currentUser.id); }}><Icons.X /></button>
              </>
            )}
          </div>

          {!isSequential ? (
            <div className="w-10 h-10 rounded-full mr-4 shrink-0 cursor-pointer active:scale-95 transition-all shadow-lg border border-white/5 relative" style={{ boxShadow: authorFrame?.value }} onClick={() => onOpenProfile(author)}>
              <img src={author.avatarUrl} className="w-full h-full object-cover rounded-full" />
            </div>
          ) : <div className="w-10 mr-4 shrink-0 text-[10px] text-gray-500 opacity-0 group-hover:opacity-100 text-right pt-2 select-none">{time}</div>}

          <div className="flex-1 min-w-0 w-full overflow-visible">
            {!isSequential && (
              <div className="flex items-center space-x-2">
                <span className="font-bold text-white hover:underline cursor-pointer flex items-center" style={{ color: author.color || 'var(--orbit-accent)' }} onClick={() => onOpenProfile(author)}>
                  {author.username}
                  {hasVetBadge && <span className="ml-1 text-[10px] bg-yellow-500/10 text-yellow-500 border border-yellow-500/20 px-1 rounded font-black leading-tight">VET</span>}
                  <span className="ml-2 text-[9px] bg-orbit-700 text-gray-400 px-1 rounded-sm border border-white/5">LVL {author.level || 1}</span>
                  {msg.pinned && <span className="ml-2 text-[9px] bg-orbit-700 text-gray-400 px-1 rounded-sm border border-white/5">{lang === 'ru' ? 'PIN' : 'PIN'}</span>}
                </span>
                <span className="text-[10px] text-gray-500 font-medium">{time}</span>
                {msg.editedAt && (
                  <span className="text-[10px] text-gray-500 font-medium">
                    {lang === 'ru' ? '(изменено)' : '(edited)'}
                  </span>
                )}
              </div>
            )}

            {editingId === msg.id && !isDeleted ? (
              <div className="mt-1">
                <input autoFocus className="w-full bg-orbit-800 text-white p-2 rounded border border-orbit-accent outline-none" value={editValue} onChange={(e) => setEditValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleSaveEdit(); if (e.key === 'Escape') setEditingId(null); }} />
              </div>
            ) : (
              <div className="space-y-2 min-w-0 w-full overflow-visible">
                {msg.replyToId && (
                  <button
                    className="w-full text-left flex items-start gap-2 px-2 py-1 rounded-md border border-orbit-700/60 bg-orbit-800/60 hover:bg-orbit-700/60 transition-colors"
                    onClick={() => scrollToMessage(msg.replyToId!)}
                  >
                    <span className="text-gray-400 mt-0.5">
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7"></polyline><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg>
                    </span>
                    <div className="min-w-0">
                      <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">
                        {replyRoot ? (
                          <>
                            {getAuthorInfo(replyRoot.authorId).username} <span className="mx-1">/</span> {getAuthorInfo(replyParent?.authorId || '').username}
                          </>
                        ) : replyParent ? (
                          getAuthorInfo(replyParent.authorId).username
                        ) : (
                          lang === 'ru' ? 'Сообщение' : 'Message'
                        )}
                      </div>
                      <div className="text-xs text-gray-300 truncate">
                        {getReplyPreview(replyParent || null)}
                      </div>
                    </div>
                  </button>
                )}
                {isDeleted ? (
                  <p className="text-gray-500 italic text-sm">
                    {lang === 'ru' ? 'Сообщение удалено' : 'Message deleted'}
                  </p>
                ) : (
                  msg.content && (
                    <div className={`${!isSequential ? 'mt-0.5' : ''} min-w-0 w-full overflow-visible`}>
                      <MessageContent content={msg.content} onOpenImage={(url) => setLightboxUrl(url)} />
                    </div>
                  )
                )}
                
                {!isDeleted && imageAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {imageAttachments.map((att, i) => {
                      const resolved = resolveAttachmentUrl(att.url);
                      const aspectRatio = getAttachmentAspectRatio(att, att.url);
                      const imgClassName = aspectRatio
                        ? 'w-full h-full object-contain rounded-lg border border-white/5 shadow-md hover:brightness-110 transition-all'
                        : 'block max-w-full max-h-[400px] rounded-lg border border-white/5 shadow-md hover:brightness-110 transition-all h-auto';
                      return (
                        <LazyImage
                          key={`${att.url}-${i}`}
                          className="relative group/img cursor-zoom-in w-full max-w-full"
                          style={aspectRatio ? { aspectRatio: String(aspectRatio), maxHeight: 400 } : undefined}
                          imgClassName={imgClassName}
                          src={resolved}
                          alt={att.name || 'attachment'}
                          onClick={() => setLightboxUrl(resolved)}
                          onLoad={(img) => {
                            if (img?.naturalWidth && img?.naturalHeight) {
                              const ratio = img.naturalWidth / img.naturalHeight;
                              const prev = imageMetaRef.current.get(att.url);
                              if (!prev || Math.abs(prev - ratio) > 0.001) {
                                imageMetaRef.current.set(att.url, ratio);
                                setImageMetaTick((tick) => tick + 1);
                              }
                            }
                            handleMediaResize();
                          }}
                          onError={handleMediaResize}
                        />
                      );
                    })}
                  </div>
                )}

                {!isDeleted && fileAttachments.length > 0 && (
                  <div className="flex flex-col gap-2 mt-2">
                    {fileAttachments.map((att, i) => {
                      const resolved = resolveAttachmentUrl(att.url);
                      return (
                        <a
                          key={`${att.url}-${i}`}
                          href={resolved}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-3 rounded-lg border border-orbit-700/60 bg-orbit-800/60 px-3 py-2 text-sm text-gray-300 hover:bg-orbit-700/60 transition-colors"
                        >
                          <span className="text-gray-400">
                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
                          </span>
                          <div className="min-w-0">
                            <div className="break-words text-white">{att.name || 'File'}</div>
                            <div className="text-[10px] text-gray-500">{formatFileSize(att.size)}</div>
                          </div>
                          <span className="ml-auto text-xs text-orbit-accent">Open</span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {reactionPickerFor === msg.id && (
              <div className="flex flex-wrap gap-1 mt-2">
                {['??', '??', '??', '??', '??', '??'].map((emoji) => (
                  <button
                    key={emoji}
                    className="px-2 py-1 text-sm rounded-md bg-orbit-900 border border-orbit-700 hover:bg-orbit-700"
                    onClick={() => {
                      toggleReaction(msg.id, emoji);
                      setReactionPickerFor(null);
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {Object.keys(getReactionMap(msg.reactions)).length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {Object.entries(getReactionMap(msg.reactions)).map(([emoji, userIds]) => (
                  <div key={`${msg.id}-${emoji}`} className="relative">
                    <button
                      onClick={() => {
                        setOpenReaction((prev) => (prev?.messageId === msg.id && prev.emoji === emoji ? null : { messageId: msg.id, emoji }));
                        ensureReactionUsers(userIds);
                      }}
                      className={`flex items-center space-x-1.5 px-1.5 py-0.5 rounded-lg border text-xs transition-all ${userIds.includes(currentUser.id) ? 'bg-orbit-accent/20 border-orbit-accent text-orbit-accent' : 'bg-orbit-900 border-orbit-700 text-gray-400'}`}
                    >
                      <span>{emoji}</span>
                      <span className="font-bold">{userIds.length}</span>
                    </button>
                    {openReaction?.messageId === msg.id && openReaction.emoji === emoji && (
                      <div className="absolute z-20 mt-1 w-48 rounded-lg bg-orbit-900 border border-orbit-700 p-2 text-xs text-gray-300 shadow-lg">
                        <div className="font-bold text-gray-400 mb-1">{emoji}</div>
                        <div className="space-y-1 max-h-40 overflow-y-auto">
                          {userIds.map((uid) => {
                            const user = authors[uid] || reactionUsers[uid];
                            return (
                              <div key={uid} className="truncate">{user?.username || uid}</div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }, [
    currentUser,
    ensureReactionUsers,
    getAuthorInfo,
    getReplyPreview,
    handleSaveEdit,
    highlightedMessageId,
    imageMetaTick,
    lang,
    messagesById,
    onOpenProfile,
    openReaction,
    reactionPickerFor,
    requestRemeasureFrom,
    requestScrollToBottom,
    renderItems.length,
    resolveAttachmentUrl,
    setEditValue,
    setEditingId,
    setHistoryMessage,
    setLightboxUrl,
    setOpenReaction,
    setReactionPickerFor,
    setReplyingTo,
    setThreadRootId,
    togglePin,
    toggleReaction
  ]);

  const threadRoot = threadRootId ? messagesById[threadRootId] : null;

  function resolveThreadRootId(msg: Message) {
    let current: Message | undefined = msg;
    let depth = 0;
    while (current?.replyToId && messagesById[current.replyToId] && depth < 10) {
      current = messagesById[current.replyToId];
      depth += 1;
    }
    return current?.id || msg.id;
  }

  const threadMessages = useMemo(() => {
    if (!threadRootId) return [];
    const byId: Record<string, Message> = {};
    messages.forEach((m) => { byId[m.id] = m; });
    const result: Message[] = [];
    const isDescendant = (msg: Message) => {
      let current = msg;
      let depth = 0;
      while (current.replyToId && depth < 10) {
        if (current.replyToId === threadRootId) return true;
        current = byId[current.replyToId];
        if (!current) break;
        depth += 1;
      }
      return false;
    };
    messages.forEach((m) => {
      if (m.id === threadRootId) return;
      if (isDescendant(m)) result.push(m);
    });
    result.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return result;
  }, [messages, threadRootId]);

  function mergeMessages(prev: Message[], incoming: Message[]) {
    const map = new Map<string, Message>();
    prev.forEach((m) => {
      if (!m?.id) return;
      map.set(m.id, m);
    });
    incoming.forEach((m) => {
      if (!m?.id) return;
      map.set(m.id, m);
    });
    const merged = Array.from(map.values());
    merged.sort((a, b) => {
      const ta = Date.parse(a.createdAt || '') || 0;
      const tb = Date.parse(b.createdAt || '') || 0;
      if (ta !== tb) return ta - tb;
      return a.id.localeCompare(b.id);
    });
    return merged;
  }

  const loadOlderMessages = useCallback(async () => {
    if (isFetchingOlder) return;
    const cursor = messagesData?.nextCursor;
    if (!cursor) return;
    setIsFetchingOlder(true);
    const el = listOuterRef.current;
    const prevHeight = el?.scrollHeight || 0;
    const prevTop = el?.scrollTop || 0;
    try {
      const result = await backend.getMessages(channel.id, { limit: 50, before: cursor });
      const incoming = Array.isArray(result?.messages) ? result.messages : [];
      queryClient.setQueryData(['messages', channel.id], (prev: any) => {
        const list = Array.isArray(prev?.messages) ? prev.messages : Array.isArray(prev) ? prev : [];
        const merged = mergeMessages(incoming, list);
        return {
          messages: merged,
          nextCursor: result?.nextCursor ?? null
        };
      });
      requestAnimationFrame(() => {
        if (!el) return;
        const nextHeight = el.scrollHeight;
        el.scrollTop = prevTop + (nextHeight - prevHeight);
      });
    } catch (err) {
      console.warn('[ChatArea] load older messages failed:', err);
    } finally {
      setIsFetchingOlder(false);
    }
  }, [isFetchingOlder, messagesData?.nextCursor, channel.id, queryClient, mergeMessages]);

  function highlightMessage(id: string) {
    setHighlightedMessageId(id);
    window.setTimeout(() => {
      setHighlightedMessageId((prev) => (prev === id ? null : prev));
    }, 1500);
  }

  async function scrollToMessage(id: string) {
    const index = messageIndexById.get(id);
    if (index !== undefined) {
      listRef.current?.scrollToItem(index, 'center');
      highlightMessage(id);
      return;
    }
    try {
      const around = await backend.getMessagesAround(channel.id, id, 30);
      queryClient.setQueryData(['messages', channel.id], (prev: any) => {
        const list = Array.isArray(prev?.messages) ? prev.messages : Array.isArray(prev) ? prev : [];
        const merged = mergeMessages(list, [...around.before, around.target, ...around.after]);
        return { messages: merged, nextCursor: prev?.nextCursor ?? null };
      });
      setTimeout(() => {
        const latest = queryClient.getQueryData<any>(['messages', channel.id]);
        const latestMessages = Array.isArray(latest?.messages) ? latest.messages : [];
        const items = buildRenderItems(latestMessages);
        const targetIndex = items.findIndex((item) => item.kind === 'message' && item.message.id === id);
        if (targetIndex >= 0) listRef.current?.scrollToItem(targetIndex, 'center');
        highlightMessage(id);
      }, 50);
    } catch (err) {
      console.warn('[ChatArea] jump failed:', err);
    }
  }

  const scheduleScrollSave = useCallback((channelId: string, offset: number, atBottom: boolean) => {
    scrollMemoryRef.current.set(channelId, { offset, atBottom });
    pendingScrollSaveRef.current = { channelId, offset, atBottom };
    if (scrollSaveTimerRef.current) return;
    scrollSaveTimerRef.current = window.setTimeout(() => {
      const pending = pendingScrollSaveRef.current;
      if (pending) {
        try {
          sessionStorage.setItem(
            `scroll:${pending.channelId}`,
            JSON.stringify({
              offset: Math.max(0, Math.floor(pending.offset)),
              atBottom: pending.atBottom
            })
          );
        } catch {}
      }
      pendingScrollSaveRef.current = null;
      scrollSaveTimerRef.current = null;
    }, 200);
  }, []);

  const fetchAuthors = useCallback(async (msgs: Message[]) => {
    const authorIds = [...new Set(msgs.map((m) => m.authorId))];
    const missing = authorIds.filter((id) => !authorsRef.current[id]);
    if (missing.length === 0) return;
    const fetched: Record<string, User> = {};
    for (const id of missing) {
      const user = await backend.getUserById(id);
      if (user) fetched[id] = user;
    }
    if (Object.keys(fetched).length > 0) {
      setAuthors((prev) => ({ ...prev, ...fetched }));
    }
  }, []);

  useEffect(() => {
    fetchAuthors(normalizedMessages);
  }, [normalizedMessages, fetchAuthors]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const missingIds = normalizedMessages.filter((m) => !m?.id);
    if (missingIds.length > 0) {
      console.warn('[ChatArea] messages missing id', missingIds.length);
    }
    const seen = new Set<string>();
    const dupes: string[] = [];
    normalizedMessages.forEach((m) => {
      if (!m?.id) return;
      if (seen.has(m.id)) dupes.push(m.id);
      else seen.add(m.id);
    });
    if (dupes.length > 0) {
      console.warn('[ChatArea] duplicate message ids', dupes);
    }
  }, [normalizedMessages]);

  useEffect(() => {
    const refreshParticipant = async () => {
      if (channel.serverId === 'dm') {
        const otherId = channel.participants?.find((p) => p.id !== currentUser.id)?.id;
        if (otherId) {
          const u = await backend.getUserById(otherId);
          if (u) setLiveParticipant(u);
        }
      } else {
        setLiveParticipant(null);
      }
    };
    refreshParticipant();
    const unsubServer = backend.subscribe('serversUpdated', refreshParticipant);
    const unsubNewMsg = backend.subscribe(`message:${channel.id}`, (msg: Message) => {
      if (msg.authorId !== currentUser.id) sounds.playMessageReceived();
    });
    return () => {
      unsubServer();
      unsubNewMsg();
    };
  }, [channel.id, channel.serverId, currentUser.id]);

  useEffect(() => {
    sizeMapRef.current.clear();
    listRef.current?.resetAfterIndex(0, true);
    requestScrollToBottom('channel-enter', { force: true });
  }, [channel.id]);

  useEffect(() => {
    if (renderItems.length === 0) {
      lastItemCountRef.current = 0;
      return;
    }
    const wasCount = lastItemCountRef.current;
    lastItemCountRef.current = renderItems.length;
    const active = isActive ?? true;
    const pending = autoScrollRef.current.channelId === channel.id && autoScrollRef.current.pending;
    if (pending && active) {
      requestScrollToBottom('pending-ready');
      return;
    }
    if (renderItems.length > wasCount && atBottomRef.current) {
      requestScrollToBottom('new-message');
    }
  }, [renderItems.length, channel.id, isActive]);

  useEffect(() => {
    const active = isActive ?? true;
    const prev = prevIsActiveRef.current;
    prevIsActiveRef.current = active;
    if (!prev && active) {
      requestScrollToBottom('view-enter', { force: true });
    }
  }, [isActive, channel.id]);

  useEffect(() => {
    return () => {
      const timers = autoScrollTimersRef.current;
      if (timers.raf != null) {
        window.cancelAnimationFrame(timers.raf);
        timers.raf = null;
      }
      if (timers.timeout != null) {
        window.clearTimeout(timers.timeout);
        timers.timeout = null;
      }
    };
  }, []);

  useEffect(() => {
    if (renderItems.length === 0) return;
    if (restoredChannelsRef.current.has(channel.id)) return;
    const target = restoreTargetRef.current;
    if (!target || target.channelId !== channel.id) return;
    let attempts = 0;
    const tryRestore = () => {
      const outerEl = listOuterRef.current;
      if (!outerEl || outerEl.clientHeight === 0) {
        if (attempts++ < 10) requestAnimationFrame(tryRestore);
        return;
      }
      if (target.atBottom) {
        listRef.current?.scrollToItem(renderItems.length - 1, 'end');
        requestAnimationFrame(() => {
          const el = listOuterRef.current;
          const atBottom = el ? el.scrollHeight - (el.scrollTop + el.clientHeight) < 8 : true;
          if (!atBottom && attempts++ < 10) {
            requestAnimationFrame(tryRestore);
            return;
          }
          restoredChannelsRef.current.add(channel.id);
          restoreTargetRef.current = null;
        });
        return;
      }
      listRef.current?.scrollTo(target.offset);
      restoredChannelsRef.current.add(channel.id);
      restoreTargetRef.current = null;
    };
    requestAnimationFrame(tryRestore);
  }, [renderItems.length, channel.id]);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current) {
        clearTimeout(scrollSaveTimerRef.current);
        scrollSaveTimerRef.current = null;
      }
      flushScrollSave(channel.id);
    };
  }, [channel.id, flushScrollSave]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'hidden') return;
      flushScrollSave(activeChannelIdRef.current);
    };
    const handlePageHide = () => {
      flushScrollSave(activeChannelIdRef.current);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [flushScrollSave]);

  const handleScrollOffsetChange = useCallback(
    (offset: number, _atBottom?: boolean) => {
      const el = listOuterRef.current;
      const distance = el ? el.scrollHeight - (el.scrollTop + el.clientHeight) : 0;
      const atBottom = distance < 24;
      setIsAtBottom(atBottom);
      atBottomRef.current = atBottom;
      scheduleScrollSave(channel.id, offset, atBottom);
      if (!blockLoadOlderRef.current && offset < 16) {
        loadOlderMessages();
      }
    },
    [channel.id, scheduleScrollSave, loadOlderMessages]
  );

  useEffect(() => {
    if (!pendingJumpMessageId) return;
    scrollToMessage(pendingJumpMessageId).finally(() => {
      onClearPendingJump?.();
    });
  }, [pendingJumpMessageId]);

  const uploadFiles = useCallback(async (files: File[]) => {
    const list = files.filter(Boolean);
    if (list.length === 0) return;
    setUploadingCount((prev) => prev + list.length);
    for (const file of list) {
      if (file.size > 10 * 1024 * 1024) {
        alert(lang === 'ru' ? 'Файл слишком большой (макс 10MB).' : 'File is too large (max 10MB).');
        setUploadingCount((prev) => Math.max(0, prev - 1));
        continue;
      }
      try {
        const uploaded = await backend.uploadFile(file);
        const normalized = normalizeAttachment({
          url: uploaded.url || '',
          name: uploaded.name || file.name,
          mime: uploaded.mime || file.type,
          size: uploaded.size || file.size
        });
        if (normalized) {
          setPendingAttachments((prev) => [...prev, normalized]);
        }
      } catch (err) {
        console.error('[ChatArea] upload failed:', err);
        alert(lang === 'ru' ? 'Не удалось загрузить файл.' : 'Failed to upload file.');
      } finally {
        setUploadingCount((prev) => Math.max(0, prev - 1));
      }
    }
  }, [lang]);

  function extractFilesFromItems(items: DataTransferItemList | null | undefined) {
    if (!items) return [];
    const files: File[] = [];
    Array.from(items).forEach((item) => {
      if (item.kind !== 'file') return;
      const file = item.getAsFile();
      if (file) files.push(file);
    });
    return files;
  }

  const handlePasteItems = useCallback(async (
    items: DataTransferItemList | null | undefined,
    event?: { preventDefault?: () => void; stopPropagation?: () => void }
  ) => {
    const files = extractFilesFromItems(items);
    if (files.length === 0) return;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const sig = files.map((file) => `${file.name}:${file.size}:${file.type}`).join('|');
    const now = Date.now();
    const prev = lastPasteRef.current;
    const isDup = Boolean(prev && prev.sig === sig && now - prev.ts < 800);
    if (import.meta.env.DEV) {
      console.info('[paste]', `files=${files.length}`, `dedup=${isDup}`);
    }
    if (isDup) return;
    lastPasteRef.current = { sig, ts: now };
    await uploadFiles(files);
  }, [uploadFiles]);

  useEffect(() => {
    const handler = (event: ClipboardEvent) => {
      if (!containerRef.current) return;
      const target = event.target as HTMLElement | null;
      const isEditableTarget =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditableTarget) return;
      const active = document.activeElement as HTMLElement | null;
      const isEditable =
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable);
      if (isEditable && !containerRef.current.contains(active)) return;
      if (active && containerRef.current.contains(active) || active === document.body) {
        handlePasteItems(event.clipboardData?.items, event);
      }
    };
    window.addEventListener('paste', handler);
    return () => window.removeEventListener('paste', handler);
  }, [handlePasteItems]);

  async function handleSend(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!currentUser) return;
    if (isSendBlocked) return;
    if (!inputValue.trim() && pendingAttachments.length === 0) return;
    const content = inputValue;
    const pendingSnapshot = pendingAttachments;
    const attachments = pendingSnapshot.map((att) => ({
      url: att.url,
      name: att.name,
      mime: att.mime,
      size: att.size,
      kind: att.kind
    }));
    const replyMessage = replyingTo;
    const replyId = replyMessage?.id;

    setInputValue('');
    setPendingAttachments([]);
    setReplyingTo(null);

    sounds.playMessageSent();
    try {
      await backend.sendMessage(channel.id, currentUser.id, content, attachments, replyId);
      requestScrollToBottom('self-send', { force: true });
      setSendBlockMessage(null);
    } catch (err) {
      if (!handleSendError(err)) {
        console.error('[ChatArea] send failed:', err);
        setSendBlockMessage(t.spamUnknown);
      }
      setInputValue(content);
      setPendingAttachments(pendingSnapshot);
      setReplyingTo(replyMessage || null);
    }
  }

  function handleRemovePending(index: number) {
    setPendingAttachments((prev) => prev.filter((_, i) => i !== index));
    sounds.playClick();
  }

  async function handleSaveEdit() {
    if (!editingId) return;
    await backend.updateMessage(channel.id, editingId, editValue, currentUser.id);
    setEditingId(null);
    setEditValue('');
    sounds.playClick();
  }

  function toggleReaction(msgId: string, emoji: string) {
    backend.toggleReaction(channel.id, msgId, currentUser.id, emoji);
    sounds.playClick();
  }

  async function togglePin(msg: Message) {
    try {
      await backend.setChannelPin(channel.id, msg.id, !msg.pinned, currentUser.id);
      sounds.playClick();
    } catch (err) {
      console.error('[ChatArea] pin failed:', err);
      alert(lang === 'ru' ? 'Не удалось закрепить сообщение.' : 'Failed to pin message.');
    }
  }

  async function handleThreadSend() {
    if (!currentUser) return;
    if (isSendBlocked) return;
    if (!threadRootId || !threadInput.trim()) return;
    const replyId = threadReplyTo?.id || threadRootId;
    setIsThreadSending(true);
    try {
      await backend.sendMessage(channel.id, currentUser.id, threadInput.trim(), [], replyId);
      setThreadInput('');
      setThreadReplyTo(null);
      sounds.playMessageSent();
      setSendBlockMessage(null);
    } catch (err) {
      if (!handleSendError(err)) {
        console.error('[ChatArea] thread send failed:', err);
        alert(lang === 'ru' ? 'Не удалось отправить сообщение.' : 'Failed to send message.');
      }
    } finally {
      setIsThreadSending(false);
    }
  }

  function getAuthorInfo(id: string): User {
    return (
      authors[id] || {
        username: 'Unknown',
        avatarUrl: '',
        discriminator: '0000',
        status: UserStatus.OFFLINE,
        coins: 0,
        inventory: [],
        level: 1,
        xp: 0,
        badges: [],
      }
    ) as User;
  }

  return (
    <div
      ref={containerRef}
      className="relative flex-1 flex flex-col min-w-0 w-full bg-orbit-700/30 overflow-hidden overflow-x-hidden h-[100dvh] md:h-full"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length === 0) return;
        e.preventDefault();
        uploadFiles(files);
      }}
    >
      {lightboxUrl && <ImageLightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />}

      {showGlobalSearch && (
        <div className="absolute inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-2xl p-4 shadow-2xl border bg-white text-slate-900 border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm font-bold">{lang === 'ru' ? 'Глобальный поиск' : 'Global search'}</div>
              <button className="text-slate-500 hover:text-slate-900" onClick={() => setShowGlobalSearch(false)}><Icons.X /></button>
            </div>
            <input
              value={globalSearchQuery}
              onChange={(e) => setGlobalSearchQuery(e.target.value)}
              placeholder={lang === 'ru' ? 'Поиск по всем каналам' : 'Search all channels'}
              className="w-full rounded-lg px-3 py-2 text-sm border outline-none focus:ring-2 bg-white text-slate-900 placeholder-slate-500 border-slate-200 focus:ring-orbit-accent/40"
            />
            <div className="mt-3 max-h-[50vh] overflow-y-auto overflow-x-hidden space-y-2">
              {(globalSearch.data || []).length === 0 ? (
                <div className="text-xs text-slate-500">{lang === 'ru' ? 'Нет результатов' : 'No results'}</div>
              ) : (
                (globalSearch.data || []).map((entry: any) => (
                  <button
                    key={`${entry.channelId}-${entry.message?.id}`}
                    className="w-full text-left px-3 py-2 rounded-lg border bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800"
                    onClick={() => {
                      setShowGlobalSearch(false);
                      if (onRequestJump) {
                        onRequestJump(entry.channelId, entry.message.id);
                      } else {
                        onNavigateToChannel?.(entry.channelId);
                      }
                    }}
                  >
                    <div className="text-[10px] text-slate-500">{entry.serverName || ''} / {entry.channelName || entry.channelId}</div>
                    <div className="truncate text-sm text-slate-800">{entry.message?.content || (lang === 'ru' ? 'Вложение' : 'Attachment')}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {showPins && (
        <div className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl p-4 shadow-2xl border bg-white text-slate-900 border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm font-bold">{lang === 'ru' ? 'Закрепленные сообщения' : 'Pinned messages'}</div>
              <button className="text-slate-500 hover:text-slate-900" onClick={() => setShowPins(false)}><Icons.X /></button>
            </div>
            <div className="max-h-[50vh] overflow-y-auto overflow-x-hidden space-y-2">
              {pins.length === 0 ? (
                <div className="text-xs text-slate-500">{lang === 'ru' ? 'Закрепов нет' : 'No pins yet'}</div>
              ) : (
                pins.map((msg: Message) => (
                  <button
                    key={msg.id}
                    className="w-full text-left px-3 py-2 rounded-lg border bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800"
                    onClick={() => {
                      setShowPins(false);
                      scrollToMessage(msg.id);
                    }}
                  >
                    <div className="text-[10px] text-slate-500">{getAuthorInfo(msg.authorId).username}</div>
                    <div className="truncate text-sm text-slate-800">{msg.content || (lang === 'ru' ? 'Вложение' : 'Attachment')}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {historyMessage && (
        <div className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl p-4 shadow-2xl border bg-white text-slate-900 border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm font-bold">{lang === 'ru' ? 'История изменений' : 'Edit history'}</div>
              <button className="text-slate-500 hover:text-slate-900" onClick={() => setHistoryMessage(null)}><Icons.X /></button>
            </div>
            <div className="space-y-2 max-h-[50vh] overflow-y-auto overflow-x-hidden">
              {(historyMessage.editHistory || []).length === 0 ? (
                <div className="text-xs text-gray-500">{lang === 'ru' ? 'Нет истории' : 'No history'}</div>
              ) : (
                historyMessage.editHistory?.map((entry, idx) => (
                  <div key={`${historyMessage.id}-${idx}`} className="rounded-lg border border-orbit-700/60 bg-orbit-900/60 p-3 text-xs text-gray-300">
                    <div className="text-[10px] text-gray-500 mb-1">
                      {new Date(entry.editedAt).toLocaleString()}
                    </div>
                    <div className="whitespace-pre-wrap">{entry.content}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {threadRootId && (
        <div className="absolute right-0 top-0 h-full w-[360px] border-l border-orbit-700 bg-orbit-900/90 z-30 flex flex-col">
          <div className="h-12 flex items-center justify-between px-3 border-b border-orbit-700">
            <div className="text-sm font-bold">{lang === 'ru' ? 'Тред' : 'Thread'}</div>
            <button className="text-gray-400 hover:text-white" onClick={() => setThreadRootId(null)}><Icons.X /></button>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-3">
            {threadRoot ? (
              <div className="rounded-lg border border-orbit-700/60 bg-orbit-800/60 p-3">
                <div className="text-[10px] text-gray-500 mb-1">{getAuthorInfo(threadRoot.authorId).username}</div>
                {threadRoot.content ? (
                  <MessageContent content={threadRoot.content} />
                ) : (
                  <div className="text-xs text-gray-500">{lang === 'ru' ? 'Вложение' : 'Attachment'}</div>
                )}
              </div>
            ) : (
              <div className="text-xs text-gray-500">{lang === 'ru' ? 'Сообщение не найдено' : 'Message not found'}</div>
            )}
            {threadMessages.map((msg) => (
              <div key={msg.id} className="rounded-lg border border-orbit-700/60 bg-orbit-800/60 p-3">
                <div className="text-[10px] text-gray-500 flex items-center justify-between">
                  <span>{getAuthorInfo(msg.authorId).username}</span>
                  <button className="text-gray-400 hover:text-white" onClick={() => scrollToMessage(msg.id)}>{lang === 'ru' ? 'Перейти' : 'Jump'}</button>
                </div>
                {msg.content ? (
                  <MessageContent content={msg.content} />
                ) : (
                  <div className="text-xs text-gray-500">{lang === 'ru' ? 'Вложение' : 'Attachment'}</div>
                )}
                <div className="mt-2 flex items-center gap-2 text-xs text-gray-400">
                  <button onClick={() => setThreadReplyTo(msg)} className="hover:text-white">{lang === 'ru' ? 'Ответить' : 'Reply'}</button>
                  <button onClick={() => toggleReaction(msg.id, '👍')} className="hover:text-white">👍</button>
                  {msg.authorId === currentUser.id && (
                    <button onClick={() => { setEditingId(msg.id); setEditValue(msg.content || ''); }} className="hover:text-white">{lang === 'ru' ? 'Ред.' : 'Edit'}</button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-orbit-700 p-3">
            {threadReplyTo && (
              <div className="text-[10px] text-gray-500 mb-1">
                {lang === 'ru' ? 'Ответ' : 'Reply'}: {getAuthorInfo(threadReplyTo.authorId).username}
                <button className="ml-2 text-gray-400 hover:text-white" onClick={() => setThreadReplyTo(null)}>x</button>
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={threadInput}
                onChange={(e) => setThreadInput(e.target.value)}
                placeholder={lang === 'ru' ? 'Ответ в треде' : 'Reply in thread'}
                className="flex-1 bg-orbit-800 border border-orbit-700 rounded-lg px-2 py-1 text-sm text-white outline-none"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleThreadSend();
                }}
              />
              <button
                onClick={handleThreadSend}
                className="px-2 py-1 rounded-lg bg-orbit-accent text-white text-xs disabled:opacity-40"
                disabled={isThreadSending || !threadInput.trim() || isSendBlocked}
              >
                {lang === 'ru' ? 'Отпр.' : 'Send'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="h-12 border-b border-orbit-700 flex items-center px-4 shadow-sm bg-orbit-800 shrink-0 justify-between">
        <div className="flex items-center">
          <span className="text-gray-400 mr-2">{channel.serverId === 'dm' ? <Icons.Users /> : <Icons.Hash />}</span>
          <div className="flex flex-col">
            <span className="font-bold text-white text-sm">{channel.serverId === 'dm' ? liveParticipant?.username : channel.name}</span>
            {channel.serverId === 'dm' && liveParticipant && (
              <span className="text-[10px] text-gray-500 font-medium">{liveParticipant.status === UserStatus.ONLINE ? t.online : `${t.lastSeen} ${formatLastSeen(liveParticipant.lastActiveAt, lang)}`}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="text-xs px-2 py-1 rounded border text-slate-600 hover:text-slate-900 border-slate-200"
            onClick={() => setShowPins(true)}
          >
            {lang === 'ru' ? 'Закрепы' : 'Pins'}: {pins.length}
          </button>
          <div className="relative">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'ru' ? 'Поиск' : 'Search'}
              className="rounded-lg px-2 py-1 text-xs border outline-none focus:ring-2 bg-white text-slate-900 placeholder-slate-500 border-slate-200 focus:ring-orbit-accent/40"
            />
          </div>
          <button
            className="text-xs px-2 py-1 rounded border text-slate-600 hover:text-slate-900 border-slate-200"
            onClick={() => setShowGlobalSearch(true)}
          >
            {lang === 'ru' ? 'Глобальный поиск' : 'Global search'}
          </button>
        </div>
      </div>

      {searchQuery.trim() && (
        <div className="border-b px-4 py-2 text-xs bg-white text-slate-700 border-slate-200">
          <div className="font-bold mb-2 text-slate-500">{lang === 'ru' ? 'Результаты поиска' : 'Search results'}</div>
          <div className="max-h-40 overflow-y-auto overflow-x-hidden space-y-2">
            {(channelSearch.data || []).length === 0 ? (
              <div className="text-slate-500">{lang === 'ru' ? 'Ничего не найдено' : 'No results'}</div>
            ) : (
              (channelSearch.data || []).map((msg: Message) => (
                <button
                  key={msg.id}
                  className="w-full text-left px-2 py-1 rounded-md hover:bg-slate-100"
                  onClick={() => scrollToMessage(msg.id)}
                >
                  <div className="text-[10px] text-slate-500">{getAuthorInfo(msg.authorId).username}</div>
                  <div className="truncate text-slate-800">{msg.content || (lang === 'ru' ? 'Вложение' : 'Attachment')}</div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      <MessageList
        channelId={channel.id}
        items={renderItems}
        itemKey={itemKey}
        listRef={listRef}
        outerRef={listOuterRef}
        sizeMapRef={sizeMapRef}
        initialScrollOffset={initialScrollOffset}
        onScrollOffsetChange={handleScrollOffsetChange}
        renderItem={renderMessageItem}
      />

      <div className="p-4 px-6 shrink-0 bg-gradient-to-t from-orbit-900/50 to-transparent min-w-0 w-full overflow-x-hidden sticky bottom-0 md:static pb-[env(safe-area-inset-bottom)]">
        {replyingTo && (
          <div className="mb-2 p-3 bg-orbit-800/80 border border-orbit-700 rounded-xl flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">
                {lang === 'ru' ? 'Ответ пользователю' : 'Replying to'}{' '}
                <span className="text-white">{getAuthorInfo(replyingTo.authorId).username}</span>
              </div>
              <div className="text-xs text-gray-300 truncate">
                {getReplyPreview(replyingTo)}
              </div>
            </div>
            <button
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-orbit-700/60"
              onClick={() => setReplyingTo(null)}
              title={lang === 'ru' ? 'Отменить' : 'Cancel'}
            >
              <Icons.X />
            </button>
          </div>
        )}
        {(pendingAttachments.length > 0 || isUploading) && (
          <div className="flex flex-wrap gap-3 mb-3 p-3 bg-orbit-800/80 rounded-t-xl border-t border-x border-orbit-600 animate-in slide-in-from-bottom-2">
            {pendingAttachments.map((att, i) => (
              <div key={`${att.url}-${i}`} className="relative group">
                {att.kind === 'image' ? (
                  <img src={resolveAttachmentUrl(att.url)} className="w-20 h-20 object-cover rounded-lg border border-white/10 shadow-lg block" alt="preview" />
                ) : (
                  <div className="w-40 h-20 rounded-lg border border-white/10 bg-orbit-900/70 px-3 py-2 text-xs text-gray-300 flex flex-col justify-between">
                    <span className="break-words text-white">{att.name || 'File'}</span>
                    <span className="text-[10px] text-gray-500">{formatFileSize(att.size)}</span>
                  </div>
                )}
                <button
                  onClick={() => handleRemovePending(i)}
                  className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                >
                  <Icons.X />
                </button>
              </div>
            ))}
            {isUploading && (
              <div className="flex items-center text-xs font-bold text-gray-400 animate-pulse">
                {lang === 'ru' ? 'Загрузка...' : 'Uploading...'} {uploadingCount > 0 ? `(${uploadingCount})` : ''}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSend} className={`${pendingAttachments.length > 0 ? 'rounded-b-xl' : 'rounded-xl'} bg-orbit-600/50 flex items-center p-3 border border-orbit-600 focus-within:border-orbit-accent transition-all shadow-xl backdrop-blur-md min-w-0 w-full overflow-x-hidden`}>
          <input
            type="file"
            multiple
            ref={fileInputRef}
            onChange={async (e) => {
              const files = e.target.files;
              if (!files) return;
              await uploadFiles(Array.from(files));
              e.target.value = '';
            }}
            className="hidden"
            accept="image/*,application/pdf,text/plain"
          />
          <button
            type="button"
            className={`text-gray-400 hover:text-white p-1.5 mr-2 bg-orbit-700/50 rounded-lg transition-colors min-w-[44px] min-h-[44px] ${isUploading ? 'animate-pulse' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
          >
            <Icons.Plus />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            className="flex-1 bg-transparent border-none outline-none text-white placeholder-gray-500 text-sm min-w-0 whitespace-pre-wrap break-words overflow-x-hidden resize-none"
            placeholder={t.messagePlaceholder + (channel.serverId === 'dm' ? liveParticipant?.username : channel.name)}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && replyingTo) {
                setReplyingTo(null);
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            onPaste={(e) => handlePasteItems(e.clipboardData?.items, e)}
          />
          <button
            type="submit"
            className="text-orbit-accent hover:text-white p-1.5 ml-2 disabled:opacity-30 transition-colors min-w-[44px] min-h-[44px]"
            disabled={(!inputValue.trim() && pendingAttachments.length === 0) || isUploading || isSendBlocked}
          >
            <Icons.Send />
          </button>
        </form>
        {sendBlockMessage && (
          <div className="mt-2 text-xs text-red-300">
            {sendBlockMessage}
            {isSendBlocked && remainingBlockMs > 0 ? ` (${formatRetry(remainingBlockMs)})` : ''}
          </div>
        )}
      </div>
    </div>
  );
};

