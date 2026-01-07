import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { Server } from 'socket.io';
import { AccessToken } from 'livekit-server-sdk';
import { createMessageStore } from './messageStore.js';
import { createFeedbackStore } from './feedbackStore.js';
import { checkAndRecordMessage } from './spamGuard.js';

const port = Number(process.env.PORT || 3001);
const clientOriginEnv = process.env.CLIENT_ORIGIN;
const livekitInternalUrl = process.env.LIVEKIT_INTERNAL_URL;
const livekitPublicUrl = process.env.LIVEKIT_PUBLIC_URL;
const livekitApiKey = process.env.LIVEKIT_API_KEY;
const livekitApiSecret = process.env.LIVEKIT_API_SECRET;
const devAdminToken = process.env.DEV_ADMIN_TOKEN || '';
const devStatsEnabled =
  process.env.DEV_STATS_ENABLED === 'true' ||
  (process.env.NODE_ENV !== 'production' && devAdminToken);

if (!clientOriginEnv) {
  console.error('CLIENT_ORIGIN is required');
  process.exit(1);
}

const allowedOrigins = clientOriginEnv
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.get('/health', (_req, res) => res.send('ok'));
app.get('/healthz', async (_req, res) => {
  const messageCount = await messageStore.countMessages();
  let dbFileSize = 0;
  try {
    const stat = await fsp.stat(MESSAGE_DB_FILE);
    dbFileSize = stat.size;
  } catch {}
  return res.json({
    ok: true,
    uptime: process.uptime(),
    version: stateVersion,
    users: users.length,
    servers: servers.length,
    messagesCount: messageCount,
    dbFileSize,
    memory: {
      rss: process.memoryUsage().rss,
      heapUsed: process.memoryUsage().heapUsed
    }
  });
});

app.get('/api/dev/stats/now', requireDevStats, (_req, res) => {
  return res.json(statsStore.getNow());
});

app.get('/api/dev/stats/daily', requireDevStats, async (req, res) => {
  const { from, to } = req.query || {};
  const data = await statsStore.getDaily(
    typeof from === 'string' ? from : undefined,
    typeof to === 'string' ? to : undefined
  );
  return res.json(data);
});

app.get('/api/dev/stats/summary', requireDevStats, async (_req, res) => {
  const data = await statsStore.getSummary();
  return res.json(data);
});

app.get('/api/dev/stats/sessions/daily', requireDevStats, async (req, res) => {
  const { from, to } = req.query || {};
  const data = await statsStore.getSessionsDaily(
    typeof from === 'string' ? from : undefined,
    typeof to === 'string' ? to : undefined
  );
  return res.json({ daily: data });
});

app.get('/api/dev/stats/registrations/daily', requireDevStats, async (req, res) => {
  const { from, to } = req.query || {};
  const data = await statsStore.getRegistrationsDaily(
    typeof from === 'string' ? from : undefined,
    typeof to === 'string' ? to : undefined
  );
  return res.json({ daily: data });
});

app.get('/api/dev/stats/online', requireDevStats, (req, res) => {
  const limitRaw = req.query?.limit;
  const limit = typeof limitRaw === 'string' ? Number(limitRaw) : 500;
  const data = statsStore.getOnlineNow(limit);
  const users = data?.onlineUsers || [];
  return res.json({
    now: Date.now(),
    count: users.length,
    connectionsTotal: data?.connectionsTotal || 0,
    users
  });
});

app.get('/api/dev/stats/events', requireDevStats, async (req, res) => {
  const { types, from, to, limit, beforeTs } = req.query || {};
  const typeList = typeof types === 'string'
    ? types.split(',').map((t) => t.trim()).filter(Boolean)
    : undefined;
  const data = await statsStore.getEvents({
    types: typeList,
    from: typeof from === 'string' ? from : undefined,
    to: typeof to === 'string' ? to : undefined,
    limit: typeof limit === 'string' ? limit : undefined,
    beforeTs: typeof beforeTs === 'string' ? beforeTs : undefined
  });
  return res.json({ events: data });
});

app.get('/api/dev/stats/events/live', requireDevStats, async (req, res) => {
  const { types, afterTs, limit } = req.query || {};
  const typeList = typeof types === 'string'
    ? types.split(',').map((t) => t.trim()).filter(Boolean)
    : undefined;
  const data = await statsStore.getEventsLive({
    types: typeList,
    afterTs: typeof afterTs === 'string' ? afterTs : undefined,
    limit: typeof limit === 'string' ? limit : undefined
  });
  return res.json({ events: data });
});

app.get('/api/dev/stats/metrics/now', requireDevStats, (_req, res) => {
  return res.json({ metrics: statsStore.getMetricsNow() });
});

app.get('/api/dev/stats/metrics/history', requireDevStats, async (req, res) => {
  const { from, to } = req.query || {};
  const data = await statsStore.getMetricsHistory(
    typeof from === 'string' ? from : undefined,
    typeof to === 'string' ? to : undefined
  );
  return res.json({ history: data });
});

app.post('/api/voice/token', async (req, res) => {
  try {
    const { userId, roomId } = req.body || {};
    if (!roomId) {
      return res.status(400).json({ error: 'INVALID_PAYLOAD' });
    }
    if (!livekitPublicUrl || !livekitApiKey || !livekitApiSecret) {
      return res.status(500).json({ error: 'LIVEKIT_NOT_CONFIGURED' });
    }
    const identity = String(userId || req.user?.id || `guest-${generateId()}`);
    const user = userId ? findUserById(String(userId)) : null;
    const name = user?.settings?.nickname || user?.username || identity;
    const accessToken = new AccessToken(livekitApiKey, livekitApiSecret, {
      identity,
      name
    });
    accessToken.addGrant({
      roomJoin: true,
      room: String(roomId),
      canPublish: true,
      canSubscribe: true
    });
    const jwt = await accessToken.toJwt();
    if (typeof jwt !== 'string' || !jwt.includes('.')) {
      console.error('[voice-token] bad jwt', jwt);
      return res.status(500).json({ error: 'LIVEKIT_TOKEN_ERROR' });
    }
    if (process.env.NODE_ENV !== 'production') {
      console.info('[voice-token]', `room=${roomId}`, `identity=${identity}`, `jwtLen=${jwt.length}`);
    }
    return res.json({ url: livekitPublicUrl, token: jwt });
  } catch (err) {
    const message = err?.message || String(err);
    console.error('[voice-token] error', message, err?.stack || '');
    if (process.env.NODE_ENV !== 'production') {
      return res.status(500).json({ error: 'LIVEKIT_TOKEN_ERROR', message });
    }
    return res.status(500).json({ error: 'LIVEKIT_TOKEN_ERROR' });
  }
});

const UPLOAD_DIR = path.resolve('uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use('/uploads', express.static(UPLOAD_DIR));
const NEWS_UPLOAD_DIR = path.join(UPLOAD_DIR, 'news');
fs.mkdirSync(NEWS_UPLOAD_DIR, { recursive: true });

const imageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    let ext = rawExt;
    if (!ext) {
      const mimeExt = (file.mimetype || '').split('/')[1] || 'png';
      ext = `.${mimeExt}`;
    }
    const suffix = Math.random().toString(16).slice(2, 10);
    cb(null, `${Date.now()}-${suffix}${ext}`);
  }
});

const getSafeImageExtension = (file) => {
  const rawExt = path.extname(file.originalname || '').toLowerCase();
  const allowed = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
  if (rawExt && allowed.includes(rawExt)) return rawExt;
  const mimeExt = (file.mimetype || '').split('/')[1] || 'png';
  const normalized = `.${mimeExt.toLowerCase()}`;
  if (allowed.includes(normalized)) return normalized;
  return '.png';
};

const newsImageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, NEWS_UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = getSafeImageExtension(file);
    const suffix = Math.random().toString(16).slice(2, 10);
    cb(null, `${Date.now()}-${suffix}${ext}`);
  }
});

const uploadImage = multer({
  storage: imageStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
      return cb(new Error('INVALID_FILE_TYPE'));
    }
    cb(null, true);
  }
});

const allowedUploadMimes = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain'
]);

const getSafeUploadExtension = (file) => {
  const rawExt = path.extname(file.originalname || '').toLowerCase();
  const allowedExt = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.txt']);
  if (rawExt && allowedExt.has(rawExt)) return rawExt;
  const mime = (file.mimetype || '').toLowerCase();
  const map = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'application/pdf': '.pdf',
    'text/plain': '.txt'
  };
  return map[mime] || '.bin';
};

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = getSafeUploadExtension(file);
    const suffix = Math.random().toString(16).slice(2, 10);
    cb(null, `${Date.now()}-${suffix}${ext}`);
  }
});

const uploadFile = multer({
  storage: uploadStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!allowedUploadMimes.has(String(file.mimetype || '').toLowerCase())) {
      return cb(new Error('INVALID_FILE_TYPE'));
    }
    cb(null, true);
  }
});

const uploadNewsImages = multer({
  storage: newsImageStorage,
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
      return cb(new Error('INVALID_FILE_TYPE'));
    }
    cb(null, true);
  }
});

app.post('/uploads/image', uploadImage.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'NO_FILE' });
  }
  return res.json({ url: `/uploads/${req.file.filename}` });
});

app.post('/uploads', uploadFile.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'NO_FILE' });
  }
  const safeName = path.basename(req.file.originalname || req.file.filename);
  return res.json({
    url: `/uploads/${req.file.filename}`,
    name: safeName,
    mime: req.file.mimetype,
    size: req.file.size
  });
});

app.post('/news/upload-images', uploadNewsImages.array('files', 10), (req, res) => {
  const user = requireDevUser(req, res);
  if (!user) return;
  const files = Array.isArray(req.files) ? req.files : [];
  if (files.length === 0) {
    return res.status(400).json({ error: 'NO_FILES' });
  }
  const urls = files.map((file) => `/uploads/news/${file.filename}`);
  return res.json({ urls });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true
  }
});

const roomName = (channelId) => `voice:${channelId}`;

const participants = new Map();
const sessionStarts = new Map();
const musicStates = new Map();
const userSockets = new Map();
const voiceSocketsByChannel = new Map();

const STATE_VERSION = 1;
const STATE_FILE = path.resolve(process.env.STATE_FILE || '/data/state.json');
const MESSAGE_DB_FILE = path.resolve(process.env.DB_FILE || process.env.MESSAGE_DB_FILE || '/data/orbit2.sqlite');
const STATS_DB_FILE = path.resolve(process.env.STATS_DB_FILE || '/app/data/stats.sqlite');
const FEEDBACK_DB_FILE = path.resolve(process.env.FEEDBACK_DB_FILE || '/data/feedback.sqlite');
const STATE_DIR = path.dirname(STATE_FILE);
const SAVE_INTERVAL_MS = Number(process.env.STATE_SAVE_INTERVAL_MS || 300);
const MAX_MESSAGE_LENGTH = Number(process.env.MAX_MESSAGE_LENGTH || 4000);
let persistTimer = null;
let persistInFlight = false;
let persistQueued = false;
let users = [];
let servers = [];
let shopStateVersion = 0;
let shopState = { collections: [], items: [] };
let newsVersion = 0;
let newsPosts = [];
let stateVersion = STATE_VERSION;

await fsp.mkdir(path.dirname(MESSAGE_DB_FILE), { recursive: true });
const messageStore = await createMessageStore(MESSAGE_DB_FILE);
const feedbackStore = await createFeedbackStore(FEEDBACK_DB_FILE);
const createNoopStatsStore = () => ({
  enabled: false,
  trackOnline: () => {},
  trackOffline: () => {},
  trackSocketConnect: () => {},
  trackSocketIdentify: () => {},
  trackSocketDisconnect: () => {},
  trackJoinServer: () => {},
  trackJoinChannel: () => {},
  trackMessage: () => {},
  trackVoiceJoin: () => {},
  trackVoiceLeave: () => {},
  onSessionStart: () => {},
  onSessionEnd: () => {},
  onRegister: () => {},
  logEvent: () => {},
  getNow: () => ({ onlineNow: 0, onlineByServer: {}, onlineByChannel: {}, voiceNow: {}, totalVoiceNow: 0 }),
  getOnlineList: () => ([]),
  getOnlineNow: () => ({ connectionsTotal: 0, onlineUsersCount: 0, onlineUsers: [] }),
  getDaily: async () => ({ daily: [], channels: [] }),
  getSessionsDaily: async () => ([]),
  getRegistrationsDaily: async () => ([]),
  getSummary: async () => ({ today: null, last7: null, last30: null }),
  getEvents: async () => ([]),
  getEventsLive: async () => ([]),
  getMetricsNow: () => null,
  getMetricsHistory: async () => ([])
});
let statsStore = createNoopStatsStore();
if (devStatsEnabled) {
  try {
    const mod = await import('./statsStore.js');
    if (mod?.createStatsStore) {
      statsStore = await mod.createStatsStore({ enabled: true, dbPath: STATS_DB_FILE });
    }
  } catch (err) {
    console.error('[stats] disabled due to init error:', err?.message || err);
    statsStore = createNoopStatsStore();
  }
}

const logInfo = (...args) => console.info('[server]', ...args);
const logWarn = (...args) => console.warn('[server]', ...args);
const rateBuckets = new Map();

const isRateLimited = (key, limit, windowMs) => {
  if (!key) return false;
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    rateBuckets.set(key, { windowStart: now, count: 1 });
    return false;
  }
  entry.count += 1;
  if (entry.count > limit) {
    return true;
  }
  return false;
};

const generateId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

const defaultSettings = (username) => ({
  nickname: username,
  microphoneId: 'default',
  audioOutputId: 'default',
  pushToTalkKey: 'v',
  toggleMuteKey: 'm',
  theme: 'dark',
  language: 'ru',
  autoSensitivity: true,
  sensitivityThreshold: 40,
  soundEnabled: true,
  noiseSuppression: true,
  voiceVolumes: {}
});

const defaultStats = () => ({ totalTimeSeconds: 0, messagesSent: 0, voiceTimeSeconds: 0 });

const SETTINGS_KEYS = new Set([
  'nickname',
  'microphoneId',
  'audioOutputId',
  'pushToTalkKey',
  'toggleMuteKey',
  'theme',
  'language',
  'autoSensitivity',
  'sensitivityThreshold',
  'soundEnabled',
  'noiseSuppression',
  'voiceVolumes'
]);

const FEEDBACK_TYPES = new Set(['bug', 'feature']);
const FEEDBACK_STATUSES = new Set(['new', 'accepted', 'in_progress', 'rejected']);

const ACHIEVEMENTS = [
  { id: 'msg10', targetValue: 10, statKey: 'messagesSent', rewardCoins: 100, rewardXp: 50 },
  { id: 'msg100', targetValue: 100, statKey: 'messagesSent', rewardCoins: 500, rewardXp: 200 },
  { id: 'msg500', targetValue: 500, statKey: 'messagesSent', rewardCoins: 2000, rewardXp: 800 },
  { id: 'msg1000', targetValue: 1000, statKey: 'messagesSent', rewardCoins: 5000, rewardXp: 1500 },
  { id: 'msg5000', targetValue: 5000, statKey: 'messagesSent', rewardCoins: 25000, rewardXp: 5000 },
  { id: 'msg10k', targetValue: 10000, statKey: 'messagesSent', rewardCoins: 60000, rewardXp: 12000 },
  { id: 'time60', targetValue: 3600, statKey: 'totalTimeSeconds', rewardCoins: 200, rewardXp: 100 },
  { id: 'time12h', targetValue: 43200, statKey: 'totalTimeSeconds', rewardCoins: 1500, rewardXp: 750 },
  { id: 'timeDay', targetValue: 86400, statKey: 'totalTimeSeconds', rewardCoins: 3000, rewardXp: 1500 },
  { id: 'timeWeek', targetValue: 604800, statKey: 'totalTimeSeconds', rewardCoins: 10000, rewardXp: 5000 },
  { id: 'timeMonth', targetValue: 2592000, statKey: 'totalTimeSeconds', rewardCoins: 50000, rewardXp: 20000 },
  { id: 'voice30', targetValue: 1800, statKey: 'voiceTimeSeconds', rewardCoins: 300, rewardXp: 150 },
  { id: 'voice120', targetValue: 7200, statKey: 'voiceTimeSeconds', rewardCoins: 1000, rewardXp: 500 },
  { id: 'voice5h', targetValue: 18000, statKey: 'voiceTimeSeconds', rewardCoins: 4000, rewardXp: 2000 },
  { id: 'voice10h', targetValue: 36000, statKey: 'voiceTimeSeconds', rewardCoins: 15000, rewardXp: 7500 },
  { id: 'voice25h', targetValue: 90000, statKey: 'voiceTimeSeconds', rewardCoins: 35000, rewardXp: 15000 },
  { id: 'voice50h', targetValue: 180000, statKey: 'voiceTimeSeconds', rewardCoins: 75000, rewardXp: 30000 },
  { id: 'voice100h', targetValue: 360000, statKey: 'voiceTimeSeconds', rewardCoins: 200000, rewardXp: 100000 },
  { id: 'social3', targetValue: 3, statKey: 'friendsCount', rewardCoins: 500, rewardXp: 250 },
  { id: 'social10', targetValue: 10, statKey: 'friendsCount', rewardCoins: 2000, rewardXp: 1000 },
  { id: 'social25', targetValue: 25, statKey: 'friendsCount', rewardCoins: 10000, rewardXp: 5000 },
  { id: 'social50', targetValue: 50, statKey: 'friendsCount', rewardCoins: 30000, rewardXp: 15000 },
  { id: 'rich5k', targetValue: 5000, statKey: 'coins', rewardCoins: 100, rewardXp: 100 },
  { id: 'rich20k', targetValue: 20000, statKey: 'coins', rewardCoins: 1000, rewardXp: 500 },
  { id: 'rich100k', targetValue: 100000, statKey: 'coins', rewardCoins: 5000, rewardXp: 2500 },
  { id: 'rich500k', targetValue: 500000, statKey: 'coins', rewardCoins: 25000, rewardXp: 10000 },
  { id: 'shop3', targetValue: 3, statKey: 'inventoryCount', rewardCoins: 300, rewardXp: 150 },
  { id: 'shop10', targetValue: 10, statKey: 'inventoryCount', rewardCoins: 1500, rewardXp: 750 },
  { id: 'shop25', targetValue: 25, statKey: 'inventoryCount', rewardCoins: 10000, rewardXp: 5000 },
  { id: 'shop50', targetValue: 50, statKey: 'inventoryCount', rewardCoins: 50000, rewardXp: 20000 },
  { id: 'lvl5', targetValue: 5, statKey: 'level', rewardCoins: 500, rewardXp: 0 },
  { id: 'lvl10', targetValue: 10, statKey: 'level', rewardCoins: 2000, rewardXp: 0 },
  { id: 'lvl25', targetValue: 25, statKey: 'level', rewardCoins: 10000, rewardXp: 0 },
  { id: 'lvl50', targetValue: 50, statKey: 'level', rewardCoins: 25000, rewardXp: 0 },
  { id: 'lvl75', targetValue: 75, statKey: 'level', rewardCoins: 50000, rewardXp: 0 },
  { id: 'lvl100', targetValue: 100, statKey: 'level', rewardCoins: 100000, rewardXp: 0 }
];

const DEFAULT_SHOP_ITEMS = [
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
  { id: 'b16', name: 'Floating Islands', price: 20000, type: 'BANNER', value: 'https://images.unsplash.com/photo-1501854140801-50d01698950b?q=80&w=1000&auto=format&fit=crop', rarity: 'LEGENDARY' }
];

const atomicWrite = async (filePath, payload) => {
  const tempPath = `${filePath}.tmp`;
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(tempPath, payload);
  await fsp.rename(tempPath, filePath);
};

const getDefaultShopState = () => {
  const createdAt = new Date().toISOString();
  return {
    collections: [],
    items: DEFAULT_SHOP_ITEMS.map((item, index) => ({
      id: item.id,
      type: item.type === 'BANNER' ? 'banner' : 'frame',
      title: item.name,
      imageUrl: item.value,
      price: item.price,
      collectionId: null,
      order: index,
      archived: Boolean(item.isArchived),
      createdAt,
      ownerId: null,
      custom: false,
      rarity: item.rarity,
      isAnimated: item.isAnimated,
      animationClass: item.animationClass,
      zoom: item.zoom,
      positionX: item.positionX,
      positionY: item.positionY
    }))
  };
};

const createEmptyState = () => ({
  version: STATE_VERSION,
  users: [],
  servers: [],
  shopState: getDefaultShopState(),
  shopStateVersion: 0,
  newsPosts: [],
  newsVersion: 0
});

const upgradeState = (raw) => {
  if (!raw || typeof raw !== 'object') return createEmptyState();
  const base = createEmptyState();
  const next = { ...base, ...raw };
  const rawVersion = Number.isFinite(Number(next.version)) ? Number(next.version) : 0;
  next.version = Math.max(rawVersion, STATE_VERSION);
  if (!Array.isArray(next.users)) next.users = [];
  if (!Array.isArray(next.servers)) next.servers = [];
  if (!next.shopState || typeof next.shopState !== 'object') next.shopState = getDefaultShopState();
  if (!Array.isArray(next.shopState.collections)) next.shopState.collections = [];
  if (!Array.isArray(next.shopState.items)) next.shopState.items = [];
  if (!Array.isArray(next.newsPosts)) next.newsPosts = [];
  next.shopStateVersion = Number.isFinite(Number(next.shopStateVersion)) ? Number(next.shopStateVersion) : 0;
  next.newsVersion = Number.isFinite(Number(next.newsVersion)) ? Number(next.newsVersion) : 0;
  return next;
};

const applyLoadedState = (state) => {
  users = state.users;
  servers = state.servers;
  shopState = state.shopState;
  shopStateVersion = state.shopStateVersion;
  newsPosts = state.newsPosts;
  newsVersion = state.newsVersion;
  stateVersion = state.version;

};

const loadState = async () => {
  try {
    await fsp.mkdir(STATE_DIR, { recursive: true });
    const raw = await fsp.readFile(STATE_FILE, 'utf8');
    const data = upgradeState(JSON.parse(raw));
    applyLoadedState(data);
    logInfo(`loaded state: users=${users.length} servers=${servers.length}`);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      const fresh = createEmptyState();
      applyLoadedState(fresh);
      await atomicWrite(STATE_FILE, JSON.stringify(fresh, null, 2));
      logInfo('initialized empty state');
      return;
    }
    logWarn('failed to load state:', err?.message || err);
  }
};

const buildStateSnapshot = () => ({
  version: stateVersion,
  users,
  servers,
  shopState,
  shopStateVersion,
  newsPosts,
  newsVersion
});

const flushPersist = async (reason) => {
  if (persistInFlight) {
    persistQueued = true;
    return;
  }
  persistInFlight = true;
  try {
    await atomicWrite(STATE_FILE, JSON.stringify(buildStateSnapshot(), null, 2));
    logInfo('saved state', reason || '');
  } catch (err) {
    logWarn('failed to persist state:', err?.message || err);
  } finally {
    persistInFlight = false;
    if (persistQueued) {
      persistQueued = false;
      schedulePersist('queued');
    }
  }
};

const schedulePersist = (reason) => {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void flushPersist(reason);
  }, SAVE_INTERVAL_MS);
};

const persistNews = () => schedulePersist('news');
const persistUsers = () => schedulePersist('users');
const persistServers = () => schedulePersist('servers');
const persistMessages = () => schedulePersist('messages');
const persistShopState = () => schedulePersist('shop');

const findUserById = (id) => users.find((u) => u.id === id) || null;
const findUserByUsername = (username) => users.find((u) => u.username.toLowerCase() === username.toLowerCase()) || null;
const findServerById = (id) => servers.find((s) => s.id === id) || null;
const findChannelLocation = (channelId) => {
  for (const server of servers) {
    const channel = (server.channels || []).find((c) => c.id === channelId);
    if (channel) return { server, channel };
  }
  return { server: null, channel: null };
};
const getChannelMessages = async (channelId, limit = 50, before) => {
  const parsedLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const parsedBefore = before ?? null;
  return messageStore.getMessages({ channelId, limit: parsedLimit, before: parsedBefore });
};
const requireDevUser = (req, res) => {
  const userId = req.body?.userId || req.query?.userId;
  const user = userId ? findUserById(userId) : null;
  if (!user || !user.isDeveloper) {
    res.status(403).json({ error: 'DEV_ONLY' });
    return null;
  }
  return user;
};
function requireDevStats(req, res, next) {
  if (!statsStore?.enabled) {
    res.status(404).json({ error: 'NOT_FOUND' });
    return;
  }
  if (!devAdminToken || req.get('x-dev-admin-token') !== devAdminToken) {
    res.status(401).json({ error: 'UNAUTHORIZED' });
    return;
  }
  next();
}

const requireUser = (req, res) => {
  const userId = req.body?.userId || req.query?.userId;
  const user = userId ? findUserById(String(userId)) : null;
  if (!user) {
    res.status(401).json({ error: 'UNAUTHORIZED' });
    return null;
  }
  return user;
};
const normalizeReactions = (reactions) => {
  if (!reactions) return {};
  if (Array.isArray(reactions)) {
    const map = {};
    reactions.forEach((r) => {
      if (!r?.emoji) return;
      map[r.emoji] = Array.isArray(r.userIds) ? r.userIds : [];
    });
    return map;
  }
  return reactions;
};
const sendMessageInternal = async ({ channelId, authorId, content, attachments, replyToId }) => {
  const author = findUserById(authorId);
  if (author) {
    author.stats = author.stats || defaultStats();
    author.stats.messagesSent += 1;
    awardXp(author, 10);
    checkAchievements(author);
    persistUsers();
    emitUserUpdated(author.id);
  }

  const createdAtMs = Date.now();
  const msg = {
    id: generateId(),
    channelId,
    authorId,
    content: content || '',
    attachments: attachments || [],
    replyToId,
    reactions: {},
    editHistory: [],
    editedAt: null,
    deletedAt: null,
    deletedBy: null,
    pinned: false,
    pinnedAt: null,
    createdAt: new Date(createdAtMs).toISOString()
  };

  const location = findChannelLocation(channelId);
  await messageStore.insertMessage({
    ...msg,
    serverId: location.server?.id || null,
    createdAtMs
  });
  statsStore?.trackMessage(authorId, channelId, location.server?.id || null);

  io.to(`channel:${channelId}`).emit('message:new', { channelId, message: msg });
  const latest = await messageStore.getMessages({ channelId, limit: 50 });
  io.to(`channel:${channelId}`).emit('messages:changed', { channelId, messages: latest.messages });
  return msg;
};
const canModifyMessage = (userId, message) => {
  if (!userId) return false;
  const user = findUserById(userId);
  if (!user) return false;
  if (user.isDeveloper) return true;
  return message.authorId === userId;
};
const getShopStateSnapshot = () => ({
  collections: shopState.collections,
  items: shopState.items,
  version: shopStateVersion
});

const emitNewsUpdated = (reason = 'updated') => {
  newsVersion += 1;
  io.emit('newsUpdated', { reason, version: newsVersion });
};

const emitFeedbackUpdated = (payload) => {
  io.emit('feedbackUpdated', payload || {});
};

const emitShopUpdated = (reason) => {
  shopStateVersion += 1;
  persistShopState();
  io.emit('shopUpdated', { reason, version: shopStateVersion });
};

const normalizeCollectionOrders = () => {
  shopState.collections.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  shopState.collections.forEach((collection, index) => {
    collection.order = index;
  });
};

const reorderCollection = (collectionId, targetOrder) => {
  const ordered = shopState.collections.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const idx = ordered.findIndex((c) => c.id === collectionId);
  if (idx === -1) return;
  const [entry] = ordered.splice(idx, 1);
  const clamped = Math.max(0, Math.min(targetOrder, ordered.length));
  ordered.splice(clamped, 0, entry);
  ordered.forEach((collection, index) => {
    collection.order = index;
  });
  shopState.collections = ordered;
};

const normalizeItemOrders = (collectionId) => {
  const scoped = shopState.items.filter((item) => (item.collectionId || null) === collectionId);
  scoped.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  scoped.forEach((item, index) => {
    item.order = index;
  });
};

const reorderItem = (itemId, collectionId, targetOrder) => {
  const scoped = shopState.items
    .filter((item) => (item.collectionId || null) === collectionId)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const idx = scoped.findIndex((item) => item.id === itemId);
  if (idx === -1) return;
  const [entry] = scoped.splice(idx, 1);
  const clamped = Math.max(0, Math.min(targetOrder, scoped.length));
  scoped.splice(clamped, 0, entry);
  scoped.forEach((item, index) => {
    item.order = index;
  });
};

const getNextItemOrder = (collectionId) => {
  const scoped = shopState.items.filter((item) => (item.collectionId || null) === collectionId);
  if (scoped.length === 0) return 0;
  return Math.max(...scoped.map((item) => item.order ?? 0)) + 1;
};

const mapShopStateItemToLegacy = (item) => ({
  id: item.id,
  name: item.title,
  price: item.price,
  type: item.type === 'banner' ? 'BANNER' : 'FRAME',
  value: item.imageUrl,
  rarity: item.rarity || 'RARE',
  isAnimated: item.isAnimated,
  animationClass: item.animationClass,
  isArchived: item.archived,
  positionX: item.positionX,
  positionY: item.positionY,
  zoom: item.zoom,
  categoryId: item.collectionId || undefined,
  custom: item.custom,
  createdAt: item.createdAt,
  ownerId: item.ownerId,
  order: item.order
});

const getAllShopItems = () => shopState.items.map(mapShopStateItemToLegacy);

const createShopItem = (payload) => {
  const {
    type,
    title,
    imageUrl,
    price,
    collectionId,
    order,
    archived,
    ownerId,
    custom,
    rarity,
    isAnimated,
    animationClass,
    zoom,
    positionX,
    positionY
  } = payload || {};

  const normalizedType = typeof type === 'string' ? type.toLowerCase() : '';
  if (normalizedType !== 'banner' && normalizedType !== 'frame') {
    return { error: 'INVALID_ITEM_TYPE' };
  }

  const safeTitle = typeof title === 'string' ? title.trim() : '';
  const safeImageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (!safeTitle || !safeImageUrl) {
    return { error: 'INVALID_ITEM' };
  }

  const itemPrice = Number(price);
  if (!Number.isFinite(itemPrice) || itemPrice < 0) {
    return { error: 'INVALID_PRICE' };
  }

  const parentCollection = typeof collectionId === 'string' && collectionId.trim() ? collectionId : null;
  const itemOrder = Number.isFinite(Number(order)) ? Number(order) : getNextItemOrder(parentCollection);

  const newItem = {
    id: `item_${generateId().slice(0, 8)}`,
    type: normalizedType,
    title: safeTitle,
    imageUrl: safeImageUrl,
    price: itemPrice,
    collectionId: parentCollection,
    order: itemOrder,
    archived: Boolean(archived),
    createdAt: new Date().toISOString(),
    ownerId: typeof ownerId === 'string' ? ownerId : undefined,
    custom: typeof custom === 'boolean' ? custom : true,
    rarity: typeof rarity === 'string' ? rarity.toUpperCase() : undefined,
    isAnimated: Boolean(isAnimated),
    animationClass: typeof animationClass === 'string' ? animationClass : undefined,
    zoom: Number.isFinite(Number(zoom)) ? Number(zoom) : undefined,
    positionX: Number.isFinite(Number(positionX)) ? Number(positionX) : undefined,
    positionY: Number.isFinite(Number(positionY)) ? Number(positionY) : undefined
  };

  shopState.items.push(newItem);
  reorderItem(newItem.id, parentCollection, itemOrder);
  emitShopUpdated('item:create');
  return { item: newItem };
};

const toPublicUser = (user, includeFriends = true) => {
  if (!user) return null;
  const friends = includeFriends
    ? (user.friends || [])
        .map((f) => {
          const target = findUserById(f.targetId);
          if (!target) return null;
          return {
            id: f.id,
            status: f.status,
            user: toPublicUser(target, false)
          };
        })
        .filter(Boolean)
    : [];

  const { password, ...rest } = user;
  return {
    ...rest,
    friends,
    pendingServerInvitations: rest.pendingServerInvitations || [],
    coins: rest.coins ?? 1000,
    inventory: rest.inventory ?? [],
    level: rest.level || 1,
    xp: rest.xp || 0,
    badges: rest.badges || [],
    stats: rest.stats || defaultStats(),
    unlockedAchievementIds: rest.unlockedAchievementIds || [],
    settings: rest.settings || defaultSettings(rest.username),
    status: rest.status || 'OFFLINE',
    lastActiveAt: rest.lastActiveAt || new Date().toISOString()
  };
};

const getXpForNextLevel = (level) => Math.floor(level * 100 * Math.pow(1.1, level));

const awardXp = (user, amount) => {
  user.xp = (user.xp || 0) + amount;
  user.level = user.level || 1;
  let needed = getXpForNextLevel(user.level);
  while (user.xp >= needed) {
    user.xp -= needed;
    user.level += 1;
    user.coins = (user.coins || 0) + user.level * 100;
    needed = getXpForNextLevel(user.level);
  }
};

const getFriendsCount = (user) => (user.friends || []).filter((f) => f.status === 'ACCEPTED').length;

const checkAchievements = (user) => {
  if (!user.unlockedAchievementIds) user.unlockedAchievementIds = [];
  let changed = false;

  ACHIEVEMENTS.forEach((ach) => {
    if (user.unlockedAchievementIds.includes(ach.id)) return;

    let currentVal = 0;
    if (ach.statKey === 'friendsCount') {
      currentVal = getFriendsCount(user);
    } else if (ach.statKey === 'coins') {
      currentVal = user.coins || 0;
    } else if (ach.statKey === 'level') {
      currentVal = user.level || 1;
    } else if (ach.statKey === 'inventoryCount') {
      currentVal = (user.inventory || []).length;
    } else {
      currentVal = user.stats?.[ach.statKey] || 0;
    }

    if (currentVal >= ach.targetValue) {
      user.unlockedAchievementIds.push(ach.id);
      user.coins = (user.coins || 0) + ach.rewardCoins;
      awardXp(user, ach.rewardXp);
      changed = true;
    }
  });

  return changed;
};

await loadState();

setInterval(() => {
  let persistNeeded = false;
  const updatedUsers = new Set();

  users.forEach((user) => {
    if (user.status !== 'ONLINE') return;
    user.stats = user.stats || defaultStats();
    user.stats.totalTimeSeconds += 60;
    persistNeeded = true;

    let isInVoice = false;
    for (const channelMap of participants.values()) {
      if (channelMap.has(user.id)) {
        isInVoice = true;
        break;
      }
    }
    if (isInVoice) {
      user.stats.voiceTimeSeconds += 60;
    }

    if (checkAchievements(user)) {
      updatedUsers.add(user.id);
    }
  });

  if (persistNeeded) {
    persistUsers();
  }
  updatedUsers.forEach((id) => emitUserUpdated(id));
}, 60000);
const defaultState = () => ({
  muted: false,
  videoOn: false,
  screenSharing: false
});

const getChannelMap = (channelId) => {
  if (!participants.has(channelId)) {
    participants.set(channelId, new Map());
  }
  return participants.get(channelId);
};

const emitPeerLeft = (channelId, userId) => {
  io.to(roomName(channelId)).emit('voice:peer-left', { channelId, userId });
};

const emitServersUpdated = (reason) => {
  logInfo('serversUpdated', reason);
  io.emit('serversUpdated');
};

const emitVoiceUpdated = (channelId) => {
  const channelMap = participants.get(channelId);
  const count = channelMap ? channelMap.size : 0;
  io.emit('voiceUpdated', { channelId, count });
};

const emitChannelsUpdated = (payload) => {
  logInfo('channelsUpdated', payload?.action, payload?.channelId || '');
  io.emit('channelsUpdated', payload || {});
};

const emitUserUpdated = (userId) => {
  const user = findUserById(userId);
  if (!user) return;
  const payload = toPublicUser(user);
  io.to(`user:${userId}`).emit('user:updated', payload);
};

const emitUserUpdatedToAll = (userId) => {
  const user = findUserById(userId);
  if (!user) return;
  const payload = toPublicUser(user);
  io.emit('user:updated', payload);
};

const removeFromChannel = (channelId, userId) => {
  const channelMap = participants.get(channelId);
  if (!channelMap) return;
  if (!channelMap.has(userId)) return;
  channelMap.delete(userId);
  emitPeerLeft(channelId, userId);
  emitServersUpdated('voice:leave');
  emitVoiceUpdated(channelId);
  if (channelMap.size === 0) {
    participants.delete(channelId);
    sessionStarts.delete(channelId);
    musicStates.delete(channelId);
  }
};

const removeFromAllChannels = (userId) => {
  for (const [channelId, channelMap] of participants.entries()) {
    if (channelMap.has(userId)) {
      removeFromChannel(channelId, userId);
    }
  }
};

const getVoiceSocketMap = (channelId) => {
  if (!voiceSocketsByChannel.has(channelId)) {
    voiceSocketsByChannel.set(channelId, new Map());
  }
  return voiceSocketsByChannel.get(channelId);
};

const addUserSocket = (userId, socketId) => {
  if (!userSockets.has(userId)) userSockets.set(userId, new Set());
  const set = userSockets.get(userId);
  const wasEmpty = set.size === 0;
  set.add(socketId);
  return wasEmpty;
};

const removeUserSocket = (userId, socketId) => {
  const set = userSockets.get(userId);
  if (!set) return true;
  set.delete(socketId);
  if (set.size === 0) {
    userSockets.delete(userId);
    return true;
  }
  return false;
};

const addVoiceSocket = (channelId, userId, socketId) => {
  const channelMap = getVoiceSocketMap(channelId);
  if (!channelMap.has(userId)) channelMap.set(userId, new Set());
  channelMap.get(userId).add(socketId);
};

const removeVoiceSocket = (channelId, userId, socketId) => {
  const channelMap = voiceSocketsByChannel.get(channelId);
  if (!channelMap) return false;
  const set = channelMap.get(userId);
  if (!set) return false;
  set.delete(socketId);
  if (set.size === 0) {
    channelMap.delete(userId);
    if (channelMap.size === 0) voiceSocketsByChannel.delete(channelId);
    return true;
  }
  return false;
};

const removeSocketFromAllVoiceChannels = (socketId) => {
  for (const [channelId, channelMap] of voiceSocketsByChannel.entries()) {
    for (const [userId, set] of channelMap.entries()) {
      if (set.has(socketId)) {
        set.delete(socketId);
        if (set.size === 0) {
          channelMap.delete(userId);
          removeFromChannel(channelId, userId);
          statsStore?.trackVoiceLeave(userId, channelId);
        }
      }
    }
    if (channelMap.size === 0) {
      voiceSocketsByChannel.delete(channelId);
    }
  }
};

const findSocketId = (channelId, userId) => {
  const channelMap = participants.get(channelId);
  if (!channelMap) return null;
  return channelMap.get(userId)?.socketId || null;
};

io.on('connection', (socket) => {
  statsStore?.trackSocketConnect(socket.id);

  socket.on('auth:identify', ({ userId }) => {
    if (!userId) return;
    socket.data.userId = userId;
    socket.data.authUserId = userId;
    socket.join(`user:${userId}`);
    const isFirstSocket = addUserSocket(userId, socket.id);
    const identifyUser = findUserById(userId);
    const username = identifyUser?.username || String(userId);
    socket.data.username = username;
    statsStore?.trackSocketIdentify(socket.id, userId, username);
    if (isFirstSocket) {
      if (identifyUser) {
        identifyUser.status = 'ONLINE';
        emitUserUpdatedToAll(userId);
        emitServersUpdated('presence:online');
      }
    }
    logInfo('socket identify', userId, socket.id);
  });

  socket.on('stats:identify', ({ userId }) => {
    if (!userId) return;
    const authId = socket.data.userId || socket.data.authUserId;
    if (authId && authId !== userId) return;
    const user = findUserById(userId);
    if (!user) return;
    socket.data.userId = userId;
    socket.data.authUserId = userId;
    socket.data.username = user.username || socket.data.username;
    statsStore?.trackSocketIdentify(socket.id, userId, user.username || String(userId));
  });

  socket.on('voice:join', ({ channelId, user }) => {
    if (!channelId || !user?.id) return;

    const previousChannelId = socket.data.voiceChannelId;
    if (previousChannelId && previousChannelId !== channelId) {
      socket.leave(roomName(previousChannelId));
      const shouldRemove = removeVoiceSocket(previousChannelId, user.id, socket.id);
      if (shouldRemove) {
        removeFromChannel(previousChannelId, user.id);
        statsStore?.trackVoiceLeave(user.id, previousChannelId);
      }
    }
    socket.join(roomName(channelId));
    socket.data.userId = user.id;
    socket.data.voiceChannelId = channelId;
    addVoiceSocket(channelId, user.id, socket.id);
    statsStore?.trackVoiceJoin(user.id, channelId);

    const channelMap = getChannelMap(channelId);
    if (!sessionStarts.has(channelId)) {
      sessionStarts.set(channelId, Date.now());
    }

    const existing = channelMap.get(user.id);
    channelMap.set(user.id, {
      user,
      socketId: socket.id,
      state: existing?.state || defaultState()
    });

    const participantsList = Array.from(channelMap.values()).map((p) => ({
      user: p.user,
      state: p.state
    }));

    socket.emit('voice:joined', {
      channelId,
      participants: participantsList,
      sessionStart: sessionStarts.get(channelId)
    });

    const musicState = musicStates.get(channelId);
    if (musicState) {
      socket.emit('music:updated', { channelId, state: musicState });
    }

    socket.to(roomName(channelId)).emit('voice:peer-joined', {
      channelId,
      user,
      state: channelMap.get(user.id)?.state || defaultState()
    });
    emitServersUpdated('voice:join');
    emitVoiceUpdated(channelId);
  });

  socket.on('voice:leave', ({ channelId, userId }) => {
    const cid = channelId || socket.data.voiceChannelId;
    const uid = userId || socket.data.userId;
    if (!cid || !uid) return;
    socket.leave(roomName(cid));
    const shouldRemove = removeVoiceSocket(cid, uid, socket.id);
    if (shouldRemove) {
      removeFromChannel(cid, uid);
      statsStore?.trackVoiceLeave(uid, cid);
    }
    if (socket.data.voiceChannelId === cid) {
      socket.data.voiceChannelId = null;
    }
  });

  socket.on('voice:state', ({ channelId, userId, state }) => {
    if (!channelId || !userId || !state) return;
    if (isRateLimited(`${userId}:voiceState`, 2, 1000)) return;
    const channelMap = getChannelMap(channelId);
    const entry = channelMap.get(userId);
    if (!entry) return;
    entry.state = { ...entry.state, ...state };
    channelMap.set(userId, entry);
    socket.to(roomName(channelId)).emit('voice:state-updated', {
      channelId,
      userId,
      state: entry.state
    });
    emitServersUpdated('voice:state');
  });

  socket.on('music:update', ({ channelId, state }) => {
    if (!channelId || !state) return;
    const userId = socket.data.userId || socket.data.authUserId;
    if (userId && isRateLimited(`${userId}:music`, 2, 1000)) return;
    musicStates.set(channelId, state);
    io.to(roomName(channelId)).emit('music:updated', { channelId, state });
  });

  socket.on('webrtc:offer', ({ channelId, toUserId, fromUserId, sdp }) => {
    const targetSocketId = findSocketId(channelId, toUserId);
    if (!targetSocketId) return;
    io.to(targetSocketId).emit('webrtc:offer', { channelId, toUserId, fromUserId, sdp });
  });

  socket.on('webrtc:answer', ({ channelId, toUserId, fromUserId, sdp }) => {
    const targetSocketId = findSocketId(channelId, toUserId);
    if (!targetSocketId) return;
    io.to(targetSocketId).emit('webrtc:answer', { channelId, toUserId, fromUserId, sdp });
  });

  socket.on('webrtc:ice', ({ channelId, toUserId, fromUserId, candidate }) => {
    const targetSocketId = findSocketId(channelId, toUserId);
    if (!targetSocketId) return;
    io.to(targetSocketId).emit('webrtc:ice', { channelId, toUserId, fromUserId, candidate });
  });

    socket.on('disconnect', () => {
      const userId = socket.data.userId || socket.data.authUserId;
      if (socket.data.voiceChannelId && userId) {
        const channelId = socket.data.voiceChannelId;
        const shouldRemove = removeVoiceSocket(channelId, userId, socket.id);
        if (shouldRemove) {
          removeFromChannel(channelId, userId);
          statsStore?.trackVoiceLeave(userId, channelId);
        }
      } else {
        removeSocketFromAllVoiceChannels(socket.id);
      }

      statsStore?.trackSocketDisconnect(socket.id);

      if (userId) {
        const isOffline = removeUserSocket(userId, socket.id);
        if (isOffline) {
          const user = findUserById(userId);
          if (user) {
            user.status = 'OFFLINE';
            user.lastActiveAt = Date.now();
          emitUserUpdatedToAll(userId);
          emitServersUpdated('presence:offline');
        }
      }
      }
    });

  socket.on('channel:join', ({ channelId }) => {
    if (!channelId) return;
    socket.join(`channel:${channelId}`);
    const userId = socket.data.userId || socket.data.authUserId;
    if (userId) {
      const location = findChannelLocation(channelId);
      statsStore?.trackJoinChannel(userId, channelId, location.server?.id || null);
    }
  });

  socket.on('channel:leave', ({ channelId }) => {
    if (!channelId) return;
    socket.leave(`channel:${channelId}`);
    const userId = socket.data.userId || socket.data.authUserId;
    if (userId) {
      statsStore?.trackJoinChannel(userId, null, null);
    }
  });

    socket.on('message:send', async (payload, ack) => {
      try {
        const { channelId, authorId, content, attachments, replyToId } = payload || {};
        if (!authorId || !channelId) {
          if (typeof ack === 'function') ack({ ok: false, error: 'INVALID_MESSAGE' });
          return;
        }
        if (typeof content === 'string' && content.length > MAX_MESSAGE_LENGTH) {
          if (typeof ack === 'function') ack({ ok: false, error: 'MESSAGE_TOO_LARGE' });
          return;
        }
        const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
        const contentText = typeof content === 'string' ? content.trim() : '';
        if (!contentText && !hasAttachments) {
          if (typeof ack === 'function') ack({ ok: false, error: 'EMPTY_MESSAGE', code: 'EMPTY_MESSAGE' });
          return;
        }
        const hasText = contentText.length > 0;
        const allowEmpty = !hasText && hasAttachments;
        const guard = checkAndRecordMessage({ userId: authorId, text: content, allowEmpty });
        if (!guard.ok) {
          if (typeof ack === 'function') ack({ ok: false, error: guard.body?.code || 'RATE_LIMIT', ...guard.body });
          return;
        }
        const msg = await sendMessageInternal({ channelId, authorId, content, attachments, replyToId });
        if (typeof ack === 'function') ack({ ok: true, message: msg });
      } catch (err) {
        logWarn('socket message:send failed', err?.message || err);
        if (typeof ack === 'function') ack({ ok: false, error: 'SERVER_ERROR' });
    }
  });
});

// --- Auth & Users ---
app.post('/auth/register', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || typeof username !== 'string') {
    return res.status(400).json({ error: 'INVALID_USERNAME' });
  }
  if (findUserByUsername(username)) {
    return res.status(409).json({ error: 'USER_EXISTS' });
  }

  const user = {
    id: generateId(),
    username,
    password: password || '',
    discriminator: Math.floor(1000 + Math.random() * 9000).toString(),
    status: 'ONLINE',
    lastActiveAt: new Date().toISOString(),
    friends: [],
    pendingServerInvitations: [],
    dmChannelIds: [],
    avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(username)}&background=random&color=fff&size=256`,
    coins: 1000,
    inventory: [],
    level: 1,
    xp: 0,
    badges: [],
    stats: defaultStats(),
    unlockedAchievementIds: [],
    isDeveloper: false,
    lastDailyClaim: null,
    lastWeeklyClaim: null,
    settings: defaultSettings(username)
  };

  users.push(user);
  persistUsers();
  statsStore?.onRegister(user.id, Date.now(), user.username);
  logInfo('register', username, user.id);
  return res.json(toPublicUser(user));
});

app.post('/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || typeof username !== 'string') {
    return res.status(400).json({ error: 'INVALID_USERNAME' });
  }
  const user = findUserByUsername(username);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  if (user.password && password !== user.password) {
    return res.status(401).json({ error: 'INVALID_PASSWORD' });
  }
  user.status = 'ONLINE';
  user.lastActiveAt = new Date().toISOString();
  persistUsers();
  logInfo('login', username, user.id);
  return res.json(toPublicUser(user));
});

app.post('/auth/resume', (req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.json(null);
  const user = findUserById(userId);
  if (!user) return res.json(null);
  user.status = 'ONLINE';
  user.lastActiveAt = new Date().toISOString();
  persistUsers();
  logInfo('resume', user.username, user.id);
  return res.json(toPublicUser(user));
});

app.post('/auth/logout', (req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.json({ ok: true });
  const user = findUserById(userId);
  if (user) {
    user.status = 'OFFLINE';
    user.lastActiveAt = new Date().toISOString();
    persistUsers();
    logInfo('logout', user.username, user.id);
  }
  return res.json({ ok: true });
});

app.get('/users/:id', (req, res) => {
  const user = findUserById(req.params.id);
  if (!user) {
    const unknownName = 'Unknown';
    const stub = {
      id: req.params.id,
      username: unknownName,
      discriminator: '0000',
      status: 'OFFLINE',
      lastActiveAt: new Date().toISOString(),
      friends: [],
      pendingServerInvitations: [],
      dmChannelIds: [],
      avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(unknownName)}&background=64748b&color=fff&size=256`,
      coins: 0,
      inventory: [],
      level: 1,
      xp: 0,
      badges: [],
      stats: defaultStats(),
      unlockedAchievementIds: [],
      isDeveloper: false,
      settings: defaultSettings(unknownName)
    };
    return res.json(toPublicUser(stub));
  }
  return res.json(toPublicUser(user));
});

app.get('/users', (req, res) => {
  const username = req.query.username;
  if (!username || typeof username !== 'string') {
    return res.status(400).json({ error: 'USERNAME_REQUIRED' });
  }
  const user = findUserByUsername(username);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  return res.json(toPublicUser(user));
});

// --- Friends ---
app.post('/friends/add', (req, res) => {
  const { userId, username } = req.body || {};
  const user = findUserById(userId);
  const target = username ? findUserByUsername(username) : null;

  if (!user || !target) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  if (user.id === target.id) return res.status(400).json({ error: 'CANNOT_ADD_SELF' });

  const existing = (user.friends || []).find((f) => f.targetId === target.id);
  if (existing) return res.status(409).json({ error: 'FRIEND_EXISTS' });

  const outgoingId = generateId();
  const incomingId = generateId();

  user.friends.push({ id: outgoingId, targetId: target.id, status: 'OUTGOING_PENDING' });
  target.friends.push({ id: incomingId, targetId: user.id, status: 'PENDING' });

  logInfo('friend request', user.username, '->', target.username);
  checkAchievements(user);
  checkAchievements(target);
  persistUsers();
  emitUserUpdated(user.id);
  emitUserUpdated(target.id);
  return res.json({ ok: true });
});

app.post('/friends/respond', (req, res) => {
  const { userId, friendId, accept } = req.body || {};
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });

  const entry = (user.friends || []).find((f) => f.id === friendId);
  if (!entry) return res.status(404).json({ error: 'FRIEND_NOT_FOUND' });

  const target = findUserById(entry.targetId);
  if (accept) {
    entry.status = 'ACCEPTED';
    const targetEntry = target?.friends?.find((f) => f.targetId === user.id);
    if (targetEntry) targetEntry.status = 'ACCEPTED';
    logInfo('friend accepted', user.username, '<->', target?.username);
    checkAchievements(user);
    if (target) checkAchievements(target);
  } else {
    user.friends = user.friends.filter((f) => f.id !== friendId);
    if (target) target.friends = target.friends.filter((f) => f.targetId !== user.id);
    logInfo('friend removed/declined', user.username, '<->', target?.username);
  }

  persistUsers();
  emitUserUpdated(user.id);
  if (target) emitUserUpdated(target.id);
  return res.json({ ok: true });
});

app.post('/friends/remove', (req, res) => {
  const { userId, targetId } = req.body || {};
  const user = findUserById(userId);
  const target = findUserById(targetId);
  if (!user || !target) return res.status(404).json({ error: 'USER_NOT_FOUND' });

  user.friends = user.friends.filter((f) => f.targetId !== targetId);
  target.friends = target.friends.filter((f) => f.targetId !== userId);

  persistUsers();
  logInfo('friend removed', user.username, '<->', target.username);
  emitUserUpdated(user.id);
  emitUserUpdated(target.id);
  return res.json({ ok: true });
});

// --- Servers & Channels ---
app.post('/servers', (req, res) => {
  const { userId, name } = req.body || {};
  if (!userId || !name) return res.status(400).json({ error: 'INVALID_REQUEST' });
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });

  const server = {
    id: generateId(),
    name,
    ownerId: userId,
    memberIds: [userId],
    channels: []
  };

  const channel = { id: generateId(), serverId: server.id, name: 'general', type: 'TEXT' };
  server.channels.push(channel);
  servers.push(server);
  persistServers();
  statsStore?.trackJoinServer(userId, server.id);
  logInfo('server created', server.id, name, 'by', user.username);
  emitUserUpdated(userId);
  return res.json(server);
});

app.get('/servers', (req, res) => {
  const userId = req.query.userId;
  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: 'USER_ID_REQUIRED' });
  }
  const list = servers.filter((s) => (s.memberIds || []).includes(userId));
  return res.json(list);
});

app.get('/servers/:serverId/members', (req, res) => {
  const { serverId } = req.params;
  const server = findServerById(serverId);
  if (!server) return res.status(404).json({ error: 'SERVER_NOT_FOUND' });
  const members = (server.memberIds || [])
    .map((id) => toPublicUser(findUserById(id), false))
    .filter(Boolean);
  return res.json(members);
});

app.post('/servers/:serverId/channels', (req, res) => {
  const { serverId } = req.params;
  const { name, type } = req.body || {};
  const server = findServerById(serverId);
  if (!server) return res.status(404).json({ error: 'SERVER_NOT_FOUND' });
  if (!name || !type) return res.status(400).json({ error: 'INVALID_REQUEST' });

  const channel = { id: generateId(), serverId, name, type };
  server.channels.push(channel);
  persistServers();
  logInfo('channel created', channel.id, 'server', serverId);
  server.memberIds.forEach((id) => emitUserUpdated(id));
  emitChannelsUpdated({ serverId, channelId: channel.id, action: 'create', channel });
  return res.json(channel);
});

app.patch('/servers/:serverId', (req, res) => {
  const { serverId } = req.params;
  const { userId, ...data } = req.body || {};
  const server = findServerById(serverId);
  if (!server) return res.status(404).json({ error: 'SERVER_NOT_FOUND' });
  if (userId && server.ownerId !== userId) return res.status(403).json({ error: 'FORBIDDEN' });

  Object.assign(server, data);
  persistServers();
  logInfo('server updated', serverId);
  server.memberIds.forEach((id) => emitUserUpdated(id));
  return res.json(server);
});

app.post('/servers/:serverId/leave', (req, res) => {
  const { serverId } = req.params;
  const { userId } = req.body || {};
  const server = findServerById(serverId);
  if (!server) return res.status(404).json({ error: 'SERVER_NOT_FOUND' });
  if (!userId) return res.status(400).json({ error: 'USER_ID_REQUIRED' });
  if (server.ownerId === userId) return res.status(400).json({ error: 'OWNER_CANNOT_LEAVE' });

  server.memberIds = (server.memberIds || []).filter((id) => id !== userId);
  persistServers();
  logInfo('server left', serverId, 'by', userId);
  emitUserUpdated(userId);
  emitServersUpdated('server:leave');
  return res.json({ ok: true });
});

app.delete('/servers/:serverId', (req, res) => {
  const { serverId } = req.params;
  const { userId } = req.body || {};
  const server = findServerById(serverId);
  if (!server) return res.status(404).json({ error: 'SERVER_NOT_FOUND' });
  if (userId && server.ownerId !== userId) return res.status(403).json({ error: 'FORBIDDEN' });

  servers = servers.filter((s) => s.id !== serverId);
  persistServers();
  logInfo('server deleted', serverId);
  server.memberIds.forEach((id) => emitUserUpdated(id));
  return res.json({ ok: true });
});

app.patch('/servers/:serverId/channels/:channelId', (req, res) => {
  const { serverId, channelId } = req.params;
  const { name } = req.body || {};
  const server = findServerById(serverId);
  if (!server) return res.status(404).json({ error: 'SERVER_NOT_FOUND' });
  const channel = server.channels.find((c) => c.id === channelId);
  if (!channel) return res.status(404).json({ error: 'CHANNEL_NOT_FOUND' });
  if (!name) return res.status(400).json({ error: 'INVALID_REQUEST' });

  channel.name = name;
  persistServers();
  logInfo('channel updated', channelId);
  server.memberIds.forEach((id) => emitUserUpdated(id));
  emitChannelsUpdated({ serverId, channelId, action: 'update', channel });
  return res.json(channel);
});

app.delete('/servers/:serverId/channels/:channelId', (req, res) => {
  const { serverId, channelId } = req.params;
  const server = findServerById(serverId);
  if (!server) return res.status(404).json({ error: 'SERVER_NOT_FOUND' });
  server.channels = server.channels.filter((c) => c.id !== channelId);
  persistServers();
  logInfo('channel deleted', channelId);
  server.memberIds.forEach((id) => emitUserUpdated(id));
  emitChannelsUpdated({ serverId, channelId, action: 'delete' });
  return res.json({ ok: true });
});

// --- Server Invitations ---
app.post('/servers/:serverId/invite', (req, res) => {
  const { fromUserId, targetUserId, serverName } = req.body || {};
  const { serverId } = req.params;
  const fromUser = findUserById(fromUserId);
  const targetUser = findUserById(targetUserId);

  if (!fromUser || !targetUser) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  if (isRateLimited(`${fromUserId}:invite`, 3, 1000)) {
    return res.status(429).json({ error: 'RATE_LIMIT' });
  }

  if (!targetUser.pendingServerInvitations) targetUser.pendingServerInvitations = [];
  targetUser.pendingServerInvitations.push({
    id: generateId(),
    serverId,
    serverName: serverName || serverId,
    inviterName: fromUser.username,
    inviterId: fromUser.id
  });

  persistUsers();
  logInfo('server invite', fromUser.username, '->', targetUser.username, serverId);
  emitUserUpdated(targetUser.id);
  return res.json({ ok: true });
});

app.post('/servers/:serverId/inviteByUsername', (req, res) => {
  const { fromUserId, username, serverName } = req.body || {};
  const { serverId } = req.params;
  const fromUser = findUserById(fromUserId);
  const targetUser = username ? findUserByUsername(username) : null;

  if (!fromUser || !targetUser) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  if (isRateLimited(`${fromUserId}:invite`, 3, 1000)) {
    return res.status(429).json({ error: 'RATE_LIMIT' });
  }

  if (!targetUser.pendingServerInvitations) targetUser.pendingServerInvitations = [];
  targetUser.pendingServerInvitations.push({
    id: generateId(),
    serverId,
    serverName: serverName || serverId,
    inviterName: fromUser.username,
    inviterId: fromUser.id
  });

  persistUsers();
  logInfo('server invite by username', fromUser.username, '->', targetUser.username, serverId);
  emitUserUpdated(targetUser.id);
  return res.json({ ok: true });
});

app.post('/serverInvites/:inviteId/respond', (req, res) => {
  const { userId, accept } = req.body || {};
  const { inviteId } = req.params;
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });

  const invites = user.pendingServerInvitations || [];
  const idx = invites.findIndex((inv) => inv.id === inviteId);
  if (idx === -1) return res.status(404).json({ error: 'INVITE_NOT_FOUND' });

  const invite = invites[idx];
  invites.splice(idx, 1);
  user.pendingServerInvitations = invites;

  if (accept && invite?.serverId) {
    const server = findServerById(invite.serverId);
    if (server && !server.memberIds.includes(userId)) {
      server.memberIds.push(userId);
      persistServers();
      statsStore?.trackJoinServer(userId, invite.serverId);
      emitUserUpdated(userId);
      if (invite.inviterId) emitUserUpdated(invite.inviterId);
      server.memberIds.forEach((id) => emitUserUpdated(id));
    }
  }

  persistUsers();
  logInfo('server invite respond', user.username, inviteId, accept ? 'accept' : 'deny');
  emitUserUpdated(user.id);
  return res.json({ ok: true });
});

// --- Messages ---
app.get('/channels/:channelId/messages', async (req, res) => {
  const { channelId } = req.params;
  const { limit, before } = req.query;
  const result = await getChannelMessages(channelId, limit, before);
  if (limit !== undefined || before !== undefined) {
    return res.json(result);
  }
  return res.json(result.messages);
});

app.get('/channels/:channelId/messages/around/:messageId', async (req, res) => {
  const { channelId, messageId } = req.params;
  const limit = Math.max(2, Math.min(100, Number(req.query.limit) || 30));
  const result = await messageStore.getMessagesAround(channelId, messageId, limit);
  if (!result?.target) return res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
  return res.json(result);
});

app.get('/channels/:channelId/messages/search', async (req, res) => {
  const { channelId } = req.params;
  const q = String(req.query.q || '').trim();
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
  if (!q) return res.json([]);
  const results = await messageStore.searchChannelMessages(channelId, q, limit);
  return res.json(results);
});

app.get('/messages/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const userId = String(req.query.userId || '');
  const limit = Math.max(1, Math.min(300, Number(req.query.limit) || 100));
  if (!q || !userId) return res.json([]);
  const visibleServers = servers.filter((s) => (s.memberIds || []).includes(userId));
  const serverIds = visibleServers.map((s) => s.id);
  const results = await messageStore.searchMessagesGlobal(serverIds, q, limit);
  return res.json(results.map((entry) => {
    const location = findChannelLocation(entry.channelId);
    return {
      message: entry.message,
      channelId: entry.channelId,
      channelName: location.channel?.name || entry.channelId,
      serverId: location.server?.id || entry.serverId || null,
      serverName: location.server?.name || null
    };
  }));
});

app.post('/channels/:channelId/messages', async (req, res) => {
  const { channelId } = req.params;
  const { authorId, content, attachments, replyToId } = req.body || {};
  if (typeof content === 'string' && content.length > MAX_MESSAGE_LENGTH) {
    return res.status(413).json({ error: 'MESSAGE_TOO_LARGE' });
  }
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const contentText = typeof content === 'string' ? content.trim() : '';
  if (!authorId || (!contentText && !hasAttachments)) {
    return res.status(400).json({ error: 'EMPTY_MESSAGE', code: 'EMPTY_MESSAGE' });
  }
  const hasText = typeof content === 'string' && content.trim().length > 0;
  const allowEmpty = !hasText && hasAttachments;
  const guard = checkAndRecordMessage({ userId: authorId, text: content, allowEmpty });
  if (!guard.ok) {
    const code = guard.body?.code || 'RATE_LIMIT';
    return res.status(guard.status || 429).json({ error: code, ...guard.body });
  }

  const msg = await sendMessageInternal({ channelId, authorId, content, attachments, replyToId });
  return res.json(msg);
});

app.patch('/channels/:channelId/messages/:messageId', async (req, res) => {
  const { channelId, messageId } = req.params;
  const { content, userId } = req.body || {};
  const msg = await messageStore.getMessageById(messageId);
  if (!msg) return res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
  if (!canModifyMessage(userId, msg)) return res.status(403).json({ error: 'FORBIDDEN' });
  const nextContent = content ?? msg.content;
  if (typeof nextContent === 'string' && nextContent.length > MAX_MESSAGE_LENGTH) {
    return res.status(413).json({ error: 'MESSAGE_TOO_LARGE' });
  }
  if (typeof nextContent === 'string' && nextContent !== msg.content) {
    msg.editHistory = Array.isArray(msg.editHistory) ? msg.editHistory : [];
    msg.editHistory.push({ content: msg.content || '', editedAt: Date.now() });
    msg.content = nextContent;
    msg.editedAt = Date.now();
  }
  await messageStore.updateMessage(messageId, msg);
  io.to(`channel:${channelId}`).emit('message:updated', { channelId, message: msg });
  const latest = await messageStore.getMessages({ channelId, limit: 50 });
  io.to(`channel:${channelId}`).emit('messages:changed', { channelId, messages: latest.messages });
  return res.json(msg);
});

app.delete('/channels/:channelId/messages/:messageId', async (req, res) => {
  const { channelId, messageId } = req.params;
  const { userId } = req.body || {};
  const msg = await messageStore.getMessageById(messageId);
  if (!msg) return res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
  if (!canModifyMessage(userId, msg)) return res.status(403).json({ error: 'FORBIDDEN' });
  msg.content = '';
  msg.attachments = [];
  msg.deletedAt = Date.now();
  msg.deletedBy = userId || null;
  await messageStore.updateMessage(messageId, msg);
  io.to(`channel:${channelId}`).emit('message:deleted', { channelId, messageId, deletedAt: msg.deletedAt, deletedBy: msg.deletedBy });
  const latest = await messageStore.getMessages({ channelId, limit: 50 });
  io.to(`channel:${channelId}`).emit('messages:changed', { channelId, messages: latest.messages });
  return res.json({ ok: true });
});

app.post('/channels/:channelId/messages/:messageId/reactions', async (req, res) => {
  const { channelId, messageId } = req.params;
  const { userId, emoji } = req.body || {};
  if (userId && isRateLimited(`${userId}:reaction`, 5, 1000)) {
    return res.status(429).json({ error: 'RATE_LIMIT' });
  }
  const msg = await messageStore.getMessageById(messageId);
  if (!msg) return res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
  if (!emoji || !userId) return res.status(400).json({ error: 'INVALID_REACTION' });

  msg.reactions = normalizeReactions(msg.reactions);
  if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
  if (msg.reactions[emoji].includes(userId)) {
    msg.reactions[emoji] = msg.reactions[emoji].filter((id) => id !== userId);
    if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
  } else {
    msg.reactions[emoji].push(userId);
  }
  await messageStore.updateMessage(messageId, msg);
  io.to(`channel:${channelId}`).emit('message:reaction', { channelId, messageId, reactions: msg.reactions });
  const latest = await messageStore.getMessages({ channelId, limit: 50 });
  io.to(`channel:${channelId}`).emit('messages:changed', { channelId, messages: latest.messages });
  return res.json(msg);
});

app.get('/channels/:channelId/pins', async (req, res) => {
  const { channelId } = req.params;
  const pins = await messageStore.getPinnedMessages(channelId);
  return res.json(pins);
});

app.post('/channels/:channelId/pins', async (req, res) => {
  const { channelId } = req.params;
  const { userId, messageId, pinned } = req.body || {};
  const msg = await messageStore.getMessageById(messageId);
  if (!msg) return res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
  const user = userId ? findUserById(userId) : null;
  if (!user || (!user.isDeveloper && msg.authorId !== userId)) {
    return res.status(403).json({ error: 'FORBIDDEN' });
  }
  const shouldPin = pinned !== false;
  msg.pinned = shouldPin;
  msg.pinnedAt = shouldPin ? Date.now() : null;
  await messageStore.updateMessage(messageId, msg);
  io.to(`channel:${channelId}`).emit('channel:pinsUpdated', { channelId });
  io.to(`channel:${channelId}`).emit('message:updated', { channelId, message: msg });
  const latest = await messageStore.getMessages({ channelId, limit: 50 });
  io.to(`channel:${channelId}`).emit('messages:changed', { channelId, messages: latest.messages });
  return res.json(msg);
});

// --- Feedback ---
app.get('/api/feedback', async (req, res) => {
  const { type, status, q, limit, offset, sort } = req.query || {};
  const data = await feedbackStore.listFeedback({
    type: typeof type === 'string' && FEEDBACK_TYPES.has(type) ? type : undefined,
    status: typeof status === 'string' && FEEDBACK_STATUSES.has(status) ? status : undefined,
    q: typeof q === 'string' ? q : undefined,
    limit: typeof limit === 'string' ? Number(limit) : undefined,
    offset: typeof offset === 'string' ? Number(offset) : undefined,
    sort: typeof sort === 'string' && sort === 'old' ? 'old' : 'new'
  });
  return res.json(data);
});

app.get('/api/feedback/:id', async (req, res) => {
  const { id } = req.params;
  const item = await feedbackStore.getFeedbackById(id);
  if (!item) return res.status(404).json({ error: 'NOT_FOUND' });
  const comments = await feedbackStore.listComments(id);
  return res.json({ item, comments });
});

app.post('/api/feedback', async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { type, title, body } = req.body || {};
  if (!type || !FEEDBACK_TYPES.has(type)) {
    return res.status(400).json({ error: 'INVALID_TYPE' });
  }
  const safeTitle = typeof title === 'string' ? title.trim() : '';
  const safeBody = typeof body === 'string' ? body.trim() : '';
  if (safeTitle.length < 2 || safeTitle.length > 80) {
    return res.status(400).json({ error: 'INVALID_TITLE' });
  }
  if (safeBody.length < 2 || safeBody.length > 2000) {
    return res.status(400).json({ error: 'INVALID_BODY' });
  }
  if (isRateLimited(`${user.id}:feedback`, 1, 30000)) {
    return res.status(429).json({ error: 'RATE_LIMIT' });
  }
  const now = Date.now();
  const entry = {
    id: generateId(),
    type,
    status: 'new',
    title: safeTitle,
    body: safeBody,
    authorId: user.id,
    authorName: user.settings?.nickname || user.username || user.id,
    authorAvatarUrl: user.avatarUrl || null,
    createdAt: now,
    updatedAt: now
  };
  await feedbackStore.createFeedback(entry);
  emitFeedbackUpdated({ type: 'created', id: entry.id });
  return res.json(entry);
});

app.patch('/api/feedback/:id/status', async (req, res) => {
  const user = requireDevUser(req, res);
  if (!user) return;
  const { id } = req.params;
  const { status } = req.body || {};
  if (!status || !FEEDBACK_STATUSES.has(status)) {
    return res.status(400).json({ error: 'INVALID_STATUS' });
  }
  const existing = await feedbackStore.getFeedbackById(id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND' });
  const updatedAt = Date.now();
  await feedbackStore.updateFeedbackStatus(id, status, updatedAt);
  emitFeedbackUpdated({ type: 'status', id, status });
  return res.json({ ok: true });
});

app.delete('/api/feedback/:id', async (req, res) => {
  const user = requireDevUser(req, res);
  if (!user) return;
  const { id } = req.params;
  await feedbackStore.deleteFeedback(id);
  emitFeedbackUpdated({ type: 'deleted', id });
  return res.json({ ok: true });
});

app.post('/api/feedback/:id/comments', async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { id } = req.params;
  const { body } = req.body || {};
  const safeBody = typeof body === 'string' ? body.trim() : '';
  if (safeBody.length < 2 || safeBody.length > 1000) {
    return res.status(400).json({ error: 'INVALID_BODY' });
  }
  const existing = await feedbackStore.getFeedbackById(id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND' });
  const comment = {
    id: generateId(),
    feedbackId: id,
    authorId: user.id,
    authorName: user.settings?.nickname || user.username || user.id,
    authorAvatarUrl: user.avatarUrl || null,
    body: safeBody,
    createdAt: Date.now()
  };
  await feedbackStore.addComment(comment);
  emitFeedbackUpdated({ type: 'comment', id });
  return res.json(comment);
});

app.delete('/api/feedback/:id/comments/:commentId', async (req, res) => {
  const user = requireDevUser(req, res);
  if (!user) return;
  const { commentId } = req.params;
  await feedbackStore.deleteComment(commentId);
  emitFeedbackUpdated({ type: 'comment:deleted', id: req.params.id });
  return res.json({ ok: true });
});

// --- News ---
app.get('/news/posts', (_req, res) => {
  return res.json(newsPosts);
});

app.post('/news/posts', (req, res) => {
  const user = requireDevUser(req, res);
  if (!user) return;
  const { title, body, images, pinned, published } = req.body || {};
  if (!title || typeof title !== 'string') {
    return res.status(400).json({ error: 'INVALID_TITLE' });
  }
  const post = {
    id: generateId(),
    title: String(title),
    body: body ? String(body) : '',
    images: Array.isArray(images) ? images.slice(0, 10) : [],
    authorId: user.id,
    authorName: user.username,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    pinned: Boolean(pinned),
    published: published === undefined ? true : Boolean(published)
  };
  newsPosts.unshift(post);
  persistNews();
  emitNewsUpdated('created');
  return res.json(post);
});

app.patch('/news/posts/:id', (req, res) => {
  const user = requireDevUser(req, res);
  if (!user) return;
  const { id } = req.params;
  const post = newsPosts.find((p) => p.id === id);
  if (!post) return res.status(404).json({ error: 'NEWS_NOT_FOUND' });
  const { title, body, images, pinned, published } = req.body || {};
  if (title !== undefined) post.title = String(title);
  if (body !== undefined) post.body = String(body);
  if (images !== undefined) post.images = Array.isArray(images) ? images.slice(0, 10) : post.images;
  if (pinned !== undefined) post.pinned = Boolean(pinned);
  if (published !== undefined) post.published = Boolean(published);
  post.updatedAt = Date.now();
  persistNews();
  emitNewsUpdated('updated');
  return res.json(post);
});

app.delete('/news/posts/:id', (req, res) => {
  const user = requireDevUser(req, res);
  if (!user) return;
  const { id } = req.params;
  const existing = newsPosts.find((p) => p.id === id);
  if (!existing) return res.status(404).json({ error: 'NEWS_NOT_FOUND' });
  newsPosts = newsPosts.filter((p) => p.id !== id);
  persistNews();
  emitNewsUpdated('deleted');
  return res.json({ ok: true });
});

// --- Economy / Shop ---
app.get('/shop/state', (_req, res) => {
  return res.json(getShopStateSnapshot());
});

app.get('/shop/items', (_req, res) => {
  return res.json(getAllShopItems());
});

app.post('/shop/collections', (req, res) => {
  const { name, parentId, order, color } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'INVALID_COLLECTION_NAME' });
  }

  const safeParent = typeof parentId === 'string' && parentId.trim() ? parentId : null;
  const nextOrder = Number.isFinite(Number(order)) ? Number(order) : shopState.collections.length;

  const collection = {
    id: `col_${generateId().slice(0, 8)}`,
    name: name.trim(),
    order: nextOrder,
    archived: false,
    parentId: safeParent,
    color: typeof color === 'string' ? color : undefined
  };

  shopState.collections.push(collection);
  reorderCollection(collection.id, nextOrder);
  emitShopUpdated('collection:create');
  return res.json(collection);
});

app.patch('/shop/collections/:id', (req, res) => {
  const { id } = req.params;
  const collection = shopState.collections.find((c) => c.id === id);
  if (!collection) return res.status(404).json({ error: 'COLLECTION_NOT_FOUND' });

  const { name, archived, order, parentId, color } = req.body || {};
  if (typeof name === 'string' && name.trim()) collection.name = name.trim();
  if (typeof archived === 'boolean') collection.archived = archived;
  if (Number.isFinite(Number(order))) {
    reorderCollection(collection.id, Number(order));
  }
  if (typeof parentId !== 'undefined') {
    collection.parentId = typeof parentId === 'string' && parentId.trim() ? parentId : null;
  }
  if (typeof color === 'string') collection.color = color;

  normalizeCollectionOrders();
  emitShopUpdated('collection:update');
  return res.json(collection);
});

app.delete('/shop/collections/:id', (req, res) => {
  const { id } = req.params;
  const collection = shopState.collections.find((c) => c.id === id);
  if (!collection) return res.status(404).json({ error: 'COLLECTION_NOT_FOUND' });

  shopState.collections = shopState.collections.filter((c) => c.id !== id);
  shopState.items.forEach((item) => {
    if ((item.collectionId || null) === id) item.collectionId = null;
  });
  normalizeCollectionOrders();
  normalizeItemOrders(null);
  emitShopUpdated('collection:delete');
  return res.json({ ok: true });
});

app.post('/shop/items', (req, res) => {
  const { item, error } = createShopItem(req.body || {});
  if (error) return res.status(400).json({ error });
  return res.json(item);
});

app.post('/shop/custom-banner', (req, res) => {
  const { userId, title, imageUrl, price, rarity, isAnimated, animationClass, zoom, positionX, positionY, collectionId } = req.body || {};
  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: 'USER_ID_REQUIRED' });
  }
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });

  const { item, error } = createShopItem({
    type: 'banner',
    title,
    imageUrl,
    price,
    rarity,
    isAnimated,
    animationClass,
    zoom,
    positionX,
    positionY,
    collectionId,
    ownerId: userId,
    custom: true
  });

  if (error) return res.status(400).json({ error });
  logInfo('custom banner created', item.id, 'by', user.username);
  return res.json(item);
});

app.patch('/shop/items/:id', (req, res) => {
  const { id } = req.params;
  const item = shopState.items.find((entry) => entry.id === id);
  if (!item) return res.status(404).json({ error: 'ITEM_NOT_FOUND' });

  const { price, archived, collectionId, order } = req.body || {};
  const collectionProvided = Object.prototype.hasOwnProperty.call(req.body || {}, 'collectionId');
  const previousCollection = item.collectionId || null;

  if (Number.isFinite(Number(price)) && Number(price) >= 0) item.price = Number(price);
  if (typeof archived === 'boolean') item.archived = archived;
  if (collectionProvided) {
    item.collectionId = typeof collectionId === 'string' && collectionId.trim() ? collectionId : null;
  }
  if (Number.isFinite(Number(order))) item.order = Number(order);

  if (previousCollection !== (item.collectionId || null)) {
    if (!Number.isFinite(Number(order))) {
      item.order = getNextItemOrder(item.collectionId || null);
    }
    normalizeItemOrders(previousCollection);
    normalizeItemOrders(item.collectionId || null);
  } else if (Number.isFinite(Number(order))) {
    reorderItem(item.id, item.collectionId || null, Number(order));
  }

  emitShopUpdated('item:update');
  return res.json(item);
});

app.post('/rewards/daily', (req, res) => {
  const { userId } = req.body || {};
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  user.coins = (user.coins || 0) + 500;
  user.lastDailyClaim = new Date().toISOString();
  checkAchievements(user);
  persistUsers();
  emitUserUpdated(user.id);
  return res.json(toPublicUser(user));
});

app.post('/rewards/weekly', (req, res) => {
  const { userId } = req.body || {};
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  user.coins = (user.coins || 0) + 2000;
  user.lastWeeklyClaim = new Date().toISOString();
  checkAchievements(user);
  persistUsers();
  emitUserUpdated(user.id);
  return res.json(toPublicUser(user));
});

app.post('/shop/buy', (req, res) => {
  const { userId, itemId, price } = req.body || {};
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  const itemPrice = Number(price) || 0;
  if (user.coins < itemPrice) return res.status(400).json({ error: 'NO_COINS' });
  user.coins -= itemPrice;
  if (!user.inventory) user.inventory = [];
  if (!user.inventory.includes(itemId)) user.inventory.push(itemId);
  checkAchievements(user);
  persistUsers();
  emitUserUpdated(user.id);
  return res.json(toPublicUser(user));
});

app.post('/shop/equip', (req, res) => {
  const { userId, itemId, type } = req.body || {};
  const user = findUserById(userId);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  if (type === 'FRAME') user.activeFrameId = itemId;
  else user.activeBannerId = itemId;
  persistUsers();
  emitUserUpdated(user.id);
  return res.json(toPublicUser(user));
});

app.patch('/users/:id', (req, res) => {
  const { id } = req.params;
  const user = findUserById(id);
  if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });

  Object.keys(req.body || {}).forEach((key) => {
    if (SETTINGS_KEYS.has(key)) {
      user.settings = user.settings || defaultSettings(user.username);
      user.settings[key] = req.body[key];
    } else {
      user[key] = req.body[key];
    }
  });

  persistUsers();
  emitUserUpdated(user.id);
  return res.json(toPublicUser(user));
});

server.listen(port, () => {
  logInfo(`realtime server listening on ${port}`);
});
