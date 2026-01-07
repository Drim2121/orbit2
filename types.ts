
export enum UserStatus {
  ONLINE = 'ONLINE',
  IDLE = 'IDLE',
  DND = 'DND',
  OFFLINE = 'OFFLINE',
}

export enum ChannelType {
  TEXT = 'TEXT',
  VOICE = 'VOICE',
  DM = 'DM',
}

export interface UserSettings {
  nickname: string;
  microphoneId: string;
  audioOutputId: string;
  pushToTalkKey: string;
  toggleMuteKey: string;
  theme: 'dark' | 'light' | 'midnight';
  language: 'en' | 'ru';
  autoSensitivity: boolean;
  sensitivityThreshold: number;
  soundEnabled: boolean;
  noiseSuppression: boolean;
  voiceVolumes?: Record<string, number>;
}

export interface Friend {
  id: string;
  user: User;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'OUTGOING_PENDING';
}

export interface ServerInvitation {
  id: string;
  serverId: string;
  serverName: string;
  inviterName: string;
}

export interface ShopCategory {
  id: string;
  name: string;
  color?: string;
  isArchived?: boolean;
  order?: number;
  parentId?: string | null;
}

export interface ShopItem {
  id: string;
  name: string;
  price: number;
  type: 'FRAME' | 'BANNER';
  value: string; // CSS box-shadow for frames or Image URL for banners
  rarity: 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';
  isAnimated?: boolean;
  animationClass?: string;
  custom?: boolean;
  createdAt?: string;
  ownerId?: string;
  order?: number;
  // Customization & Management
  isArchived?: boolean;
  positionX?: number; // 0-100%
  positionY?: number; // 0-100%
  zoom?: number; // 100-200%
  categoryId?: string; // Links to a ShopCategory
}

export interface ShopCollection {
  id: string;
  name: string;
  order: number;
  archived: boolean;
  parentId?: string | null;
  color?: string;
}

export interface ShopStateItem {
  id: string;
  type: 'banner' | 'frame';
  title: string;
  imageUrl: string;
  price: number;
  collectionId: string | null;
  order: number;
  archived: boolean;
  createdAt: string;
  ownerId?: string;
  custom: boolean;
  rarity?: ShopItem['rarity'];
  isAnimated?: boolean;
  animationClass?: string;
  zoom?: number;
  positionX?: number;
  positionY?: number;
}

export interface ShopState {
  collections: ShopCollection[];
  items: ShopStateItem[];
  version?: number;
}

export interface Badge {
  id: string;
  icon: string;
  label: string;
  color: string;
}

export interface UserStats {
  totalTimeSeconds: number;
  messagesSent: number;
  voiceTimeSeconds: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  targetValue: number;
  statKey: keyof UserStats;
  rewardCoins: number;
  rewardXp: number;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  url: string;
  duration: number;
}

export interface MusicState {
  trackId: string | null;
  isPlaying: boolean;
  startTime: number; // Date.now() when started
  pausedAt?: number; // Offset in seconds
}

export interface User {
  id: string;
  username: string;
  discriminator: string;
  avatarUrl?: string;
  status: UserStatus;
  lastActiveAt: string; // ISO String
  color?: string;
  settings?: UserSettings;
  friends: Friend[];
  pendingServerInvitations?: ServerInvitation[];
  // Economy & Cosmetics
  coins: number;
  inventory: string[]; // Array of ShopItem IDs
  activeFrameId?: string;
  activeBannerId?: string;
  activeBadgeIds?: string[]; // Array of active badge IDs
  lastDailyClaim?: string; // ISO String
  // Progression System
  level: number;
  xp: number;
  badges: Badge[];
  // Statistics
  stats: UserStats;
  // Achievements
  unlockedAchievementIds: string[];
  // Developer Privileges
  isDeveloper?: boolean;
}

export interface MessageReaction {
  emoji: string;
  userIds: string[];
}

export type MessageAttachment = {
  url: string;
  name?: string;
  mime?: string;
  size?: number;
  kind?: 'image' | 'file';
};

export interface Message {
  id: string;
  channelId: string;
  content: string;
  authorId: string;
  createdAt: string;
  updatedAt?: string;
  attachments?: Array<string | MessageAttachment>;
  replyToId?: string | null;
  editedAt?: number | null;
  editHistory?: Array<{ content: string; editedAt: number }>;
  deletedAt?: number | null;
  deletedBy?: string | null;
  reactions?: Record<string, string[]> | MessageReaction[];
  pinned?: boolean;
  pinnedAt?: number | null;
}

export type NewsPost = {
  id: string;
  title: string;
  body: string;
  images: string[];
  authorId: string;
  authorName: string;
  createdAt: number;
  updatedAt?: number;
  pinned?: boolean;
  published?: boolean;
};

export interface Channel {
  id: string;
  serverId: string | 'dm';
  name: string;
  type: ChannelType;
  participants?: User[]; // For voice or DMs
  musicState?: MusicState;
}

export interface Server {
  id: string;
  name: string;
  iconUrl?: string;
  ownerId: string;
  channels: Channel[];
  inviteCode?: string;
  memberIds: string[];
}

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export interface PeerState {
  socketId: string;
  user: User;
  stream?: MediaStream;
  isMuted: boolean;
  isSpeaking: boolean;
  isVideoEnabled: boolean;
}
