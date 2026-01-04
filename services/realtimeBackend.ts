import { io, Socket } from 'socket.io-client';
import type { MessageAttachment, MusicState, NewsPost, Server, ShopCategory, ShopCollection, ShopItem, ShopState, ShopStateItem, User } from '../types';
import { ChannelType } from '../types';
import { backend as mockBackend } from './mockBackend';

type VoicePeerState = {
  muted: boolean;
  videoOn: boolean;
  screenSharing: boolean;
};

type CachedParticipant = {
  user: User;
  state: VoicePeerState;
};

type Listener = (data: any) => void;

class LocalEmitter {
  private listeners: Record<string, Set<Listener>> = {};

  on(event: string, cb: Listener) {
    if (!this.listeners[event]) this.listeners[event] = new Set();
    this.listeners[event].add(cb);
    return () => this.off(event, cb);
  }

  off(event: string, cb: Listener) {
    this.listeners[event]?.delete(cb);
  }

  emit(event: string, data: any) {
    const set = this.listeners[event];
    if (!set) return;
    for (const cb of set) cb(data);
  }
}

const emitter = new LocalEmitter();
const channelSubscriptions = new Map<string, number>();

// voice caches
const voiceParticipants = new Map<string, Map<string, CachedParticipant>>();
const voiceSessionStarts = new Map<string, number>();
const voiceMusicStates = new Map<string, MusicState>();
const cachedServersByUserId = new Map<string, Server[]>();
const userCache = new Map<string, User>();
const pendingUserFetches = new Map<string, Promise<User | null>>();
const shopItemsById = new Map<string, ShopItem>();
let cachedShopItems: ShopItem[] = [];
let cachedShopCategories: ShopCategory[] = [];
let cachedShopState: ShopState | null = null;
let pendingShopStateFetch: Promise<ShopState> | null = null;

let socket: Socket | null = null;
let currentUser: User | null = null;
let currentVoiceChannelId: string | null = null;
let loggedApiBase: string | null = null;
let unloadHandlersAttached = false;

const defaultPeerState = (): VoicePeerState => ({
  muted: false,
  videoOn: false,
  screenSharing: false
});

const getOrCreateChannelMap = (channelId: string) => {
  if (!voiceParticipants.has(channelId)) voiceParticipants.set(channelId, new Map());
  return voiceParticipants.get(channelId)!;
};

const updateParticipant = (channelId: string, user: User, state?: Partial<VoicePeerState>) => {
  const normalized = normalizeUserSync(user);
  const channelMap = getOrCreateChannelMap(channelId);
  const existing = channelMap.get(normalized.id);
  const mergedState: VoicePeerState = {
    ...defaultPeerState(),
    ...(existing?.state || {}),
    ...(state || {})
  };
  channelMap.set(normalized.id, { user: normalized, state: mergedState });
  ensureFullUser(normalized.id);
};

const removeParticipant = (channelId: string, userId: string) => {
  const channelMap = voiceParticipants.get(channelId);
  if (!channelMap) return;

  channelMap.delete(userId);

  if (channelMap.size === 0) {
    voiceParticipants.delete(channelId);
    voiceSessionStarts.delete(channelId);
    voiceMusicStates.delete(channelId);
  }
};

function normalizeUserSync(user: User) {
  const cached = userCache.get(user.id);
  if (cached) return cached;
  userCache.set(user.id, user);
  return user;
}

function ensureFullUser(userId: string) {
  if (pendingUserFetches.has(userId)) return;
  const promise = getUserById(userId)
    .then((fullUser) => {
      if (!fullUser) return null;
      userCache.set(userId, fullUser);
      for (const channelMap of voiceParticipants.values()) {
        const existing = channelMap.get(userId);
        if (existing) {
          channelMap.set(userId, { user: fullUser, state: existing.state });
        }
      }
      refreshCachedServersWithVoiceParticipants();
      emitServersUpdated();
      return fullUser;
    })
    .catch(() => null)
    .finally(() => {
      pendingUserFetches.delete(userId);
    });
  pendingUserFetches.set(userId, promise);
}

const getVoiceUsersForChannel = (channelId: string) => {
  const channelMap = voiceParticipants.get(channelId);
  if (!channelMap) return [];
  return Array.from(channelMap.values()).map((p) => p.user);
};

const projectServersWithVoiceParticipants = (servers: Server[]) => {
  return servers.map((server) => ({
    ...server,
    channels: server.channels.map((channel) => {
      if (channel.type !== ChannelType.VOICE) return channel;
      return { ...channel, participants: getVoiceUsersForChannel(channel.id) };
    })
  }));
};

const refreshCachedServersWithVoiceParticipants = () => {
  for (const [userId, servers] of cachedServersByUserId.entries()) {
    cachedServersByUserId.set(userId, projectServersWithVoiceParticipants(servers));
  }
};

const emitServersUpdated = () => emitter.emit('serversUpdated', null);

const mapCollectionToCategory = (collection: ShopCollection): ShopCategory => ({
  id: collection.id,
  name: collection.name,
  color: collection.color,
  isArchived: collection.archived,
  order: collection.order,
  parentId: collection.parentId ?? null
});

const mapStateItemToShopItem = (item: ShopStateItem): ShopItem => ({
  id: item.id,
  name: item.title,
  price: item.price,
  type: item.type === 'banner' ? 'BANNER' : 'FRAME',
  value: item.imageUrl,
  rarity: item.rarity || 'RARE',
  isAnimated: item.isAnimated,
  animationClass: item.animationClass,
  zoom: item.zoom,
  positionX: item.positionX,
  positionY: item.positionY,
  categoryId: item.collectionId || undefined,
  isArchived: item.archived,
  custom: item.custom,
  createdAt: item.createdAt,
  ownerId: item.ownerId,
  order: item.order
});

const setShopStateCache = (state: ShopState) => {
  cachedShopState = state;
  cachedShopItems = Array.isArray(state.items) ? state.items.map(mapStateItemToShopItem) : [];
  cachedShopCategories = Array.isArray(state.collections) ? state.collections.map(mapCollectionToCategory) : [];
  cachedShopCategories.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  shopItemsById.clear();
  cachedShopItems.forEach((item) => {
    if (item?.id) shopItemsById.set(item.id, item);
  });
};

const refreshShopState = async () => {
  if (pendingShopStateFetch) return pendingShopStateFetch;
  pendingShopStateFetch = apiRequest<ShopState>('/shop/state')
    .then((state) => {
      setShopStateCache(state);
      return state;
    })
    .finally(() => {
      pendingShopStateFetch = null;
    });
  return pendingShopStateFetch;
};

const getCachedShopItemById = (id: string) => shopItemsById.get(id) || null;

/**
 * Pick signaling URL from env with safe fallbacks.
 * IMPORTANT: In dev, Vite runs on :3000, signaling server is :3001 (or your chosen port).
 */
const getSignalingUrl = (): string => {
  const v = import.meta.env as any;

  const fromEnv =
    (v.VITE_SIGNALING_URL as string | undefined) ||
    (v.VITE_SOCKET_URL as string | undefined) ||
    (v.VITE_API_BASE_URL as string | undefined);

  // If user forgot env, default to localhost:3001 (matches your server default)
  const url = (fromEnv && String(fromEnv).trim()) ? String(fromEnv).trim() : 'http://localhost:3001';

  // Normalize: socket.io-client accepts both http(s) and ws(s); keep http for simplicity.
  return url;
};

const getApiBaseUrl = (): string => {
  const v = import.meta.env as any;
  const fromEnv =
    (v.VITE_API_URL as string | undefined) ||
    (v.VITE_SIGNALING_URL as string | undefined) ||
    (v.VITE_SOCKET_URL as string | undefined) ||
    (v.VITE_API_BASE_URL as string | undefined);

  const url = (fromEnv && String(fromEnv).trim()) ? String(fromEnv).trim() : 'http://localhost:3001';
  if (loggedApiBase !== url) {
    console.info('[realtimeBackend] API base:', url);
    loggedApiBase = url;
  }
  return url;
};

const apiRequest = async <T>(path: string, options: RequestInit = {}): Promise<T> => {
  const base = getApiBaseUrl();
  const url = `${base}${path}`;
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    credentials: 'include',
    ...options
  });

  if (!res.ok) {
    let error = `HTTP_${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) error = data.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(error);
  }

  return res.json();
};

const ensureLocalUser = (user: User, password?: string) => {
  const store = mockBackend as any;
  const list = store?.users as any[] | undefined;
  if (!Array.isArray(list)) return;

  let existing = list.find((u) => u.id === user.id);
  if (!existing) {
    existing = {
      ...user,
      friends: [],
      pendingServerInvitations: user.pendingServerInvitations || [],
      dmChannelIds: [],
      password: password || ''
    };
    list.push(existing);
  } else {
    existing.username = user.username;
    existing.discriminator = user.discriminator;
    existing.avatarUrl = user.avatarUrl;
    existing.status = user.status;
    existing.lastActiveAt = user.lastActiveAt;
    existing.settings = user.settings || existing.settings;
  }

  if (typeof store.save === 'function') {
    try {
      store.save();
    } catch {
      // ignore localStorage failures
    }
  }
};

const ensureSocket = (): Socket | null => {
  if (socket) return socket;

  const url = getSignalingUrl();

  // Helpful dev log so you instantly see which URL is used
  console.info('[realtimeBackend] connecting socket.io to:', url);

  socket = io(url, {
    withCredentials: true,
    transports: ['websocket'], // prefer websocket directly
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    timeout: 8000
  });

  if (!unloadHandlersAttached && typeof window !== 'undefined') {
    const handler = () => {
      if (!socket || !currentVoiceChannelId || !currentUser?.id) return;
      try {
        socket.emit('voice:leave', { channelId: currentVoiceChannelId, userId: currentUser.id });
      } catch {
        // best effort
      }
    };
    window.addEventListener('pagehide', handler);
    window.addEventListener('beforeunload', handler);
    unloadHandlersAttached = true;
  }

  socket.on('connect', () => {
    emitter.emit('socket:connected', socket?.id);

    if (currentUser?.id) {
      socket?.emit('auth:identify', { userId: currentUser.id });
    }

    refreshShopState().catch((err: any) => {
      console.warn('[realtimeBackend] initial shop fetch failed:', err?.message || err);
    });

    // If we were in voice before reconnect, re-join automatically
    if (currentVoiceChannelId && currentUser) {
      socket?.emit('voice:join', { channelId: currentVoiceChannelId, user: currentUser });
    }
  });

  socket.on('connect_error', (err: any) => {
    console.warn('[realtimeBackend] socket connect_error:', err?.message || err);
    emitter.emit('socket:connect_error', err);
  });

  socket.on('disconnect', (reason: any) => {
    emitter.emit('socket:disconnected', reason);
  });

  socket.on('user:updated', (user: User) => {
    ensureLocalUser(user);
    if (currentUser && user.id === currentUser.id) {
      currentUser = user;
    }
    emitter.emit('serversUpdated', null);
  });

  socket.on('serversUpdated', () => {
    refreshCachedServersWithVoiceParticipants();
    emitter.emit('serversUpdated', null);
  });

  socket.on('shopUpdated', () => {
    refreshShopState().catch((err: any) => {
      console.warn('[realtimeBackend] shopUpdated refresh failed:', err?.message || err);
    });
    emitter.emit('shopUpdated', null);
  });

  socket.on('newsUpdated', (payload: any) => {
    emitter.emit('newsUpdated', payload || null);
  });

  // --- Voice events ---
  socket.on('voice:joined', (payload: { channelId: string; participants: CachedParticipant[]; sessionStart: number }) => {
    const { channelId, participants, sessionStart } = payload;

    const channelMap = getOrCreateChannelMap(channelId);
    channelMap.clear();

    participants.forEach((p) => {
      updateParticipant(channelId, p.user, p.state || {});
    });

    voiceSessionStarts.set(channelId, sessionStart);
    refreshCachedServersWithVoiceParticipants();
    emitServersUpdated();
  });

  socket.on('voice:peer-joined', (payload: { channelId: string; user: User; state?: VoicePeerState }) => {
    updateParticipant(payload.channelId, payload.user, payload.state);
    refreshCachedServersWithVoiceParticipants();
    emitServersUpdated();
  });

  socket.on('voice:peer-left', (payload: { channelId: string; userId: string }) => {
    removeParticipant(payload.channelId, payload.userId);
    refreshCachedServersWithVoiceParticipants();
    emitServersUpdated();
  });

  socket.on('voice:state-updated', (payload: { channelId: string; userId: string; state: VoicePeerState }) => {
    const channelMap = getOrCreateChannelMap(payload.channelId);
    const existing = channelMap.get(payload.userId);
    if (existing) {
      channelMap.set(payload.userId, {
        user: existing.user,
        state: { ...existing.state, ...payload.state }
      });
      refreshCachedServersWithVoiceParticipants();
      emitServersUpdated();
    }
  });

  // --- Music events ---
  socket.on('music:updated', (payload: { channelId: string; state: MusicState }) => {
    voiceMusicStates.set(payload.channelId, payload.state);
    emitter.emit(`musicUpdated:${payload.channelId}`, payload.state);
    emitServersUpdated();
  });

  // --- WebRTC signaling passthrough (VoiceStage listens via backend.subscribe) ---
  socket.on('webrtc:offer', (payload: any) => emitter.emit('webrtc:offer', payload));
  socket.on('webrtc:answer', (payload: any) => emitter.emit('webrtc:answer', payload));
  socket.on('webrtc:ice', (payload: any) => emitter.emit('webrtc:ice', payload));

  socket.on('message:new', (payload: any) => {
    if (!payload?.channelId || !payload?.message) return;
    emitter.emit(`message:${payload.channelId}`, payload.message);
  });

  socket.on('message:updated', (payload: any) => {
    if (!payload?.channelId || !payload?.message) return;
    emitter.emit(`messageUpdated:${payload.channelId}`, payload.message);
  });

  socket.on('message:deleted', (payload: any) => {
    if (!payload?.channelId || !payload?.messageId) return;
    emitter.emit(`messageDeleted:${payload.channelId}`, payload);
  });

  socket.on('message:reaction', (payload: any) => {
    if (!payload?.channelId || !payload?.messageId) return;
    emitter.emit(`messageReaction:${payload.channelId}`, payload);
  });

  socket.on('channel:pinsUpdated', (payload: any) => {
    if (!payload?.channelId) return;
    emitter.emit(`pinsUpdated:${payload.channelId}`, payload);
  });

  socket.on('messages:changed', (payload: any) => {
    if (!payload?.channelId || !payload?.messages) return;
    emitter.emit(`messagesChanged:${payload.channelId}`, payload.messages);
  });

  return socket;
};

// subscribe: merge mockBackend events + local emitter events
const subscribe = (event: string, cb: Listener) => {
  const unsubs: Array<() => void> = [];

  if (typeof (mockBackend as any).subscribe === 'function') {
    unsubs.push((mockBackend as any).subscribe(event, cb));
  }

  unsubs.push(emitter.on(event, cb));

  if (event.startsWith('messagesChanged:') || event.startsWith('message:') || event.startsWith('messageUpdated:') || event.startsWith('messageDeleted:') || event.startsWith('messageReaction:') || event.startsWith('pinsUpdated:')) {
    const channelId = event.split(':')[1];
    const count = channelSubscriptions.get(channelId) || 0;
    channelSubscriptions.set(channelId, count + 1);
    const sock = ensureSocket();
    sock?.emit('channel:join', { channelId });
  }
  if (event === 'serversUpdated') {
    ensureSocket();
  }
  if (event === 'shopUpdated') {
    ensureSocket();
  }
  if (event === 'newsUpdated') {
    ensureSocket();
  }

  return () => {
    unsubs.forEach((u) => u());
    if (event.startsWith('messagesChanged:') || event.startsWith('message:') || event.startsWith('messageUpdated:') || event.startsWith('messageDeleted:') || event.startsWith('messageReaction:') || event.startsWith('pinsUpdated:')) {
      const channelId = event.split(':')[1];
      const count = channelSubscriptions.get(channelId) || 0;
      if (count <= 1) {
        channelSubscriptions.delete(channelId);
        const sock = ensureSocket();
        sock?.emit('channel:leave', { channelId });
      } else {
        channelSubscriptions.set(channelId, count - 1);
      }
    }
  };
};

const setCurrentUser = (user: User) => {
  currentUser = user;
  const sock = ensureSocket();
  if (sock?.connected) {
    sock.emit('auth:identify', { userId: user.id });
  }
  refreshShopState().catch((err: any) => {
    console.warn('[realtimeBackend] setCurrentUser shop fetch failed:', err?.message || err);
  });
};

const register = async (username: string, password?: string) => {
  try {
    const user = await apiRequest<User>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    ensureLocalUser(user, password);
    currentUser = user;
    return user;
  } catch (err: any) {
    console.warn('[realtimeBackend] register failed:', err?.message || err);
    throw err;
  }
};

const login = async (username: string, password?: string) => {
  try {
    const user = await apiRequest<User>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    ensureLocalUser(user, password);
    currentUser = user;
    return user;
  } catch (err: any) {
    console.warn('[realtimeBackend] login failed:', err?.message || err);
    throw err;
  }
};

const sessionResume = async (userId: string) => {
  try {
    const user = await apiRequest<User | null>('/auth/resume', {
      method: 'POST',
      body: JSON.stringify({ userId })
    });
    if (user) {
      ensureLocalUser(user);
      currentUser = user;
    }
    return user;
  } catch (err: any) {
    console.warn('[realtimeBackend] session resume failed:', err?.message || err);
    return null;
  }
};

const logout = async (userId: string) => {
  try {
    await apiRequest('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ userId })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] logout failed:', err?.message || err);
  }
};

const updateUser = async (userId: string, data: any) => {
  try {
    return await apiRequest(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] updateUser failed:', err?.message || err);
    throw err;
  }
};

const getUserById = async (id: string) => {
  try {
    const user = await apiRequest<User>(`/users/${id}`);
    ensureLocalUser(user);
    return user;
  } catch (err: any) {
    console.warn('[realtimeBackend] getUserById fallback:', err?.message || err);
    return mockBackend.getUserById(id);
  }
};

const findUserByUsername = async (username: string) => {
  try {
    const user = await apiRequest<User>(`/users?username=${encodeURIComponent(username)}`);
    ensureLocalUser(user);
    return user;
  } catch (err: any) {
    console.warn('[realtimeBackend] findUserByUsername failed:', err?.message || err);
    throw err;
  }
};

const addFriend = async (userId: string, username: string) => {
  try {
    await apiRequest('/friends/add', {
      method: 'POST',
      body: JSON.stringify({ userId, username })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] addFriend failed:', err?.message || err);
    throw err;
  }
};

const handleFriendRequest = async (userId: string, friendId: string, accept: boolean) => {
  try {
    await apiRequest('/friends/respond', {
      method: 'POST',
      body: JSON.stringify({ userId, friendId, accept })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] handleFriendRequest failed:', err?.message || err);
    throw err;
  }
};

const removeFriend = async (userId: string, targetId: string) => {
  try {
    await apiRequest('/friends/remove', {
      method: 'POST',
      body: JSON.stringify({ userId, targetId })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] removeFriend failed:', err?.message || err);
    throw err;
  }
};

const inviteUserToServer = async (serverId: string, targetUserId: string, fromUserId: string) => {
  try {
    const servers = await getServers(fromUserId);
    const server = servers.find((s) => s.id === serverId);
    await apiRequest(`/servers/${serverId}/invite`, {
      method: 'POST',
      body: JSON.stringify({
        fromUserId,
        targetUserId,
        serverName: server?.name || serverId
      })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] inviteUserToServer failed:', err?.message || err);
    throw err;
  }
};

const inviteUserByUsername = async (serverId: string, username: string, fromUserId: string) => {
  try {
    const servers = await getServers(fromUserId);
    const server = servers.find((s) => s.id === serverId);
    await apiRequest(`/servers/${serverId}/inviteByUsername`, {
      method: 'POST',
      body: JSON.stringify({
        fromUserId,
        username,
        serverName: server?.name || serverId
      })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] inviteUserByUsername failed:', err?.message || err);
    throw err;
  }
};

const handleServerInvitation = async (userId: string, inviteId: string, accept: boolean) => {
  try {
    await apiRequest(`/serverInvites/${inviteId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ userId, accept })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] handleServerInvitation failed:', err?.message || err);
    throw err;
  }
};

const createServer = async (userId: string, name: string) => {
  try {
    const server = await apiRequest(`/servers`, {
      method: 'POST',
      body: JSON.stringify({ userId, name })
    });
    emitter.emit('serversUpdated', null);
    return server;
  } catch (err: any) {
    console.warn('[realtimeBackend] createServer failed:', err?.message || err);
    throw err;
  }
};

const getServers = async (userId: string) => {
  try {
    const servers = await apiRequest<Server[]>(`/servers?userId=${encodeURIComponent(userId)}`);
    const projected = projectServersWithVoiceParticipants(servers);
    cachedServersByUserId.set(userId, projected);
    return projected;
  } catch (err: any) {
    console.warn('[realtimeBackend] getServers failed:', err?.message || err);
    return mockBackend.getServers(userId);
  }
};

const getServerMembers = async (serverId: string) => {
  try {
    return await apiRequest(`/servers/${serverId}/members`);
  } catch (err: any) {
    console.warn('[realtimeBackend] getServerMembers failed:', err?.message || err);
    return mockBackend.getServerMembers(serverId);
  }
};

const createChannel = async (serverId: string, name: string, type: any) => {
  try {
    const channel = await apiRequest(`/servers/${serverId}/channels`, {
      method: 'POST',
      body: JSON.stringify({ name, type })
    });
    emitter.emit('serversUpdated', null);
    return channel;
  } catch (err: any) {
    console.warn('[realtimeBackend] createChannel failed:', err?.message || err);
    throw err;
  }
};

const updateServer = async (serverId: string, data: any) => {
  try {
    const server = await apiRequest(`/servers/${serverId}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
    emitter.emit('serversUpdated', null);
    return server;
  } catch (err: any) {
    console.warn('[realtimeBackend] updateServer failed:', err?.message || err);
    throw err;
  }
};

const deleteServer = async (serverId: string, userId: string) => {
  try {
    await apiRequest(`/servers/${serverId}`, {
      method: 'DELETE',
      body: JSON.stringify({ userId })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] deleteServer failed:', err?.message || err);
    throw err;
  }
};

const leaveServer = async (serverId: string, userId: string) => {
  try {
    await apiRequest(`/servers/${serverId}/leave`, {
      method: 'POST',
      body: JSON.stringify({ userId })
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] leaveServer failed:', err?.message || err);
    throw err;
  }
};

const updateChannel = async (serverId: string, channelId: string, name: string) => {
  try {
    const channel = await apiRequest(`/servers/${serverId}/channels/${channelId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name })
    });
    emitter.emit('serversUpdated', null);
    return channel;
  } catch (err: any) {
    console.warn('[realtimeBackend] updateChannel failed:', err?.message || err);
    throw err;
  }
};

const deleteChannel = async (serverId: string, channelId: string) => {
  try {
    await apiRequest(`/servers/${serverId}/channels/${channelId}`, {
      method: 'DELETE'
    });
    emitter.emit('serversUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] deleteChannel failed:', err?.message || err);
    throw err;
  }
};

const getMessages = async (channelId: string) => {
  try {
    return await apiRequest(`/channels/${channelId}/messages`);
  } catch (err: any) {
    console.warn('[realtimeBackend] getMessages failed:', err?.message || err);
    return mockBackend.getMessages(channelId);
  }
};

const sendMessage = async (channelId: string, authorId: string, content: string, attachments?: Array<string | MessageAttachment>, replyToId?: string) => {
  try {
    return await apiRequest(`/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ authorId, content, attachments, replyToId })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] sendMessage failed:', err?.message || err);
    throw err;
  }
};

const updateMessage = async (channelId: string, messageId: string, content: string, userId?: string) => {
  try {
    return await apiRequest(`/channels/${channelId}/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ content, userId })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] updateMessage failed:', err?.message || err);
    throw err;
  }
};

const deleteMessage = async (channelId: string, messageId: string, userId?: string) => {
  try {
    await apiRequest(`/channels/${channelId}/messages/${messageId}`, {
      method: 'DELETE',
      body: JSON.stringify({ userId })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] deleteMessage failed:', err?.message || err);
    throw err;
  }
};

const toggleReaction = async (channelId: string, messageId: string, userId: string, emoji: string) => {
  try {
    return await apiRequest(`/channels/${channelId}/messages/${messageId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ userId, emoji })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] toggleReaction failed:', err?.message || err);
    throw err;
  }
};

const getMessagesAround = async (channelId: string, messageId: string, limit = 30) => {
  try {
    return await apiRequest(`/channels/${channelId}/messages/around/${messageId}?limit=${encodeURIComponent(String(limit))}`);
  } catch (err: any) {
    console.warn('[realtimeBackend] getMessagesAround failed:', err?.message || err);
    throw err;
  }
};

const searchChannelMessages = async (channelId: string, q: string, limit = 50) => {
  try {
    return await apiRequest(`/channels/${channelId}/messages/search?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(String(limit))}`);
  } catch (err: any) {
    console.warn('[realtimeBackend] searchChannelMessages failed:', err?.message || err);
    return [];
  }
};

const searchMessagesGlobal = async (userId: string, q: string, limit = 100) => {
  try {
    return await apiRequest(`/messages/search?userId=${encodeURIComponent(userId)}&q=${encodeURIComponent(q)}&limit=${encodeURIComponent(String(limit))}`);
  } catch (err: any) {
    console.warn('[realtimeBackend] searchMessagesGlobal failed:', err?.message || err);
    return [];
  }
};

const getChannelPins = async (channelId: string) => {
  try {
    return await apiRequest(`/channels/${channelId}/pins`);
  } catch (err: any) {
    console.warn('[realtimeBackend] getChannelPins failed:', err?.message || err);
    return [];
  }
};

const setChannelPin = async (channelId: string, messageId: string, pinned: boolean, userId?: string) => {
  try {
    return await apiRequest(`/channels/${channelId}/pins`, {
      method: 'POST',
      body: JSON.stringify({ userId, messageId, pinned })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] setChannelPin failed:', err?.message || err);
    throw err;
  }
};

const claimDailyCoins = async (userId: string) => {
  try {
    return await apiRequest(`/rewards/daily`, {
      method: 'POST',
      body: JSON.stringify({ userId })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] claimDailyCoins failed:', err?.message || err);
    throw err;
  }
};

const claimWeeklyCoins = async (userId: string) => {
  try {
    return await apiRequest(`/rewards/weekly`, {
      method: 'POST',
      body: JSON.stringify({ userId })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] claimWeeklyCoins failed:', err?.message || err);
    throw err;
  }
};

const getShopState = async () => {
  try {
    return await refreshShopState();
  } catch (err: any) {
    console.warn('[realtimeBackend] getShopState failed:', err?.message || err);
    return { collections: [], items: [] } as ShopState;
  }
};

const getShopItems = async () => {
  const state = await getShopState();
  return Array.isArray(state.items) ? state.items.map(mapStateItemToShopItem) : [];
};

const getShopItemById = (id: string) => {
  return getCachedShopItemById(id) || mockBackend.getShopItemById(id);
};

const getAllShopItems = (includeArchived = false) => {
  if (cachedShopItems.length > 0) {
    if (includeArchived) return cachedShopItems;
    return cachedShopItems.filter((i) => !i.isArchived);
  }
  return mockBackend.getAllShopItems(includeArchived);
};

const getShopCategories = () => {
  if (cachedShopCategories.length > 0) return cachedShopCategories;
  return mockBackend.getShopCategories();
};

const createShopCollection = async (payload: { name: string; parentId?: string | null; order?: number; color?: string }) => {
  try {
    const created = await apiRequest<ShopCollection>('/shop/collections', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    await refreshShopState();
    emitter.emit('shopUpdated', null);
    return created;
  } catch (err: any) {
    console.warn('[realtimeBackend] createShopCollection failed:', err?.message || err);
    throw err;
  }
};

const updateShopCollection = async (id: string, data: Partial<ShopCollection>) => {
  try {
    const updated = await apiRequest<ShopCollection>(`/shop/collections/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
    await refreshShopState();
    emitter.emit('shopUpdated', null);
    return updated;
  } catch (err: any) {
    console.warn('[realtimeBackend] updateShopCollection failed:', err?.message || err);
    throw err;
  }
};

const removeShopCollection = async (id: string) => {
  try {
    await apiRequest(`/shop/collections/${id}`, {
      method: 'DELETE'
    });
    await refreshShopState();
    emitter.emit('shopUpdated', null);
  } catch (err: any) {
    console.warn('[realtimeBackend] removeShopCollection failed:', err?.message || err);
    throw err;
  }
};

const createShopItem = async (payload: {
  type: 'banner' | 'frame';
  title: string;
  imageUrl: string;
  price: number;
  collectionId?: string | null;
  order?: number;
  archived?: boolean;
  ownerId?: string;
  custom?: boolean;
  rarity?: ShopItem['rarity'];
  isAnimated?: boolean;
  animationClass?: string;
  zoom?: number;
  positionX?: number;
  positionY?: number;
}) => {
  try {
    const created = await apiRequest<ShopStateItem>('/shop/items', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    await refreshShopState();
    emitter.emit('shopUpdated', null);
    return created;
  } catch (err: any) {
    console.warn('[realtimeBackend] createShopItem failed:', err?.message || err);
    throw err;
  }
};

const updateShopItem = async (id: string, data: { price?: number; archived?: boolean; collectionId?: string | null; order?: number }) => {
  try {
    const updated = await apiRequest<ShopStateItem>(`/shop/items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
    await refreshShopState();
    emitter.emit('shopUpdated', null);
    return updated;
  } catch (err: any) {
    console.warn('[realtimeBackend] updateShopItem failed:', err?.message || err);
    throw err;
  }
};

const createCustomBanner = async (payload: {
  userId: string;
  title: string;
  imageUrl: string;
  price: number;
  rarity?: ShopItem['rarity'];
  isAnimated?: boolean;
  animationClass?: string;
  zoom?: number;
  positionX?: number;
  positionY?: number;
  categoryId?: string;
}) => {
  return createShopItem({
    type: 'banner',
    title: payload.title,
    imageUrl: payload.imageUrl,
    price: payload.price,
    collectionId: payload.categoryId || null,
    ownerId: payload.userId,
    custom: true,
    rarity: payload.rarity,
    isAnimated: payload.isAnimated,
    animationClass: payload.animationClass,
    zoom: payload.zoom,
    positionX: payload.positionX,
    positionY: payload.positionY
  });
};

const getNewsPosts = async () => {
  try {
    return await apiRequest<NewsPost[]>('/news/posts');
  } catch (err: any) {
    console.warn('[realtimeBackend] getNewsPosts failed:', err?.message || err);
    return [];
  }
};

const createNewsPost = async (payload: { title: string; body: string; images: string[]; pinned?: boolean; published?: boolean }) => {
  try {
    return await apiRequest<NewsPost>('/news/posts', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        userId: currentUser?.id
      })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] createNewsPost failed:', err?.message || err);
    throw err;
  }
};

const updateNewsPost = async (id: string, payload: Partial<Pick<NewsPost, 'title' | 'body' | 'images' | 'pinned' | 'published'>>) => {
  try {
    return await apiRequest<NewsPost>(`/news/posts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...payload,
        userId: currentUser?.id
      })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] updateNewsPost failed:', err?.message || err);
    throw err;
  }
};

const deleteNewsPost = async (id: string) => {
  try {
    return await apiRequest(`/news/posts/${id}`, {
      method: 'DELETE',
      body: JSON.stringify({ userId: currentUser?.id })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] deleteNewsPost failed:', err?.message || err);
    throw err;
  }
};

const uploadNewsImages = async (files: File[]) => {
  const base = getApiBaseUrl();
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  if (currentUser?.id) formData.append('userId', currentUser.id);
  const res = await fetch(`${base}/news/upload-images`, {
    method: 'POST',
    body: formData,
    credentials: 'include'
  });
  if (!res.ok) {
    let error = `HTTP_${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) error = data.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(error);
  }
  const data = await res.json();
  if (!Array.isArray(data?.urls)) throw new Error('INVALID_UPLOAD_RESPONSE');
  return data.urls as string[];
};

const uploadFile = async (file: File) => {
  const base = getApiBaseUrl();
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`${base}/uploads`, {
    method: 'POST',
    body: formData,
    credentials: 'include'
  });
  if (!res.ok) {
    let error = `HTTP_${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) error = data.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(error);
  }
  const data = await res.json();
  if (!data?.url) throw new Error('INVALID_UPLOAD_RESPONSE');
  return data as { url: string; name?: string; mime?: string; size?: number };
};

const buyItem = async (userId: string, itemId: string) => {
  try {
    let item = getCachedShopItemById(itemId);
    if (!item) {
      const state = await refreshShopState();
      const mapped = Array.isArray(state.items) ? state.items.map(mapStateItemToShopItem) : [];
      item = mapped.find((entry) => entry.id === itemId);
    }
    if (!item) item = mockBackend.getShopItemById(itemId) || undefined;
    return await apiRequest(`/shop/buy`, {
      method: 'POST',
      body: JSON.stringify({ userId, itemId, price: item?.price || 0 })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] buyItem failed:', err?.message || err);
    throw err;
  }
};

const equipItem = async (userId: string, itemId: string | undefined, type: string) => {
  try {
    return await apiRequest(`/shop/equip`, {
      method: 'POST',
      body: JSON.stringify({ userId, itemId, type })
    });
  } catch (err: any) {
    console.warn('[realtimeBackend] equipItem failed:', err?.message || err);
    throw err;
  }
};

const joinVoiceChannel = async (channelId: string, userId: string) => {
  currentVoiceChannelId = channelId;

  // Ensure we have the full user object to broadcast to others
  let user = currentUser;
  if (!user || user.id !== userId) {
    user = await getUserById(userId);
    if (user) currentUser = user;
  }

  const sock = ensureSocket();
  if (!sock || !user) return;

  sock.emit('voice:join', { channelId, user });
};

const leaveVoiceChannel = (userId: string) => {
  const sock = ensureSocket();
  if (!sock || !currentVoiceChannelId) return;

  sock.emit('voice:leave', { channelId: currentVoiceChannelId, userId });

  // Clear local caches for this user in current channel (optional cleanup)
  removeParticipant(currentVoiceChannelId, userId);

  currentVoiceChannelId = null;
  refreshCachedServersWithVoiceParticipants();
  emitServersUpdated();
};

const getVoiceParticipants = (channelId: string) => {
  return getVoiceUsersForChannel(channelId);
};

const getVoiceParticipantState = (channelId: string, userId: string) => {
  const channelMap = voiceParticipants.get(channelId);
  return channelMap?.get(userId)?.state || null;
};

const getVoiceSessionStart = (channelId: string) => voiceSessionStarts.get(channelId) || null;

const getVoiceMusicState = (channelId: string): MusicState => {
  const cached = voiceMusicStates.get(channelId);
  if (cached) return cached;
  return { trackId: null, isPlaying: false, startTime: Date.now() };
};

const updateVoiceMusic = async (channelId: string, state: Partial<MusicState>) => {
  const current = getVoiceMusicState(channelId);
  const next = { ...current, ...state };

  voiceMusicStates.set(channelId, next);
  emitter.emit(`musicUpdated:${channelId}`, next);
  emitServersUpdated();

  const sock = ensureSocket();
  sock?.emit('music:update', { channelId, state: next });
};

const updateVoiceState = (channelId: string, userId: string, state: Partial<VoicePeerState>) => {
  // Update local cache immediately so UI can reflect without waiting server roundtrip
  const channelMap = getOrCreateChannelMap(channelId);
  const existing = channelMap.get(userId);
  if (existing) {
    channelMap.set(userId, { user: existing.user, state: { ...existing.state, ...state } });
  }
  refreshCachedServersWithVoiceParticipants();
  emitServersUpdated();

  const sock = ensureSocket();
  sock?.emit('voice:state', { channelId, userId, state });
};

const getSocket = () => ensureSocket();

const passthrough = new Proxy(mockBackend as any, {
  get(target, prop) {
    if (prop === 'subscribe') return subscribe;
    if (prop === 'setCurrentUser') return setCurrentUser;
    if (prop === 'register') return register;
    if (prop === 'login') return login;
    if (prop === 'sessionResume') return sessionResume;
    if (prop === 'logout') return logout;
    if (prop === 'updateUser') return updateUser;
    if (prop === 'getUserById') return getUserById;
    if (prop === 'findUserByUsername') return findUserByUsername;
    if (prop === 'addFriend') return addFriend;
    if (prop === 'handleFriendRequest') return handleFriendRequest;
    if (prop === 'removeFriend') return removeFriend;
    if (prop === 'inviteUserToServer') return inviteUserToServer;
    if (prop === 'inviteUserByUsername') return inviteUserByUsername;
    if (prop === 'handleServerInvitation') return handleServerInvitation;
    if (prop === 'createServer') return createServer;
    if (prop === 'getServers') return getServers;
    if (prop === 'getServerMembers') return getServerMembers;
    if (prop === 'createChannel') return createChannel;
    if (prop === 'updateServer') return updateServer;
    if (prop === 'deleteServer') return deleteServer;
    if (prop === 'leaveServer') return leaveServer;
    if (prop === 'updateChannel') return updateChannel;
    if (prop === 'deleteChannel') return deleteChannel;
    if (prop === 'getMessages') return getMessages;
    if (prop === 'getMessagesAround') return getMessagesAround;
    if (prop === 'searchChannelMessages') return searchChannelMessages;
    if (prop === 'searchMessagesGlobal') return searchMessagesGlobal;
    if (prop === 'getChannelPins') return getChannelPins;
    if (prop === 'setChannelPin') return setChannelPin;
    if (prop === 'sendMessage') return sendMessage;
    if (prop === 'updateMessage') return updateMessage;
    if (prop === 'deleteMessage') return deleteMessage;
    if (prop === 'toggleReaction') return toggleReaction;
    if (prop === 'claimDailyCoins') return claimDailyCoins;
    if (prop === 'claimWeeklyCoins') return claimWeeklyCoins;
    if (prop === 'getShopState') return getShopState;
    if (prop === 'getShopItems') return getShopItems;
    if (prop === 'getShopItemById') return getShopItemById;
    if (prop === 'getAllShopItems') return getAllShopItems;
    if (prop === 'getShopCategories') return getShopCategories;
    if (prop === 'createShopCollection') return createShopCollection;
    if (prop === 'updateShopCollection') return updateShopCollection;
    if (prop === 'removeShopCollection') return removeShopCollection;
    if (prop === 'createShopItem') return createShopItem;
    if (prop === 'updateShopItem') return updateShopItem;
    if (prop === 'createCustomBanner') return createCustomBanner;
    if (prop === 'getNewsPosts') return getNewsPosts;
    if (prop === 'createNewsPost') return createNewsPost;
    if (prop === 'updateNewsPost') return updateNewsPost;
    if (prop === 'deleteNewsPost') return deleteNewsPost;
    if (prop === 'uploadNewsImages') return uploadNewsImages;
    if (prop === 'uploadFile') return uploadFile;
    if (prop === 'buyItem') return buyItem;
    if (prop === 'equipItem') return equipItem;
    if (prop === 'joinVoiceChannel') return joinVoiceChannel;
    if (prop === 'leaveVoiceChannel') return leaveVoiceChannel;
    if (prop === 'getVoiceParticipants') return getVoiceParticipants;
    if (prop === 'getVoiceParticipantState') return getVoiceParticipantState;
    if (prop === 'getVoiceSessionStart') return getVoiceSessionStart;
    if (prop === 'getVoiceMusicState') return getVoiceMusicState;
    if (prop === 'updateVoiceMusic') return updateVoiceMusic;
    if (prop === 'updateVoiceState') return updateVoiceState;
    if (prop === 'getSocket') return getSocket;

    const value = (target as any)[prop];
    if (typeof value === 'function') return value.bind(target);
    return value;
  }
});

export const realtimeBackend = passthrough;
