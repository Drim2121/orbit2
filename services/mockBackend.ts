
import { Channel, ChannelType, Message, MessageAttachment, Server, User, UserStatus, UserSettings, Friend, ServerInvitation, MessageReaction, ShopItem, Badge, UserStats, Achievement, ShopCategory, ShopCollection, ShopStateItem, Track, MusicState, NewsPost } from "../types";

const generateId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

const generateInviteCode = () => Math.random().toString(36).substring(2, 8).toUpperCase();

const SETTINGS_KEYS = [
  'nickname', 'microphoneId', 'audioOutputId', 'pushToTalkKey', 
  'toggleMuteKey', 'theme', 'language', 'autoSensitivity', 
  'sensitivityThreshold', 'soundEnabled', 'noiseSuppression', 'voiceVolumes'
];

export interface ShopOffer {
  itemId: string;
  multiplier: number;
  startsAt: number;
  endsAt: number;
}

export interface OfferHistoryEntry extends ShopOffer {}

export const INITIAL_SHOP_ITEMS: ShopItem[] = [
  // Frames
  { id: 'f1', name: 'Neon Pulse', price: 1000, type: 'FRAME', value: 'inset 0 0 0 3px #6366F1, 0 0 10px #6366F1', rarity: 'RARE' },
  { id: 'f2', name: 'Golden Royalty', price: 5000, type: 'FRAME', value: 'inset 0 0 0 3px #FBBF24, 0 0 15px #FBBF24', rarity: 'EPIC' },
  { id: 'f3', name: 'Void Walker', price: 15000, type: 'FRAME', value: 'inset 0 0 0 3px #A855F7, 0 0 20px #A855F7, 0 0 30px #000', rarity: 'LEGENDARY' },
  { id: 'f5', name: 'Hyperdrive', price: 50000, type: 'FRAME', value: '', rarity: 'LEGENDARY', isAnimated: true, animationClass: 'anim-rainbow' },
  { id: 'f6', name: 'Supernova', price: 30000, type: 'FRAME', value: '', rarity: 'EPIC', isAnimated: true, animationClass: 'anim-pulse-red' },
  { id: 'f7', name: 'Blood Moon', price: 8000, type: 'FRAME', value: 'inset 0 0 0 3px #EF4444, 0 0 20px #7F1D1D', rarity: 'RARE' },
  { id: 'f9', name: 'Emerald Flare', price: 12000, type: 'FRAME', value: 'inset 0 0 0 4px #10B981, 0 0 25px #064E3B', rarity: 'EPIC' },
  { id: 'f10', name: 'Glitch Overlay', price: 25000, type: 'FRAME', value: 'inset 0 0 0 3px #F472B6, 0 0 15px #BE185D', rarity: 'LEGENDARY', isAnimated: true, animationClass: 'anim-pulse-red' },
  { id: 'f11', name: 'Frozen Soul', price: 9000, type: 'FRAME', value: 'inset 0 0 0 3px #E0F2FE, 0 0 20px #7DD3FC', rarity: 'RARE' },
  { id: 'f12', name: 'Plasma Core', price: 18000, type: 'FRAME', value: 'inset 0 0 0 4px #FB7185, 0 0 30px #E11D48', rarity: 'EPIC' },
  { id: 'f13', name: 'Stardust', price: 3500, type: 'FRAME', value: 'inset 0 0 0 2px #FFFFFF, 0 0 10px #E5E7EB', rarity: 'COMMON' },
  { id: 'f15', name: 'Solaris', price: 40000, type: 'FRAME', value: 'inset 0 0 0 5px #F59E0B, 0 0 40px #D97706', rarity: 'LEGENDARY' },

  // Banners
  { id: 'b1', name: 'Cosmic Nebula', price: 2000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1464802686167-b939a6910659?q=80&w=1000&auto=format&fit=crop', rarity: 'RARE' },
  { id: 'b2', name: 'Cyber City', price: 3000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?q=80&w=1000&auto=format&fit=crop', rarity: 'RARE' },
  { id: 'b3', name: 'Abstract Flow', price: 8000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1557683316-973673baf926?q=80&w=1000&auto=format&fit=crop', rarity: 'EPIC' },
  { id: 'b4', name: 'Event Horizon', price: 25000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?q=80&w=1000&auto=format&fit=crop', rarity: 'LEGENDARY' },
  { id: 'b5', name: 'Neural Network', price: 60000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?q=80&w=1000&auto=format&fit=crop', rarity: 'LEGENDARY', isAnimated: true, animationClass: 'anim-banner-slide' },
  { id: 'b6', name: 'Synthwave Night', price: 5000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1614850523296-d8c1af93d400?q=80&w=1000&auto=format&fit=crop', rarity: 'RARE' },
  { id: 'b7', name: 'Crystal Cave', price: 7500, type: 'BANNER', value: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=1000&auto=format&fit=crop', rarity: 'RARE' },
  { id: 'b8', name: 'Future Tech', price: 12000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=2072&auto=format&fit=crop', rarity: 'EPIC' },
  { id: 'b9', name: 'Lofi Sunset', price: 4000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?q=80&w=1000&auto=format&fit=crop', rarity: 'COMMON' },
  { id: 'b10', name: 'Hologram Grid', price: 18000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1531297484001-80022131f5a1?q=80&w=1000&auto=format&fit=crop', rarity: 'EPIC', isAnimated: true, animationClass: 'anim-banner-slide' },
  { id: 'b11', name: 'Tokyo Neon', price: 9000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?q=80&w=1000&auto=format&fit=crop', rarity: 'RARE' },
  { id: 'b13', name: 'Minimalist Peak', price: 1500, type: 'BANNER', value: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?q=80&w=1000&auto=format&fit=crop', rarity: 'COMMON' },
  { id: 'b15', name: 'Cyberpunk Alley', price: 11000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1605810230434-7631ac76ec81?q=80&w=1000&auto=format&fit=crop', rarity: 'EPIC' },
  { id: 'b16', name: 'Floating Islands', price: 20000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1501854140801-50d01698950b?q=80&w=1000&auto=format&fit=crop', rarity: 'LEGENDARY' },
];

export const MOCK_TRACKS: Track[] = [
  { id: 't1', title: 'Lofi Study Beats', artist: 'Orbit Bot', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', duration: 372 },
  { id: 't2', title: 'Cyberpunk Phonk', artist: 'Orbit Bot', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3', duration: 425 },
  { id: 't3', title: 'Deep Space Ambience', artist: 'Orbit Bot', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3', duration: 310 },
  { id: 't4', title: 'Night Ride', artist: 'Orbit Bot', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-10.mp3', duration: 520 },
];

export const ACHIEVEMENTS: Achievement[] = [
  // Messaging
  { id: 'msg10', title: '', description: '', icon: '✉️', targetValue: 10, statKey: 'messagesSent', rewardCoins: 100, rewardXp: 50 },
  { id: 'msg100', title: '', description: '', icon: '💬', targetValue: 100, statKey: 'messagesSent', rewardCoins: 500, rewardXp: 200 },
  { id: 'msg500', title: '', description: '', icon: '🗣️', targetValue: 500, statKey: 'messagesSent', rewardCoins: 2000, rewardXp: 800 },
  { id: 'msg1000', title: '', description: '', icon: '🏛️', targetValue: 1000, statKey: 'messagesSent', rewardCoins: 5000, rewardXp: 1500 },
  { id: 'msg5000', title: '', description: '', icon: '🖋️', targetValue: 5000, statKey: 'messagesSent', rewardCoins: 25000, rewardXp: 5000 },
  { id: 'msg10k', title: '', description: '', icon: '📜', targetValue: 10000, statKey: 'messagesSent', rewardCoins: 60000, rewardXp: 12000 },
  
  // Time Online
  { id: 'time60', title: '', description: '', icon: '🏙️', targetValue: 3600, statKey: 'totalTimeSeconds', rewardCoins: 200, rewardXp: 100 },
  { id: 'time12h', title: '', description: '', icon: '🌅', targetValue: 43200, statKey: 'totalTimeSeconds', rewardCoins: 1500, rewardXp: 750 },
  { id: 'timeDay', title: '', description: '', icon: '⏳', targetValue: 86400, statKey: 'totalTimeSeconds', rewardCoins: 3000, rewardXp: 1500 },
  { id: 'timeWeek', title: '', description: '', icon: '📅', targetValue: 604800, statKey: 'totalTimeSeconds', rewardCoins: 10000, rewardXp: 5000 },
  { id: 'timeMonth', title: '', description: '', icon: '🌓', targetValue: 2592000, statKey: 'totalTimeSeconds', rewardCoins: 50000, rewardXp: 20000 },

  // Voice Chat
  { id: 'voice30', title: '', description: '', icon: '🎤', targetValue: 1800, statKey: 'voiceTimeSeconds', rewardCoins: 300, rewardXp: 150 },
  { id: 'voice120', title: '', description: '', icon: '🎙️', targetValue: 7200, statKey: 'voiceTimeSeconds', rewardCoins: 1000, rewardXp: 500 },
  { id: 'voice5h', title: '', description: '', icon: '🔈', targetValue: 18000, statKey: 'voiceTimeSeconds', rewardCoins: 4000, rewardXp: 2000 },
  { id: 'voice10h', title: '', description: '', icon: '🗣️', targetValue: 36000, statKey: 'voiceTimeSeconds', rewardCoins: 15000, rewardXp: 7500 },
  { id: 'voice25h', title: '', description: '', icon: '🛸', targetValue: 90000, statKey: 'voiceTimeSeconds', rewardCoins: 35000, rewardXp: 15000 },
  { id: 'voice50h', title: '', description: '', icon: '📻', targetValue: 180000, statKey: 'voiceTimeSeconds', rewardCoins: 75000, rewardXp: 30000 },
  { id: 'voice100h', title: '', description: '', icon: '♾️', targetValue: 360000, statKey: 'voiceTimeSeconds', rewardCoins: 200000, rewardXp: 100000 },

  // Social
  { id: 'social3', title: '', description: '', icon: '🤝', targetValue: 3, statKey: 'friendsCount' as any, rewardCoins: 500, rewardXp: 250 },
  { id: 'social10', title: '', description: '', icon: '👯', targetValue: 10, statKey: 'friendsCount' as any, rewardCoins: 2000, rewardXp: 1000 },
  { id: 'social25', title: '', description: '', icon: '🏰', targetValue: 25, statKey: 'friendsCount' as any, rewardCoins: 10000, rewardXp: 5000 },
  { id: 'social50', title: '', description: '', icon: '🌍', targetValue: 50, statKey: 'friendsCount' as any, rewardCoins: 30000, rewardXp: 15000 },

  // Economy
  { id: 'rich5k', title: '', description: '', icon: '💰', targetValue: 5000, statKey: 'coins' as any, rewardCoins: 100, rewardXp: 100 },
  { id: 'rich20k', title: '', description: '', icon: '🏦', targetValue: 20000, statKey: 'coins' as any, rewardCoins: 1000, rewardXp: 500 },
  { id: 'rich100k', title: '', description: '', icon: '💎', targetValue: 100000, statKey: 'coins' as any, rewardCoins: 5000, rewardXp: 2500 },
  { id: 'rich500k', title: '', description: '', icon: '🔱', targetValue: 500000, statKey: 'coins' as any, rewardCoins: 25000, rewardXp: 10000 },

  // Shopping
  { id: 'shop3', title: '', description: '', icon: '🛍️', targetValue: 3, statKey: 'inventoryCount' as any, rewardCoins: 300, rewardXp: 150 },
  { id: 'shop10', title: '', description: '', icon: '🎩', targetValue: 10, statKey: 'inventoryCount' as any, rewardCoins: 1500, rewardXp: 750 },
  { id: 'shop25', title: '', description: '', icon: '👑', targetValue: 25, statKey: 'inventoryCount' as any, rewardCoins: 10000, rewardXp: 5000 },
  { id: 'shop50', title: '', description: '', icon: '🏛️', targetValue: 50, statKey: 'inventoryCount' as any, rewardCoins: 50000, rewardXp: 20000 },

  // Leveling
  { id: 'lvl5', title: '', description: '', icon: '⭐', targetValue: 5, statKey: 'level' as any, rewardCoins: 500, rewardXp: 0 },
  { id: 'lvl10', title: '', description: '', icon: '🌟', targetValue: 10, statKey: 'level' as any, rewardCoins: 2000, rewardXp: 0 },
  { id: 'lvl25', title: '', description: '', icon: '🚀', targetValue: 25, statKey: 'level' as any, rewardCoins: 10000, rewardXp: 0 },
  { id: 'lvl50', title: '', description: '', icon: '🎖️', targetValue: 50, statKey: 'level' as any, rewardCoins: 25000, rewardXp: 0 },
  { id: 'lvl75', title: '', description: '', icon: '🔥', targetValue: 75, statKey: 'level' as any, rewardCoins: 50000, rewardXp: 0 },
  { id: 'lvl100', title: '', description: '', icon: '👑', targetValue: 100, statKey: 'level' as any, rewardCoins: 100000, rewardXp: 0 },
];

interface StoredUser extends Omit<User, 'friends'> {
  friends: { id: string, targetId: string, status: string }[];
  pendingServerInvitations: ServerInvitation[];
  dmChannelIds: string[];
  password?: string; // Stored password for authentication
}

class MockBackendService {
  private users: StoredUser[] = [];
  private servers: Server[] = [];
  private dmChannels: Channel[] = [];
  private messages: Record<string, Message[]> = {};
  private newsPosts: NewsPost[] = [];
  private feedbackItems: any[] = [];
  private listeners: Record<string, Function[]> = {};
  private voiceStates: Record<string, string[]> = {};
  private voiceSessionStarts: Record<string, number> = {}; 
  private voiceMusicStates: Record<string, MusicState> = {}; 
  private voiceSpeakingStates: Record<string, boolean> = {};

  private currentShopOffers: ShopOffer[] = [];
  private shopOfferHistory: OfferHistoryEntry[] = [];
  
  private customShopItems: ShopItem[] = [];
  private initialItemOverrides: Record<string, Partial<ShopItem>> = {};
  private shopCategories: ShopCategory[] = [];

  private started = false;

  constructor() {
    this.load();
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.maintainOffers();
    this.setupPresence();
    this.setupCrossTabSync();
  }

  private setupCrossTabSync() {
    window.addEventListener('storage', (e) => {
      if (e.key?.startsWith('orbit_')) {
        this.load();
        this.emit('serversUpdated', this.servers);
        this.emit('shopUpdated', this.getAllShopItems(true));
        this.emit('categoriesUpdated', this.shopCategories);
        this.emit('newsUpdated', null);
      }
    });
  }

  getShopCategories(): ShopCategory[] { return this.shopCategories; }

  getShopState(): { collections: ShopCollection[]; items: ShopStateItem[] } {
    const collections: ShopCollection[] = this.shopCategories.map((cat, index) => ({
      id: cat.id,
      name: cat.name,
      order: typeof cat.order === 'number' ? cat.order : index,
      archived: Boolean(cat.isArchived),
      parentId: cat.parentId ?? null,
      color: cat.color
    }));

    const items = this.getAllShopItems(true).map((item, index) => ({
      id: item.id,
      type: item.type === 'BANNER' ? 'banner' : 'frame',
      title: item.name,
      imageUrl: item.value,
      price: item.price,
      collectionId: item.categoryId || null,
      order: typeof item.order === 'number' ? item.order : index,
      archived: Boolean(item.isArchived),
      createdAt: item.createdAt || new Date().toISOString(),
      ownerId: item.ownerId,
      custom: Boolean(item.custom),
      rarity: item.rarity,
      isAnimated: item.isAnimated,
      animationClass: item.animationClass,
      zoom: item.zoom,
      positionX: item.positionX,
      positionY: item.positionY
    }));

    return { collections, items };
  }

  async createShopCollection(payload: { name: string; parentId?: string | null; order?: number; color?: string }): Promise<ShopCollection> {
    const category = await this.addShopCategory(payload.name, payload.color);
    if (typeof payload.order === 'number') category.order = payload.order;
    category.parentId = payload.parentId ?? null;
    this.save();
    return {
      id: category.id,
      name: category.name,
      order: typeof category.order === 'number' ? category.order : this.shopCategories.length - 1,
      archived: Boolean(category.isArchived),
      parentId: category.parentId ?? null,
      color: category.color
    };
  }

  async updateShopCollection(id: string, data: Partial<ShopCollection>): Promise<ShopCollection | null> {
    const category = this.shopCategories.find((c) => c.id === id);
    if (!category) return null;
    if (typeof data.name === 'string') category.name = data.name;
    if (typeof data.archived === 'boolean') category.isArchived = data.archived;
    if (typeof data.order === 'number') category.order = data.order;
    if (typeof data.parentId !== 'undefined') category.parentId = data.parentId ?? null;
    if (typeof data.color === 'string') category.color = data.color;
    this.save();
    this.emit('categoriesUpdated', this.shopCategories);
    this.emit('shopUpdated', this.getAllShopItems(true));
    return {
      id: category.id,
      name: category.name,
      order: typeof category.order === 'number' ? category.order : 0,
      archived: Boolean(category.isArchived),
      parentId: category.parentId ?? null,
      color: category.color
    };
  }

  async removeShopCollection(id: string): Promise<void> {
    await this.removeShopCategory(id);
  }

  async createShopItem(payload: {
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
  }): Promise<ShopStateItem> {
    const created = await this.addShopItem({
      name: payload.title,
      price: payload.price,
      type: payload.type === 'banner' ? 'BANNER' : 'FRAME',
      value: payload.imageUrl,
      rarity: payload.rarity || 'RARE',
      isAnimated: payload.isAnimated,
      animationClass: payload.animationClass,
      zoom: payload.zoom,
      positionX: payload.positionX,
      positionY: payload.positionY,
      categoryId: payload.collectionId || undefined,
      custom: payload.custom ?? true,
      createdAt: new Date().toISOString(),
      ownerId: payload.ownerId,
      isArchived: payload.archived,
      order: payload.order
    } as any);

    return {
      id: created.id,
      type: created.type === 'BANNER' ? 'banner' : 'frame',
      title: created.name,
      imageUrl: created.value,
      price: created.price,
      collectionId: created.categoryId || null,
      order: typeof created.order === 'number' ? created.order : 0,
      archived: Boolean(created.isArchived),
      createdAt: created.createdAt || new Date().toISOString(),
      ownerId: created.ownerId,
      custom: Boolean(created.custom),
      rarity: created.rarity,
      isAnimated: created.isAnimated,
      animationClass: created.animationClass,
      zoom: created.zoom,
      positionX: created.positionX,
      positionY: created.positionY
    };
  }

  async updateShopItem(id: string, data: { price?: number; archived?: boolean; collectionId?: string | null; order?: number }): Promise<ShopStateItem | null> {
    const custom = this.customShopItems.find((item) => item.id === id);
    if (custom) {
      if (typeof data.price === 'number') custom.price = data.price;
      if (typeof data.archived === 'boolean') custom.isArchived = data.archived;
      if (typeof data.collectionId !== 'undefined') custom.categoryId = data.collectionId || undefined;
      if (typeof data.order === 'number') custom.order = data.order;
      this.save();
      this.emit('shopUpdated', this.getAllShopItems(true));
      return {
        id: custom.id,
        type: custom.type === 'BANNER' ? 'banner' : 'frame',
        title: custom.name,
        imageUrl: custom.value,
        price: custom.price,
        collectionId: custom.categoryId || null,
        order: custom.order || 0,
        archived: Boolean(custom.isArchived),
        createdAt: custom.createdAt || new Date().toISOString(),
        ownerId: custom.ownerId,
        custom: Boolean(custom.custom),
        rarity: custom.rarity,
        isAnimated: custom.isAnimated,
        animationClass: custom.animationClass,
        zoom: custom.zoom,
        positionX: custom.positionX,
        positionY: custom.positionY
      };
    }

    if (!this.initialItemOverrides[id]) this.initialItemOverrides[id] = {};
    const override = this.initialItemOverrides[id];
    if (typeof data.price === 'number') override.price = data.price;
    if (typeof data.archived === 'boolean') override.isArchived = data.archived;
    if (typeof data.collectionId !== 'undefined') override.categoryId = data.collectionId || undefined;
    if (typeof data.order === 'number') override.order = data.order;
    this.save();
    this.emit('shopUpdated', this.getAllShopItems(true));

    const base = this.getShopItemById(id);
    if (!base) return null;
    return {
      id: base.id,
      type: base.type === 'BANNER' ? 'banner' : 'frame',
      title: base.name,
      imageUrl: base.value,
      price: base.price,
      collectionId: base.categoryId || null,
      order: base.order || 0,
      archived: Boolean(base.isArchived),
      createdAt: base.createdAt || new Date().toISOString(),
      ownerId: base.ownerId,
      custom: Boolean(base.custom),
      rarity: base.rarity,
      isAnimated: base.isAnimated,
      animationClass: base.animationClass,
      zoom: base.zoom,
      positionX: base.positionX,
      positionY: base.positionY
    };
  }

  async addShopCategory(name: string, color?: string): Promise<ShopCategory> {
    const category: ShopCategory = { id: 'cat_' + generateId().substring(0, 8), name, color: color || '#FFFFFF', isArchived: false, order: this.shopCategories.length };
    this.shopCategories.push(category);
    this.save();
    this.emit('categoriesUpdated', this.shopCategories);
    return category;
  }

  async updateShopCategory(id: string, data: Partial<ShopCategory>): Promise<void> {
    const idx = this.shopCategories.findIndex(c => c.id === id);
    if (idx !== -1) {
      this.shopCategories[idx] = { ...this.shopCategories[idx], ...data };
      this.save();
      this.emit('categoriesUpdated', this.shopCategories);
      this.emit('shopUpdated', this.getAllShopItems(true));
    }
  }

  async removeShopCategory(id: string): Promise<void> {
    this.shopCategories = this.shopCategories.filter(c => c.id !== id);
    this.customShopItems.forEach(i => { if (i.categoryId === id) i.categoryId = undefined; });
    Object.keys(this.initialItemOverrides).forEach(key => {
        if (this.initialItemOverrides[key].categoryId === id) this.initialItemOverrides[key].categoryId = undefined;
    });
    this.save();
    this.emit('categoriesUpdated', this.shopCategories);
    this.emit('shopUpdated', this.getAllShopItems(true));
  }

  async moveShopCategory(id: string, direction: 'up' | 'down'): Promise<void> {
    const idx = this.shopCategories.findIndex(c => c.id === id);
    if (idx === -1) return;
    if (direction === 'up' && idx > 0) {
      const temp = this.shopCategories[idx];
      this.shopCategories[idx] = this.shopCategories[idx - 1];
      this.shopCategories[idx - 1] = temp;
    } else if (direction === 'down' && idx < this.shopCategories.length - 1) {
      const temp = this.shopCategories[idx];
      this.shopCategories[idx] = this.shopCategories[idx + 1];
      this.shopCategories[idx + 1] = temp;
    }
    this.save();
    this.emit('categoriesUpdated', this.shopCategories);
  }

  getAllShopItems(includeArchived = false): ShopItem[] {
    const items = INITIAL_SHOP_ITEMS.map(base => {
      const override = this.initialItemOverrides[base.id] || {};
      return { ...base, ...override };
    }).concat(this.customShopItems);

    if (includeArchived) return items;
    return items.filter(i => {
        const cat = this.shopCategories.find(c => c.id === i.categoryId);
        return !i.isArchived && (!cat || !cat.isArchived);
    });
  }

  getShopItemById(id: string): ShopItem | undefined {
    return this.getAllShopItems(true).find(i => i.id === id);
  }

  async getShopItems(): Promise<ShopItem[]> {
    return this.getAllShopItems(true);
  }

  async addShopItem(item: Omit<ShopItem, 'id'>): Promise<ShopItem> {
    const newItem: ShopItem = { ...item, id: 'item_' + generateId().substring(0, 8) };
    this.customShopItems.push(newItem);
    this.save();
    this.emit('shopUpdated', this.getAllShopItems(true));
    return newItem;
  }

  async createCustomBanner(payload: {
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
  }): Promise<ShopItem> {
    const newItem: Omit<ShopItem, 'id'> = {
      name: payload.title,
      price: payload.price,
      type: 'BANNER',
      value: payload.imageUrl,
      rarity: payload.rarity || 'RARE',
      isAnimated: payload.isAnimated,
      animationClass: payload.animationClass,
      zoom: payload.zoom,
      positionX: payload.positionX,
      positionY: payload.positionY,
      categoryId: payload.categoryId,
      custom: true,
      createdAt: new Date().toISOString(),
      ownerId: payload.userId
    };
    return this.addShopItem(newItem);
  }

  async setItemCategory(itemId: string, categoryId: string | undefined): Promise<void> {
    const custom = this.customShopItems.find(i => i.id === itemId);
    if (custom) {
        custom.categoryId = categoryId || undefined;
    } else {
        if (!this.initialItemOverrides[itemId]) this.initialItemOverrides[itemId] = {};
        this.initialItemOverrides[itemId].categoryId = categoryId || undefined;
    }
    this.save();
    this.emit('shopUpdated', this.getAllShopItems(true));
  }

  async toggleArchiveItem(id: string): Promise<void> {
    const custom = this.customShopItems.find(i => i.id === id);
    if (custom) {
        custom.isArchived = !custom.isArchived;
    } else {
        if (!this.initialItemOverrides[id]) this.initialItemOverrides[id] = {};
        this.initialItemOverrides[id].isArchived = !this.initialItemOverrides[id].isArchived;
    }
    this.save();
    this.emit('shopUpdated', this.getAllShopItems(true));
  }

  private setupPresence() {
    setInterval(() => {
        let changed = false;
        this.users.forEach(u => {
            if (u.status === UserStatus.ONLINE) {
                if (!u.stats) u.stats = { totalTimeSeconds: 0, messagesSent: 0, voiceTimeSeconds: 0 };
                u.stats.totalTimeSeconds += 60;
                
                const isInVoice = Object.values(this.voiceStates).some(users => users.includes(u.id));
                if (isInVoice) {
                    u.stats.voiceTimeSeconds += 60;
                    if (u.stats.voiceTimeSeconds > 0 && u.stats.voiceTimeSeconds % 600 === 0) {
                        u.level = (u.level || 1) + 1;
                        u.coins = (u.coins || 0) + (u.level * 50);
                        this.emit('levelUp', { userId: u.id, level: u.level });
                    }
                }
                
                this.checkAchievements(u.id);
                changed = true;
            }
        });
        if (changed) {
            this.save();
            this.emit('serversUpdated', null);
        }
    }, 60000);
  }

  private maintainOffers() {
    setInterval(() => {
        const now = Date.now();
        this.currentShopOffers = this.currentShopOffers.filter(o => o.endsAt > now);
        if (this.currentShopOffers.length < 3) {
            const all = this.getAllShopItems();
            const rand = all[Math.floor(Math.random() * all.length)];
            if (rand && !this.currentShopOffers.find(o => o.itemId === rand.id)) {
                this.currentShopOffers.push({
                    itemId: rand.id,
                    multiplier: 0.5 + Math.random(),
                    startsAt: now,
                    endsAt: now + 3600000
                });
                this.emit('shopOffersUpdated', { offers: this.currentShopOffers, history: this.shopOfferHistory });
            }
        }
    }, 10000);
  }

  getShopOffers() { return { offers: this.currentShopOffers, history: this.shopOfferHistory }; }

  getXpForNextLevel(level: number): number { return Math.floor(level * 100 * Math.pow(1.1, level)); }

  private awardXp(userId: string, amount: number) {
    const user = this.users.find(u => u.id === userId);
    if (!user) return;
    user.xp = (user.xp || 0) + amount;
    user.level = user.level || 1;
    let needed = this.getXpForNextLevel(user.level);
    while (user.xp >= needed) {
      user.xp -= needed;
      user.level++;
      user.coins = (user.coins || 0) + (user.level * 100);
      needed = this.getXpForNextLevel(user.level);
      this.emit('levelUp', { userId: user.id, level: user.level });
    }
  }

  private checkAchievements(userId: string) {
    const user = this.users.find(u => u.id === userId);
    if (!user) return;
    if (!user.unlockedAchievementIds) user.unlockedAchievementIds = [];

    let changed = false;
    ACHIEVEMENTS.forEach(ach => {
      if (user.unlockedAchievementIds.includes(ach.id)) return;

      let currentVal = 0;
      if (ach.statKey === 'friendsCount' as any) {
        currentVal = user.friends.filter(f => f.status === 'ACCEPTED').length;
      } else if (ach.statKey === 'coins' as any) {
        currentVal = user.coins;
      } else if (ach.statKey === 'level' as any) {
        currentVal = user.level;
      } else if (ach.statKey === 'inventoryCount' as any) {
        currentVal = (user.inventory || []).length;
      } else {
        currentVal = user.stats[ach.statKey] || 0;
      }

      if (currentVal >= ach.targetValue) {
        user.unlockedAchievementIds.push(ach.id);
        user.coins = (user.coins || 0) + ach.rewardCoins;
        this.awardXp(userId, ach.rewardXp);
        this.emit('achievementUnlocked', { userId: user.id, achievement: ach });
        changed = true;
      }
    });

    if (changed) {
      this.save();
      this.emit('serversUpdated', null);
    }
  }

  private load() {
    try {
      const u = localStorage.getItem('orbit_users');
      const s = localStorage.getItem('orbit_servers');
      const m = localStorage.getItem('orbit_messages');
      const d = localStorage.getItem('orbit_dms');
      const ci = localStorage.getItem('orbit_custom_items');
      const io = localStorage.getItem('orbit_item_overrides');
      const sc = localStorage.getItem('orbit_shop_cats');
      const vm = localStorage.getItem('orbit_voice_music');
      const news = localStorage.getItem('orbit_news');

      if (u) this.users = JSON.parse(u);
      if (s) this.servers = JSON.parse(s);
      if (m) this.messages = JSON.parse(m);
      if (d) this.dmChannels = JSON.parse(d);
      if (ci) this.customShopItems = JSON.parse(ci);
      if (io) this.initialItemOverrides = JSON.parse(io);
      if (sc) this.shopCategories = JSON.parse(sc);
      if (vm) this.voiceMusicStates = JSON.parse(vm);
      if (news) this.newsPosts = JSON.parse(news);
    } catch (e) { console.error(e); }
  }

  private save() {
    try {
      localStorage.setItem('orbit_users', JSON.stringify(this.users));
      localStorage.setItem('orbit_servers', JSON.stringify(this.servers));
      localStorage.setItem('orbit_messages', JSON.stringify(this.messages));
      localStorage.setItem('orbit_dms', JSON.stringify(this.dmChannels));
      localStorage.setItem('orbit_custom_items', JSON.stringify(this.customShopItems));
      localStorage.setItem('orbit_item_overrides', JSON.stringify(this.initialItemOverrides));
      localStorage.setItem('orbit_shop_cats', JSON.stringify(this.shopCategories));
      localStorage.setItem('orbit_voice_music', JSON.stringify(this.voiceMusicStates));
      localStorage.setItem('orbit_news', JSON.stringify(this.newsPosts));
    } catch (e) { console.error(e); }
  }

  private isDevUser(userId?: string) {
    if (!userId) return false;
    const user = this.users.find((u) => u.id === userId);
    return Boolean(user?.isDeveloper);
  }

  private populateUser(su: StoredUser): User {
    const friends: Friend[] = (su.friends || []).map(f => {
        const target = this.users.find(u => u.id === f.targetId);
        return { 
            id: f.id, 
            status: f.status as any, 
            user: target ? { ...target, friends: [] } as any : null 
        };
    }).filter(f => f.user !== null);
    
    return {
        ...su,
        friends,
        coins: su.coins ?? 1000,
        inventory: su.inventory ?? [],
        level: su.level || 1,
        xp: su.xp || 0,
        badges: su.badges || [],
        stats: su.stats || { totalTimeSeconds: 0, messagesSent: 0, voiceTimeSeconds: 0 },
        unlockedAchievementIds: su.unlockedAchievementIds || [],
        pendingServerInvitations: su.pendingServerInvitations || []
    } as User;
  }

  async login(username: string, password?: string): Promise<User> {
    let su = this.users.find(u => u.username.toLowerCase() === username.toLowerCase());
    if (su) {
      if (password && su.password && su.password !== password) {
        throw new Error("INVALID_PASSWORD");
      }
      su.status = UserStatus.ONLINE;
      this.save();
      this.checkAchievements(su.id);
      return this.populateUser(su);
    }
    throw new Error("USER_NOT_FOUND");
  }

  async sessionResume(uid: string): Promise<User | null> {
    const su = this.users.find(u => u.id === uid);
    if (su) {
        su.status = UserStatus.ONLINE;
        this.save();
        return this.populateUser(su);
    }
    return null;
  }

  async register(username: string, password?: string): Promise<User> {
    let su = this.users.find(u => u.username.toLowerCase() === username.toLowerCase());
    if (su) {
      throw new Error("USER_EXISTS");
    }
    
    su = {
        id: generateId(), 
        username, 
        password: password || '',
        discriminator: Math.floor(1000 + Math.random() * 9000).toString(), 
        status: UserStatus.ONLINE, 
        lastActiveAt: new Date().toISOString(), 
        friends: [], 
        pendingServerInvitations: [], 
        avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(username)}&background=random&color=fff&size=256`,
        dmChannelIds: [], 
        coins: 1000, 
        inventory: [], 
        level: 1, 
        xp: 0, 
        badges: [],
        stats: { totalTimeSeconds: 0, messagesSent: 0, voiceTimeSeconds: 0 }, 
        unlockedAchievementIds: [],
        isDeveloper: false,
        settings: { 
            nickname: username, theme: 'dark', language: 'ru', soundEnabled: true,
            microphoneId: 'default', audioOutputId: 'default', pushToTalkKey: 'v', toggleMuteKey: 'm',
            autoSensitivity: true, sensitivityThreshold: 40, noiseSuppression: true, voiceVolumes: {}
        }
    } as any;
    
    this.users.push(su!);
    this.save();
    this.checkAchievements(su!.id);
    return this.populateUser(su!);
  }

  async logout(userId: string) {
      const u = this.users.find(x => x.id === userId);
      if (u) u.status = UserStatus.OFFLINE;
      this.save();
  }

  async claimDailyCoins(userId: string): Promise<User> {
    const su = this.users.find(u => u.id === userId);
    if (!su) throw new Error("Not found");
    su.coins = (su.coins || 0) + 500;
    su.lastDailyClaim = new Date().toISOString();
    this.save();
    return this.populateUser(su);
  }

  async buyItem(userId: string, itemId: string): Promise<User> {
    const su = this.users.find(u => u.id === userId);
    const item = this.getShopItemById(itemId);
    if (!su || !item) throw new Error("Error");
    if (su.coins < item.price) throw new Error("No coins");
    su.coins -= item.price;
    if (!su.inventory) su.inventory = [];
    su.inventory.push(itemId);
    this.save();
    this.checkAchievements(userId); 
    return this.populateUser(su);
  }

  async equipItem(userId: string, itemId: string | undefined, type: string) {
      const su = this.users.find(u => u.id === userId);
      if (!su) return;
      if (type === 'FRAME') su.activeFrameId = itemId;
      else su.activeBannerId = itemId;
      this.save();
      return this.populateUser(su);
  }

  async sendMessage(channelId: string, authorId: string, content: string, attachments?: Array<string | MessageAttachment>, replyToId?: string) {
      const msg: Message = {
        id: generateId(),
        channelId,
        authorId,
        content,
        attachments,
        replyToId,
        reactions: {},
        editHistory: [],
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
        pinned: false,
        pinnedAt: null,
        createdAt: new Date().toISOString()
      };
      if (!this.messages[channelId]) this.messages[channelId] = [];
      this.messages[channelId].push(msg);
      
      const su = this.users.find(u => u.id === authorId);
      if (su) {
          if (!su.stats) su.stats = { totalTimeSeconds: 0, messagesSent: 0, voiceTimeSeconds: 0 };
          su.stats.messagesSent++;
          this.awardXp(authorId, 10);
          this.checkAchievements(authorId);
      }
      
      this.save();
      this.emit(`message:${channelId}`, msg);
      this.emit(`messagesChanged:${channelId}`, this.messages[channelId]);
      return msg;
  }

  async updateMessage(channelId: string, msgId: string, content: string, userId?: string) {
      const m = (this.messages[channelId] || []).find(x => x.id === msgId);
      if (!m) return;
      if (m.authorId !== userId && !this.isDevUser(userId)) throw new Error("FORBIDDEN");
      if (content !== undefined && content !== m.content) {
        m.editHistory = Array.isArray(m.editHistory) ? m.editHistory : [];
        m.editHistory.push({ content: m.content || '', editedAt: Date.now() });
        m.content = content;
        m.editedAt = Date.now();
      }
      this.save();
      this.emit(`messageUpdated:${channelId}`, m);
      this.emit(`messagesChanged:${channelId}`, this.messages[channelId]);
  }

  async deleteMessage(channelId: string, msgId: string, userId?: string) {
      const m = (this.messages[channelId] || []).find(x => x.id === msgId);
      if (!m) return;
      if (m.authorId !== userId && !this.isDevUser(userId)) throw new Error("FORBIDDEN");
      m.content = '';
      m.attachments = [];
      m.deletedAt = Date.now();
      m.deletedBy = userId || null;
      this.save();
      this.emit(`messageDeleted:${channelId}`, { messageId: msgId, deletedAt: m.deletedAt, deletedBy: m.deletedBy });
      this.emit(`messagesChanged:${channelId}`, this.messages[channelId]);
  }

  async toggleReaction(channelId: string, msgId: string, userId: string, emoji: string) {
      const m = (this.messages[channelId] || []).find(x => x.id === msgId);
      if (!m) return;
      const reactions = (m.reactions && !Array.isArray(m.reactions)) ? m.reactions : {};
      if (!reactions[emoji]) reactions[emoji] = [];
      if (reactions[emoji].includes(userId)) {
        reactions[emoji] = reactions[emoji].filter(x => x !== userId);
        if (reactions[emoji].length === 0) delete reactions[emoji];
      } else {
        reactions[emoji].push(userId);
      }
      m.reactions = reactions;
      this.save();
      this.emit(`messageReaction:${channelId}`, { messageId: msgId, reactions: m.reactions });
      this.emit(`messagesChanged:${channelId}`, this.messages[channelId]);
  }

  async getMessages(cid: string, opts?: { limit?: number; before?: string | number | null }) {
    const list = (this.messages[cid] || []).slice();
    if (!opts?.limit && !opts?.before) {
      return { messages: list, nextCursor: null };
    }
    const limit = Math.max(1, Math.min(200, opts?.limit || 50));
    let beforeCreatedAt: number | null = null;
    let beforeId: string | null = null;
    if (typeof opts?.before === 'string' && opts.before.includes(':')) {
      const [createdAtRaw, id] = opts.before.split(':');
      const createdAt = Number(createdAtRaw);
      if (Number.isFinite(createdAt) && id) {
        beforeCreatedAt = createdAt;
        beforeId = id;
      }
    } else if (opts?.before && Number.isFinite(Number(opts.before))) {
      beforeCreatedAt = Number(opts.before);
    }
    const filtered = beforeCreatedAt
      ? list.filter((m) => {
          const createdAt = new Date(m.createdAt).getTime();
          if (createdAt < beforeCreatedAt) return true;
          if (createdAt === beforeCreatedAt && beforeId) return m.id < beforeId;
          return false;
        })
      : list;
    const slice = filtered.slice(-limit);
    const nextCursor = slice.length
      ? `${Math.min(...slice.map((m) => new Date(m.createdAt).getTime()))}:${slice[0]?.id || ''}`
      : null;
    return { messages: slice, nextCursor };
  }
  async getMessagesAround(cid: string, messageId: string, limit = 30) {
      const list = this.messages[cid] || [];
      const index = list.findIndex(x => x.id === messageId);
      if (index === -1) throw new Error("MESSAGE_NOT_FOUND");
      const half = Math.floor(limit / 2);
      const before = list.slice(Math.max(0, index - half), index);
      const after = list.slice(index + 1, index + 1 + half);
      return { before, target: list[index], after };
  }
  async searchChannelMessages(cid: string, q: string, limit = 50) {
      const needle = (q || '').toLowerCase();
      if (!needle) return [];
      return (this.messages[cid] || []).filter(m => !m.deletedAt && (m.content || '').toLowerCase().includes(needle)).slice(0, limit);
  }
  async searchMessagesGlobal(userId: string, q: string, limit = 100) {
      const needle = (q || '').toLowerCase();
      if (!needle) return [];
      const serverIds = this.servers.filter(s => s.memberIds.includes(userId)).map(s => s.id);
      const channelIds = this.servers.filter(s => serverIds.includes(s.id)).flatMap(s => s.channels.map(c => c.id));
      const results: any[] = [];
      for (const cid of channelIds) {
        for (const msg of (this.messages[cid] || [])) {
          if (msg.deletedAt) continue;
          if ((msg.content || '').toLowerCase().includes(needle)) {
            const server = this.servers.find(s => s.channels.some(c => c.id === cid));
            const channel = server?.channels.find(c => c.id === cid);
            results.push({
              message: msg,
              channelId: cid,
              channelName: channel?.name || cid,
              serverId: server?.id || null,
              serverName: server?.name || null
            });
            if (results.length >= limit) break;
          }
        }
        if (results.length >= limit) break;
      }
      return results;
  }
  async getChannelPins(cid: string) {
      const list = this.messages[cid] || [];
      return list.filter(m => m.pinned || m.pinnedAt).sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  }
  async setChannelPin(cid: string, messageId: string, pinned: boolean, userId?: string) {
      const list = this.messages[cid] || [];
      const msg = list.find(m => m.id === messageId);
      if (!msg) throw new Error("MESSAGE_NOT_FOUND");
      if (msg.authorId !== userId && !this.isDevUser(userId)) throw new Error("FORBIDDEN");
      msg.pinned = pinned;
      msg.pinnedAt = pinned ? Date.now() : null;
      this.save();
      this.emit(`pinsUpdated:${cid}`, { channelId: cid });
      this.emit(`messagesChanged:${cid}`, list);
      return msg;
  }
  async getNewsPosts() { return [...this.newsPosts]; }
  async createNewsPost(payload: { title: string; body: string; images: string[]; pinned?: boolean; published?: boolean; userId?: string; authorId?: string }) {
      const authorId = payload.userId || payload.authorId;
      if (!this.isDevUser(authorId)) throw new Error("DEV_ONLY");
      const author = this.users.find(u => u.id === authorId);
      const post: NewsPost = {
        id: generateId(),
        title: payload.title,
        body: payload.body || '',
        images: Array.isArray(payload.images) ? payload.images.slice(0, 10) : [],
        authorId: author?.id || authorId || 'dev',
        authorName: author?.username || 'Developer',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        pinned: Boolean(payload.pinned),
        published: payload.published === undefined ? true : Boolean(payload.published)
      };
      this.newsPosts.unshift(post);
      this.save();
      this.emit('newsUpdated', { reason: 'created' });
      return post;
  }
  async updateNewsPost(id: string, payload: Partial<NewsPost> & { userId?: string }) {
      const authorId = payload.userId || payload.authorId;
      if (!this.isDevUser(authorId)) throw new Error("DEV_ONLY");
      const post = this.newsPosts.find(p => p.id === id);
      if (!post) throw new Error("NEWS_NOT_FOUND");
      if (payload.title !== undefined) post.title = String(payload.title);
      if (payload.body !== undefined) post.body = String(payload.body);
      if (payload.images !== undefined) post.images = Array.isArray(payload.images) ? payload.images.slice(0, 10) : post.images;
      if (payload.pinned !== undefined) post.pinned = Boolean(payload.pinned);
      if (payload.published !== undefined) post.published = Boolean(payload.published);
      post.updatedAt = Date.now();
      this.save();
      this.emit('newsUpdated', { reason: 'updated' });
      return post;
  }
  async deleteNewsPost(id: string, userId?: string) {
      if (!this.isDevUser(userId)) throw new Error("DEV_ONLY");
      this.newsPosts = this.newsPosts.filter(p => p.id !== id);
      this.save();
      this.emit('newsUpdated', { reason: 'deleted' });
  }

  async listFeedback(params: { type?: string | null; status?: string | null; q?: string | null; limit?: number; offset?: number; sort?: 'new' | 'old' }) {
      const { type, status, q, limit = 10, offset = 0, sort = 'new' } = params || {};
      let items = [...this.feedbackItems];
      if (type) items = items.filter((i) => i.type === type);
      if (status) items = items.filter((i) => i.status === status);
      if (q) {
          const needle = q.toLowerCase();
          items = items.filter((i) => (i.title || '').toLowerCase().includes(needle) || (i.body || '').toLowerCase().includes(needle));
      }
      items.sort((a, b) => sort === 'old' ? (a.createdAt - b.createdAt) : (b.createdAt - a.createdAt));
      const sliced = items.slice(offset, offset + limit);
      return { items: sliced, total: items.length };
  }

  async createFeedback(payload: { userId: string; type: string; title: string; body: string }) {
      const author = this.users.find((u) => u.id === payload.userId);
      if (!author) throw new Error("UNAUTHORIZED");
      const item = {
          id: generateId(),
          type: payload.type,
          status: 'new',
          title: payload.title,
          body: payload.body,
          authorId: author.id,
          authorName: author.username,
          authorAvatarUrl: author.avatarUrl || null,
          createdAt: Date.now(),
          updatedAt: Date.now()
      };
      this.feedbackItems.unshift(item);
      this.emit('feedbackUpdated', { type: 'created', id: item.id });
      return item;
  }

  async updateFeedbackStatus(id: string, payload: { userId: string; status: string }) {
      if (!this.isDevUser(payload.userId)) throw new Error("DEV_ONLY");
      const item = this.feedbackItems.find((i) => i.id === id);
      if (!item) throw new Error("NOT_FOUND");
      item.status = payload.status;
      item.updatedAt = Date.now();
      this.emit('feedbackUpdated', { type: 'status', id });
      return { ok: true };
  }

  async deleteFeedback(id: string, payload: { userId: string }) {
      if (!this.isDevUser(payload.userId)) throw new Error("DEV_ONLY");
      this.feedbackItems = this.feedbackItems.filter((i) => i.id !== id);
      this.emit('feedbackUpdated', { type: 'deleted', id });
      return { ok: true };
  }

  async addFeedbackComment(id: string, payload: { userId: string; body: string }) {
      const author = this.users.find((u) => u.id === payload.userId);
      if (!author) throw new Error("UNAUTHORIZED");
      this.emit('feedbackUpdated', { type: 'comment', id });
      return {
        id: generateId(),
        feedbackId: id,
        authorId: author.id,
        authorName: author.username,
        authorAvatarUrl: author.avatarUrl || null,
        body: payload.body,
        createdAt: Date.now()
      };
  }

  async deleteFeedbackComment(id: string, commentId: string, payload: { userId: string }) {
      if (!this.isDevUser(payload.userId)) throw new Error("DEV_ONLY");
      this.emit('feedbackUpdated', { type: 'comment:deleted', id, commentId });
      return { ok: true };
  }
  async uploadNewsImages(files: File[]) {
      const toDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const urls = await Promise.all(files.map((file) => toDataUrl(file)));
      return urls;
  }
  async uploadFile(file: File) {
      const toDataUrl = (input: File) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(input);
      });
      const url = await toDataUrl(file);
      return { url, name: file.name, mime: file.type, size: file.size };
  }
  async getUserById(id: string) { const su = this.users.find(u => u.id === id); return su ? this.populateUser(su) : null; }
  async getServers(uid: string) { return this.servers.filter(s => s.memberIds.includes(uid)); }
  async getServerMembers(sid: string) { const s = this.servers.find(x => x.id === sid); return s ? this.users.filter(u => s.memberIds.includes(u.id)).map(u => this.populateUser(u)) : []; }
  
  async createServer(uid: string, name: string) {
      const s: Server = { id: generateId(), name, ownerId: uid, memberIds: [uid], channels: [{ id: generateId(), name: 'general', type: ChannelType.TEXT, serverId: '' }] };
      s.channels[0].serverId = s.id;
      this.servers.push(s); this.save(); this.emit('serversUpdated', null);
      return s;
  }

  async updateServer(sid: string, data: any) {
      const s = this.servers.find(x => x.id === sid);
      if (s) { Object.assign(s, data); this.save(); this.emit('serversUpdated', null); }
  }

  async deleteServer(sid: string, uid: string) {
      this.servers = this.servers.filter(x => x.id !== sid || x.ownerId !== uid);
      this.save(); this.emit('serversUpdated', null);
  }

  async leaveServer(sid: string, uid: string) {
      const s = this.servers.find(x => x.id === sid);
      if (!s) throw new Error('SERVER_NOT_FOUND');
      if (s.ownerId === uid) throw new Error('OWNER_CANNOT_LEAVE');
      s.memberIds = s.memberIds.filter(id => id !== uid);
      this.save(); this.emit('serversUpdated', null);
  }

  async createChannel(sid: string, name: string, type: ChannelType) {
      const s = this.servers.find(x => x.id === sid);
      if (!s) throw new Error("No server");
      const c: Channel = { id: generateId(), serverId: sid, name, type };
      s.channels.push(c); this.save(); this.emit('serversUpdated', null);
      return c;
  }

  async updateChannel(sid: string, cid: string, name: string) {
      const s = this.servers.find(x => x.id === sid);
      if (!s) return;
      const ch = s.channels.find(x => x.id === cid);
      if (ch) { ch.name = name; this.save(); this.emit('serversUpdated', null); }
  }

  async deleteChannel(sid: string, cid: string) {
      const s = this.servers.find(x => x.id === sid);
      if (!s) return;
      s.channels = s.channels.filter(x => x.id !== cid);
      this.save(); this.emit('serversUpdated', null);
  }

  async joinVoiceChannel(cid: string, uid: string) {
      this.leaveVoiceChannel(uid);
      if (!this.voiceStates[cid]) this.voiceStates[cid] = [];
      this.voiceStates[cid].push(uid);
      if (!this.voiceSessionStarts[cid]) this.voiceSessionStarts[cid] = Date.now();
      
      const su = this.users.find(u => u.id === uid);
      if (su) {
          if (!su.stats) su.stats = { totalTimeSeconds: 0, messagesSent: 0, voiceTimeSeconds: 0 };
          this.checkAchievements(uid);
      }
      
      this.save(); this.emit('serversUpdated', null);
  }

  leaveVoiceChannel(uid: string) {
      Object.keys(this.voiceStates).forEach(cid => {
          this.voiceStates[cid] = this.voiceStates[cid].filter(x => x !== uid);
          if (this.voiceStates[cid].length === 0) { delete this.voiceStates[cid]; delete this.voiceSessionStarts[cid]; }
      });
      this.save(); this.emit('serversUpdated', null);
  }

  getVoiceParticipants(cid: string) { return (this.voiceStates[cid] || []).map(id => this.users.find(u => u.id === id)).filter(Boolean).map(u => this.populateUser(u!)); }
  getVoiceSessionStart(cid: string) { return this.voiceSessionStarts[cid] || null; }

  // Shared Music Logic
  getVoiceMusicState(cid: string): MusicState {
    return this.voiceMusicStates[cid] || { trackId: null, isPlaying: false, startTime: Date.now() };
  }

  async updateVoiceMusic(cid: string, state: Partial<MusicState>) {
    const current = this.getVoiceMusicState(cid);
    this.voiceMusicStates[cid] = { ...current, ...state };
    this.save();
    this.emit(`musicUpdated:${cid}`, this.voiceMusicStates[cid]);
    this.emit('serversUpdated', null);
  }

  async addFriend(uid: string, name: string) {
      const su = this.users.find(u => u.id === uid);
      const target = this.users.find(u => u.username.toLowerCase() === name.toLowerCase());
      if (!target || target.id === uid) throw new Error("Fail");
      su?.friends.push({ id: generateId(), targetId: target.id, status: 'OUTGOING_PENDING' });
      target.friends.push({ id: generateId(), targetId: uid, status: 'PENDING' });
      this.save(); this.emit('serversUpdated', null);
  }

  async handleFriendRequest(uid: string, fid: string, accept: boolean) {
      const su = this.users.find(u => u.id === uid);
      const f = su?.friends.find(x => x.id === fid);
      if (!f) return;
      const target = this.users.find(u => u.id === f.targetId);
      if (accept) {
          f.status = 'ACCEPTED';
          const tf = target?.friends.find(x => x.targetId === uid);
          if (tf) tf.status = 'ACCEPTED';
          this.checkAchievements(uid);
          if(target) this.checkAchievements(target.id);
      } else {
          su!.friends = su!.friends.filter(x => x.id !== fid);
          if (target) target.friends = target.friends.filter(x => x.targetId !== uid);
      }
      this.save(); this.emit('serversUpdated', null);
  }

  async removeFriend(uid: string, tid: string) {
      const su = this.users.find(u => u.id === uid);
      const target = this.users.find(u => u.id === tid);
      if (su) su.friends = su.friends.filter(x => x.targetId !== tid);
      if (target) target.friends = target.friends.filter(x => x.targetId !== uid);
      this.save(); this.emit('serversUpdated', null);
  }

  async getDirectMessageChannels(uid: string) { return this.dmChannels.filter(c => c.participants?.some(p => p.id === uid)); }
  async getOrCreateDMChannel(uid: string, tid: string) {
      let c = this.dmChannels.find(x => x.participants?.some(p => p.id === uid) && x.participants?.some(p => p.id === tid));
      if (!c) {
          const u1 = await this.getUserById(uid);
          const u2 = await this.getUserById(tid);
          c = { id: generateId(), serverId: 'dm', name: u2!.username, type: ChannelType.DM, participants: [u1!, u2!] };
          this.dmChannels.push(c); this.save();
      }
      return c;
  }

  async inviteUserToServer(sid: string, tid: string, from: string) {
      const t = this.users.find(u => u.id === tid);
      const s = this.servers.find(x => x.id === sid);
      const f = this.users.find(u => u.id === from);
      if (t && s && f) {
          if (!t.pendingServerInvitations) t.pendingServerInvitations = [];
          t.pendingServerInvitations.push({ id: generateId(), serverId: sid, serverName: s.name, inviterName: f.username });
          this.save(); this.emit('serversUpdated', null);
      }
  }

  async inviteUserByUsername(sid: string, username: string, from: string) {
      const target = this.users.find(u => u.username.toLowerCase() === username.toLowerCase());
      if (!target) throw new Error("USER_NOT_FOUND");
      await this.inviteUserToServer(sid, target.id, from);
  }

  async handleServerInvitation(uid: string, iid: string, accept: boolean) {
      const su = this.users.find(u => u.id === uid);
      const idx = su?.pendingServerInvitations.findIndex(x => x.id === iid);
      if (su && idx !== undefined && idx !== -1) {
          const inv = su.pendingServerInvitations[idx];
          if (accept) {
              const s = this.servers.find(x => x.id === inv.serverId);
              if (s) {
                if (!s.memberIds.includes(uid)) s.memberIds.push(uid);
              }
          }
          su.pendingServerInvitations.splice(idx, 1);
          this.save(); this.emit('serversUpdated', null);
      }
  }

  async updateUser(uid: string, data: any) {
      const su = this.users.find(u => u.id === uid);
      if (su) {
          Object.keys(data).forEach(k => {
              if (SETTINGS_KEYS.includes(k)) (su.settings as any)[k] = data[k];
              else (su as any)[k] = data[k];
          });
          this.save();
          this.emit('serversUpdated', null);
          return this.populateUser(su);
      }
      throw new Error("No user");
  }

  async toggleBadge(userId: string, badgeId: string): Promise<User> {
    const su = this.users.find(u => u.id === userId);
    if (!su) throw new Error("No user");
    if (!su.activeBadgeIds) su.activeBadgeIds = [];
    if (su.activeBadgeIds.includes(badgeId)) {
        su.activeBadgeIds = su.activeBadgeIds.filter(x => x !== badgeId);
    } else {
        su.activeBadgeIds.push(badgeId);
    }
    this.save();
    this.emit('serversUpdated', null);
    return this.populateUser(su);
  }

  async getDevStatsNow() {
    return { onlineNow: 0, onlineByServer: {}, onlineByChannel: {}, voiceNow: {}, totalVoiceNow: 0 };
  }

  async getDevStatsDaily() {
    return { daily: [], channels: [] };
  }

  async getDevStatsSummary() {
    return { today: null, last7: null, last30: null };
  }

  async getDevStatsSessionsDaily() {
    return { daily: [] };
  }

  async getDevStatsRegistrationsDaily() {
    return { daily: [] };
  }

  async getDevStatsOnline() {
    return { now: Date.now(), count: 0, users: [] };
  }

  async getDevStatsEvents() {
    return { events: [] };
  }

  async getDevStatsEventsLive() {
    return { events: [] };
  }

  async getDevStatsMetricsNow() {
    return { metrics: null };
  }

  async getDevStatsMetricsHistory() {
    return { history: [] };
  }

  subscribe(e: string, cb: Function) {
    if (!this.listeners[e]) this.listeners[e] = [];
    this.listeners[e].push(cb);
    return () => { this.listeners[e] = this.listeners[e].filter(x => x !== cb); };
  }
  private emit(e: string, d: any) { if (this.listeners[e]) this.listeners[e].forEach(x => x(d)); }

  setVoiceSpeaking(userId: string, speaking: boolean) {
    if (this.voiceSpeakingStates[userId] === speaking) return;
    this.voiceSpeakingStates[userId] = speaking;
    this.emit('voiceSpeakingUpdated', { userId, speaking });
  }

  getVoiceSpeaking(userId: string) {
    return this.voiceSpeakingStates[userId] || false;
  }
}

export const backend = new MockBackendService();
export const startMockBackend = () => backend.start();
