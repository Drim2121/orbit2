import sqlite3 from 'sqlite3';
import fsp from 'fs/promises';
import path from 'path';
import os from 'os';

const run = (db, sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });

const get = (db, sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row || null);
    });
  });

const all = (db, sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });

const getDateKey = (ts = Date.now()) => new Date(ts).toISOString().slice(0, 10);

const ensureSet = (map, key) => {
  if (!map.has(key)) map.set(key, new Set());
  return map.get(key);
};

const removeFromMap = (map, key, userId) => {
  if (!key) return;
  const set = map.get(key);
  if (!set) return;
  set.delete(userId);
  if (set.size === 0) map.delete(key);
};

const createNoopStore = (enabled) => ({
  enabled,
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
  getNow: () => ({ onlineNow: 0, totalVoiceNow: 0, onlineByServer: {}, onlineByChannel: {}, voiceNow: {} }),
  getOnlineList: () => ([]),
  getOnlineNow: () => ({ connectionsTotal: 0, onlineUsersCount: 0, onlineUsers: [] }),
  getDaily: async () => ({ daily: [], channels: [] }),
  getSummary: async () => ({ today: null, last7: null, last30: null }),
  getEvents: async () => ([]),
  getEventsLive: async () => ([]),
  getMetricsNow: () => null,
  getMetricsHistory: async () => ([]),
  flush: async () => {},
  shutdown: async () => {}
});

export const createStatsStore = async ({
  enabled,
  dbPath = path.resolve('data', 'stats.sqlite'),
  flushIntervalMs = 3000
} = {}) => {
  if (!enabled) return createNoopStore(false);

  let db = null;
  try {
    await fsp.mkdir(path.dirname(dbPath), { recursive: true });
    db = new sqlite3.Database(dbPath);
    await run(db, 'PRAGMA journal_mode = WAL');
    await run(db, 'PRAGMA synchronous = NORMAL');
    await run(db, 'PRAGMA temp_store = MEMORY');
    await run(db, 'PRAGMA busy_timeout = 5000');

    await run(
      db,
      `CREATE TABLE IF NOT EXISTS daily_global (
        date TEXT PRIMARY KEY,
        messagesTotal INTEGER DEFAULT 0,
        voiceSecondsTotal INTEGER DEFAULT 0,
        joinsTotal INTEGER DEFAULT 0
      )`
    );
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS daily_active_users (
        date TEXT NOT NULL,
        userId TEXT NOT NULL,
        PRIMARY KEY (date, userId)
      )`
    );
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS daily_server_uniques (
        date TEXT NOT NULL,
        serverId TEXT NOT NULL,
        userId TEXT NOT NULL,
        PRIMARY KEY (date, serverId, userId)
      )`
    );
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS daily_channel_messages (
        date TEXT NOT NULL,
        channelId TEXT NOT NULL,
        messages INTEGER DEFAULT 0,
        PRIMARY KEY (date, channelId)
      )`
    );
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS stats_sessions_daily (
        day TEXT PRIMARY KEY,
        sessions_started INTEGER DEFAULT 0,
        sessions_ended INTEGER DEFAULT 0
      )`
    );
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS stats_session_users (
        day TEXT NOT NULL,
        userId TEXT NOT NULL,
        PRIMARY KEY (day, userId)
      )`
    );
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS stats_registrations_daily (
        day TEXT PRIMARY KEY,
        registrations INTEGER DEFAULT 0
      )`
    );
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS stats_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        ts INTEGER NOT NULL,
        userId TEXT NOT NULL,
        username TEXT NOT NULL,
        serverId TEXT,
        meta TEXT
      )`
    );
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_daily_global_date ON daily_global(date)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_daily_active_users_date ON daily_active_users(date)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_daily_server_uniques_date ON daily_server_uniques(date)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_daily_channel_messages_date ON daily_channel_messages(date)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_stats_sessions_daily_day ON stats_sessions_daily(day)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_stats_session_users_day ON stats_session_users(day)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_stats_registrations_daily_day ON stats_registrations_daily(day)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_events_ts ON stats_events(ts)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_events_type_ts ON stats_events(type, ts)');
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_events_user_ts ON stats_events(userId, ts)');
    await run(
      db,
      `CREATE TABLE IF NOT EXISTS stats_metrics_minute (
        bucket INTEGER PRIMARY KEY,
        avg_rss REAL DEFAULT 0,
        max_rss REAL DEFAULT 0,
        avg_cpu_percent REAL DEFAULT 0,
        max_cpu_percent REAL DEFAULT 0,
        avg_load1 REAL DEFAULT 0,
        max_load1 REAL DEFAULT 0,
        samples INTEGER DEFAULT 0
      )`
    );
    await run(db, 'CREATE INDEX IF NOT EXISTS idx_metrics_bucket ON stats_metrics_minute(bucket)');
  } catch (err) {
    console.error('[stats] failed to init sqlite:', err?.message || err);
    if (db) db.close();
    return createNoopStore(false);
  }

  const pendingGlobal = new Map();
  const pendingChannelMessages = new Map();
  const pendingDau = new Set();
  const pendingServerUniques = new Set();
  const pendingSessionsDaily = new Map();
  const pendingSessionUsers = new Set();
  const pendingRegistrationsDaily = new Map();
  const pendingEvents = [];
  const maxEventBatch = 300;
  const retentionDays = Number(process.env.STATS_EVENTS_RETENTION_DAYS || 30);
  const retentionMs = Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;

  const onlineUsers = new Map();
  const onlineByServer = new Map();
  const onlineByChannel = new Map();
  const voiceByChannel = new Map();
  const userPresence = new Map();
  const voiceSessions = new Map();
  const connectionsByUser = new Map();
  const socketToUser = new Map();
  let connectionsTotal = 0;
  let lastMetrics = null;
  let prevCpuUsage = process.cpuUsage();
  let prevCpuTime = process.hrtime.bigint();
  const metricsAgg = {
    bucket: 0,
    count: 0,
    sumRss: 0,
    maxRss: 0,
    sumCpu: 0,
    maxCpu: 0,
    sumLoad1: 0,
    maxLoad1: 0
  };

  const bumpGlobal = (date, key, value) => {
    if (!date) return;
    const entry = pendingGlobal.get(date) || { messagesTotal: 0, voiceSecondsTotal: 0, joinsTotal: 0 };
    entry[key] = (entry[key] || 0) + value;
    pendingGlobal.set(date, entry);
  };

  const bumpChannelMessages = (date, channelId, value) => {
    if (!date || !channelId) return;
    const key = `${date}|${channelId}`;
    pendingChannelMessages.set(key, (pendingChannelMessages.get(key) || 0) + value);
  };

  const bumpSessionsDaily = (date, key, value) => {
    if (!date) return;
    const entry = pendingSessionsDaily.get(date) || { sessions_started: 0, sessions_ended: 0 };
    entry[key] = (entry[key] || 0) + value;
    pendingSessionsDaily.set(date, entry);
  };

  const bumpRegistrationsDaily = (date, value) => {
    if (!date) return;
    pendingRegistrationsDaily.set(date, (pendingRegistrationsDaily.get(date) || 0) + value);
  };


  const markDau = (date, userId) => {
    if (!date || !userId) return;
    pendingDau.add(`${date}|${userId}`);
  };

  const markServerUnique = (date, serverId, userId) => {
    if (!date || !serverId || !userId) return;
    pendingServerUniques.add(`${date}|${serverId}|${userId}`);
  };

  const markSessionUnique = (date, userId) => {
    if (!date || !userId) return;
    pendingSessionUsers.add(`${date}|${userId}`);
  };

  const trackOnline = (userId, serverId, channelId, voiceChannelId) => {
    if (!userId) return;
    const onlineEntry = onlineUsers.get(userId);
    if (onlineEntry) {
      onlineEntry.lastSeenTs = Date.now();
    }
    const prev = userPresence.get(userId) || {};
    if (prev.serverId && prev.serverId !== serverId) removeFromMap(onlineByServer, prev.serverId, userId);
    if (prev.channelId && prev.channelId !== channelId) removeFromMap(onlineByChannel, prev.channelId, userId);
    if (prev.voiceChannelId && prev.voiceChannelId !== voiceChannelId) removeFromMap(voiceByChannel, prev.voiceChannelId, userId);
    if (serverId) ensureSet(onlineByServer, serverId).add(userId);
    if (channelId) ensureSet(onlineByChannel, channelId).add(userId);
    if (voiceChannelId) ensureSet(voiceByChannel, voiceChannelId).add(userId);
    userPresence.set(userId, {
      serverId: serverId ?? prev.serverId ?? null,
      channelId: channelId ?? prev.channelId ?? null,
      voiceChannelId: voiceChannelId ?? prev.voiceChannelId ?? null
    });
    markDau(getDateKey(), userId);
  };

  const trackSocketConnect = (socketId) => {
    if (!socketId || socketToUser.has(socketId)) return;
    socketToUser.set(socketId, null);
    connectionsTotal += 1;
    if (process.env.NODE_ENV !== 'production') {
      console.info('[stats][socket]', 'connect', socketId, 'total', connectionsTotal);
    }
  };

  const trackSocketIdentify = (socketId, userId, username) => {
    if (!socketId || !userId) return;
    const now = Date.now();
    if (!socketToUser.has(socketId)) {
      trackSocketConnect(socketId);
    }
    const previousUser = socketToUser.get(socketId) || null;
    if (previousUser === userId) {
      const existing = onlineUsers.get(userId);
      if (existing) {
        existing.lastSeenTs = now;
        existing.username = username || existing.username;
      }
      if (process.env.NODE_ENV !== 'production') {
        console.info('[stats][socket]', 'identify', socketId, userId, 'total', connectionsTotal);
      }
      return;
    }

    if (previousUser) {
      const previousEntry = onlineUsers.get(previousUser);
      const prevCount = connectionsByUser.get(previousUser) || 0;
      const nextCount = Math.max(0, prevCount - 1);
      if (nextCount === 0) {
        connectionsByUser.delete(previousUser);
        onlineUsers.delete(previousUser);
        trackOffline(previousUser);
        onSessionEnd(previousUser, Date.now(), previousEntry?.username || String(previousUser));
      } else {
        connectionsByUser.set(previousUser, nextCount);
        const existing = onlineUsers.get(previousUser);
        if (existing) existing.connections = nextCount;
      }
    }

    socketToUser.set(socketId, userId);
    const prev = connectionsByUser.get(userId) || 0;
    const next = prev + 1;
    connectionsByUser.set(userId, next);
    const existing = onlineUsers.get(userId);
    if (existing) {
      onlineUsers.set(userId, {
        ...existing,
        username: username || existing.username,
        lastSeenTs: now,
        connections: next
      });
    } else {
      onlineUsers.set(userId, {
        userId,
        username: username || String(userId),
        firstSeenTs: now,
        lastSeenTs: now,
        connections: next
      });
    }
    trackOnline(userId);
    if (prev === 0) {
      onSessionStart(userId, Date.now(), username);
    }
    if (process.env.NODE_ENV !== 'production') {
      console.info('[stats][socket]', 'identify', socketId, userId, 'total', connectionsTotal, 'users', connectionsByUser.size);
    }
  };

  const trackSocketDisconnect = (socketId) => {
    if (!socketId) return;
    const userId = socketToUser.get(socketId) || null;
    socketToUser.delete(socketId);
    if (connectionsTotal > 0) connectionsTotal -= 1;
    if (userId) {
      const existingEntry = onlineUsers.get(userId);
      const prev = connectionsByUser.get(userId) || 0;
      const next = Math.max(0, prev - 1);
      if (next === 0) {
        connectionsByUser.delete(userId);
        onlineUsers.delete(userId);
        trackOffline(userId);
        onSessionEnd(userId, Date.now(), existingEntry?.username || String(userId));
      } else {
        connectionsByUser.set(userId, next);
        const existing = onlineUsers.get(userId);
        if (existing) {
          existing.connections = next;
          existing.lastSeenTs = Date.now();
        }
      }
    }
    if (process.env.NODE_ENV !== 'production') {
      console.info('[stats][socket]', 'disconnect', socketId, userId || '-', 'total', connectionsTotal, 'users', connectionsByUser.size);
    }
  };

  const trackOffline = (userId) => {
    if (!userId) return;
    const prev = userPresence.get(userId);
    if (prev?.voiceChannelId) {
      trackVoiceLeave(userId, prev.voiceChannelId);
    }
    onlineUsers.delete(userId);
    removeFromMap(onlineByServer, prev?.serverId, userId);
    removeFromMap(onlineByChannel, prev?.channelId, userId);
    removeFromMap(voiceByChannel, prev?.voiceChannelId, userId);
    userPresence.delete(userId);
  };

  const trackJoinServer = (userId, serverId) => {
    if (!userId || !serverId) return;
    const date = getDateKey();
    bumpGlobal(date, 'joinsTotal', 1);
    markServerUnique(date, serverId, userId);
    markDau(date, userId);
    trackOnline(userId, serverId);
  };

  const trackJoinChannel = (userId, channelId, serverId) => {
    if (!userId) return;
    const prev = userPresence.get(userId) || {};
    if (prev.channelId && prev.channelId !== channelId) {
      removeFromMap(onlineByChannel, prev.channelId, userId);
    }
    if (channelId) ensureSet(onlineByChannel, channelId).add(userId);
    if (serverId) {
      if (prev.serverId && prev.serverId !== serverId) {
        trackJoinServer(userId, serverId);
      } else if (!prev.serverId) {
        trackJoinServer(userId, serverId);
      }
    }
    userPresence.set(userId, {
      serverId: serverId ?? prev.serverId ?? null,
      channelId: channelId ?? null,
      voiceChannelId: prev.voiceChannelId ?? null
    });
    markDau(getDateKey(), userId);
    trackOnline(userId);
  };

  const trackMessage = (userId, channelId, serverId) => {
    const date = getDateKey();
    bumpGlobal(date, 'messagesTotal', 1);
    bumpChannelMessages(date, channelId, 1);
    markDau(date, userId);
    if (serverId) markServerUnique(date, serverId, userId);
  };

  const trackVoiceJoin = (userId, channelId) => {
    if (!userId || !channelId) return;
    voiceSessions.set(userId, { channelId, ts: Date.now() });
    ensureSet(voiceByChannel, channelId).add(userId);
    const prev = userPresence.get(userId) || {};
    userPresence.set(userId, {
      serverId: prev.serverId ?? null,
      channelId: prev.channelId ?? null,
      voiceChannelId: channelId
    });
    markDau(getDateKey(), userId);
  };

  const trackVoiceLeave = (userId, channelId) => {
    if (!userId) return;
    const session = voiceSessions.get(userId);
    voiceSessions.delete(userId);
    const targetChannel = channelId || session?.channelId;
    if (targetChannel) removeFromMap(voiceByChannel, targetChannel, userId);
    const prev = userPresence.get(userId) || {};
    userPresence.set(userId, {
      serverId: prev.serverId ?? null,
      channelId: prev.channelId ?? null,
      voiceChannelId: null
    });
    if (!session?.ts) return;
    const seconds = Math.max(0, Math.round((Date.now() - session.ts) / 1000));
    if (seconds <= 0) return;
    const date = getDateKey();
    bumpGlobal(date, 'voiceSecondsTotal', seconds);
  };

  const onSessionStart = (userId, ts = Date.now(), username) => {
    const date = getDateKey(ts);
    bumpSessionsDaily(date, 'sessions_started', 1);
    markSessionUnique(date, userId);
    markDau(date, userId);
    logEvent('session_start', userId, username || String(userId), null, null, ts);
  };

  const onSessionEnd = (userId, ts = Date.now(), username) => {
    const date = getDateKey(ts);
    bumpSessionsDaily(date, 'sessions_ended', 1);
    if (userId) {
      logEvent('session_end', userId, username || String(userId), null, null, ts);
    }
  };

  const onRegister = (userId, ts = Date.now(), username) => {
    const date = getDateKey(ts);
    bumpRegistrationsDaily(date, 1);
    markDau(date, userId);
    logEvent('register', userId, username || String(userId), null, null, ts);
  };

  const logEvent = (type, userId, username, serverId, meta, ts = Date.now()) => {
    if (!type || !userId || !username) return;
    pendingEvents.push({
      type,
      ts,
      userId,
      username,
      serverId: serverId || null,
      meta: meta ? JSON.stringify(meta) : null
    });
  };

  const getNow = () => {
    const mapToCounts = (map) => {
      const out = {};
      for (const [key, set] of map.entries()) {
        out[key] = set.size;
      }
      return out;
    };
    const voiceNow = mapToCounts(voiceByChannel);
    const totalVoiceNow = Object.values(voiceNow).reduce((sum, v) => sum + v, 0);
    return {
      onlineNow: onlineUsers.size,
      onlineByServer: mapToCounts(onlineByServer),
      onlineByChannel: mapToCounts(onlineByChannel),
      voiceNow,
      totalVoiceNow
    };
  };

  const getOnlineList = (limit = 500) => {
    const limitClamped = Math.max(1, Math.min(500, Number(limit) || 500));
    const rows = Array.from(onlineUsers.values());
    rows.sort((a, b) => (b.lastSeenTs || 0) - (a.lastSeenTs || 0));
    return rows.slice(0, limitClamped);
  };

  const getOnlineNow = (limit = 500) => {
    const users = getOnlineList(limit);
    return {
      connectionsTotal,
      onlineUsersCount: connectionsByUser.size,
      onlineUsers: users
    };
  };

  const updateMetrics = () => {
    const now = Date.now();
    const mem = process.memoryUsage();
    const cpuUsage = process.cpuUsage();
    const cpuTime = process.hrtime.bigint();
    const cpuDeltaUs = (cpuUsage.user + cpuUsage.system) - (prevCpuUsage.user + prevCpuUsage.system);
    const elapsedMs = Number(cpuTime - prevCpuTime) / 1_000_000;
    const cpuPercent = elapsedMs > 0 ? (cpuDeltaUs / (elapsedMs * 1000)) * 100 : 0;
    prevCpuUsage = cpuUsage;
    prevCpuTime = cpuTime;

    const load = os.loadavg();
    const totalmem = os.totalmem();
    const freemem = os.freemem();

    lastMetrics = {
      ts: now,
      uptime: process.uptime(),
      cpuPercent,
      memory: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal,
        external: mem.external
      },
      system: {
        load1: load[0] || 0,
        load5: load[1] || 0,
        load15: load[2] || 0,
        totalmem,
        freemem
      }
    };

    const bucket = Math.floor(now / 60000) * 60000;
    if (metricsAgg.bucket !== bucket) {
      metricsAgg.bucket = bucket;
      metricsAgg.count = 0;
      metricsAgg.sumRss = 0;
      metricsAgg.maxRss = 0;
      metricsAgg.sumCpu = 0;
      metricsAgg.maxCpu = 0;
      metricsAgg.sumLoad1 = 0;
      metricsAgg.maxLoad1 = 0;
    }

    metricsAgg.count += 1;
    metricsAgg.sumRss += mem.rss;
    metricsAgg.maxRss = Math.max(metricsAgg.maxRss, mem.rss);
    metricsAgg.sumCpu += cpuPercent;
    metricsAgg.maxCpu = Math.max(metricsAgg.maxCpu, cpuPercent);
    metricsAgg.sumLoad1 += load[0] || 0;
    metricsAgg.maxLoad1 = Math.max(metricsAgg.maxLoad1, load[0] || 0);
  };

  const flushMetrics = async () => {
    if (!db || metricsAgg.count === 0) return;
    const avgRss = metricsAgg.sumRss / metricsAgg.count;
    const avgCpu = metricsAgg.sumCpu / metricsAgg.count;
    const avgLoad1 = metricsAgg.sumLoad1 / metricsAgg.count;
    await run(
      db,
      `INSERT INTO stats_metrics_minute (bucket, avg_rss, max_rss, avg_cpu_percent, max_cpu_percent, avg_load1, max_load1, samples)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(bucket) DO UPDATE SET
         avg_rss = (avg_rss * samples + excluded.avg_rss * excluded.samples) / (samples + excluded.samples),
         max_rss = MAX(max_rss, excluded.max_rss),
         avg_cpu_percent = (avg_cpu_percent * samples + excluded.avg_cpu_percent * excluded.samples) / (samples + excluded.samples),
         max_cpu_percent = MAX(max_cpu_percent, excluded.max_cpu_percent),
         avg_load1 = (avg_load1 * samples + excluded.avg_load1 * excluded.samples) / (samples + excluded.samples),
         max_load1 = MAX(max_load1, excluded.max_load1),
         samples = samples + excluded.samples`,
      [
        metricsAgg.bucket,
        avgRss,
        metricsAgg.maxRss,
        avgCpu,
        metricsAgg.maxCpu,
        avgLoad1,
        metricsAgg.maxLoad1,
        metricsAgg.count
      ]
    );
  };

  const getMetricsNow = () => lastMetrics;

  const getMetricsHistory = async (from, to) => {
    if (!db) return [];
    const fromKey = from ? Date.parse(from) : Date.now() - 60 * 60 * 1000;
    const toKey = to ? Date.parse(to) + 24 * 60 * 60 * 1000 - 1 : Date.now();
    const rows = await all(
      db,
      `SELECT bucket, avg_rss, max_rss, avg_cpu_percent, max_cpu_percent, avg_load1, max_load1, samples
       FROM stats_metrics_minute
       WHERE bucket BETWEEN ? AND ?
       ORDER BY bucket DESC`,
      [fromKey, toKey]
    );
    return rows;
  };

  const flush = async () => {
    if (!db) return;
    if (
      pendingGlobal.size === 0 &&
      pendingChannelMessages.size === 0 &&
      pendingDau.size === 0 &&
      pendingServerUniques.size === 0 &&
      pendingSessionsDaily.size === 0 &&
      pendingSessionUsers.size === 0 &&
      pendingRegistrationsDaily.size === 0 &&
      pendingEvents.length === 0
    ) {
      return;
    }

    try {
      await run(db, 'BEGIN');
      for (const [date, entry] of pendingGlobal.entries()) {
        await run(
          db,
          `INSERT INTO daily_global (date, messagesTotal, voiceSecondsTotal, joinsTotal)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(date) DO UPDATE SET
             messagesTotal = messagesTotal + excluded.messagesTotal,
             voiceSecondsTotal = voiceSecondsTotal + excluded.voiceSecondsTotal,
             joinsTotal = joinsTotal + excluded.joinsTotal`,
          [date, entry.messagesTotal || 0, entry.voiceSecondsTotal || 0, entry.joinsTotal || 0]
        );
      }

      for (const key of pendingDau.values()) {
        const [date, userId] = key.split('|');
        await run(
          db,
          `INSERT OR IGNORE INTO daily_active_users (date, userId) VALUES (?, ?)`,
          [date, userId]
        );
      }

      for (const key of pendingServerUniques.values()) {
        const [date, serverId, userId] = key.split('|');
        await run(
          db,
          `INSERT OR IGNORE INTO daily_server_uniques (date, serverId, userId) VALUES (?, ?, ?)`,
          [date, serverId, userId]
        );
      }

      for (const [date, entry] of pendingSessionsDaily.entries()) {
        await run(
          db,
          `INSERT INTO stats_sessions_daily (day, sessions_started, sessions_ended)
           VALUES (?, ?, ?)
           ON CONFLICT(day) DO UPDATE SET
             sessions_started = sessions_started + excluded.sessions_started,
             sessions_ended = sessions_ended + excluded.sessions_ended`,
          [date, entry.sessions_started || 0, entry.sessions_ended || 0]
        );
      }

      for (const key of pendingSessionUsers.values()) {
        const [date, userId] = key.split('|');
        await run(
          db,
          `INSERT OR IGNORE INTO stats_session_users (day, userId) VALUES (?, ?)`,
          [date, userId]
        );
      }

      for (const [date, count] of pendingRegistrationsDaily.entries()) {
        await run(
          db,
          `INSERT INTO stats_registrations_daily (day, registrations)
           VALUES (?, ?)
           ON CONFLICT(day) DO UPDATE SET
             registrations = registrations + excluded.registrations`,
          [date, count]
        );
      }

      if (pendingEvents.length > 0) {
        for (const batch of chunkArray(pendingEvents, maxEventBatch)) {
          const stmtValues = [];
          const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?)').join(',');
          batch.forEach((e) => {
            stmtValues.push(e.type, e.ts, e.userId, e.username, e.serverId, e.meta);
          });
          await run(
            db,
            `INSERT INTO stats_events (type, ts, userId, username, serverId, meta) VALUES ${placeholders}`,
            stmtValues
          );
        }
      }

      for (const [key, count] of pendingChannelMessages.entries()) {
        const [date, channelId] = key.split('|');
        await run(
          db,
          `INSERT INTO daily_channel_messages (date, channelId, messages)
           VALUES (?, ?, ?)
           ON CONFLICT(date, channelId) DO UPDATE SET
             messages = messages + excluded.messages`,
          [date, channelId, count]
        );
      }

      await run(db, 'COMMIT');

      pendingGlobal.clear();
      pendingChannelMessages.clear();
      pendingDau.clear();
      pendingServerUniques.clear();
      pendingSessionsDaily.clear();
      pendingSessionUsers.clear();
      pendingRegistrationsDaily.clear();
      pendingEvents.length = 0;
    } catch (err) {
      try {
        await run(db, 'ROLLBACK');
      } catch {}
      console.error('[stats] flush failed:', err?.message || err);
    }
  };

  const getDaily = async (from, to) => {
    const fromKey = from || getDateKey(Date.now() - 6 * 24 * 60 * 60 * 1000);
    const toKey = to || getDateKey();
    const daily = await all(
      db,
      `SELECT date, messagesTotal, voiceSecondsTotal, joinsTotal FROM daily_global
       WHERE date BETWEEN ? AND ? ORDER BY date DESC`,
      [fromKey, toKey]
    );
    const channels = await all(
      db,
      `SELECT channelId, SUM(messages) as messages FROM daily_channel_messages
       WHERE date BETWEEN ? AND ? GROUP BY channelId ORDER BY messages DESC LIMIT 10`,
      [fromKey, toKey]
    );
    return { daily, channels };
  };

  const getSummaryRange = async (days) => {
    const toKey = getDateKey();
    const fromKey = getDateKey(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
    const row = await get(
      db,
      `SELECT
         COALESCE(SUM(messagesTotal), 0) AS messagesTotal,
         COALESCE(SUM(voiceSecondsTotal), 0) AS voiceSecondsTotal,
         COALESCE(SUM(joinsTotal), 0) AS joinsTotal
       FROM daily_global WHERE date BETWEEN ? AND ?`,
      [fromKey, toKey]
    );
    const dauRow = await get(
      db,
      `SELECT COUNT(*) as dau FROM daily_active_users WHERE date BETWEEN ? AND ?`,
      [fromKey, toKey]
    );
    return {
      from: fromKey,
      to: toKey,
      dau: dauRow?.dau || 0,
      messagesTotal: row?.messagesTotal || 0,
      voiceSecondsTotal: row?.voiceSecondsTotal || 0,
      joinsTotal: row?.joinsTotal || 0
    };
  };

  const getSessionsDaily = async (from, to) => {
    const fromKey = from || getDateKey(Date.now() - 6 * 24 * 60 * 60 * 1000);
    const toKey = to || getDateKey();
    const rows = await all(
      db,
      `SELECT day,
         sessions_started as sessionsStarted,
         sessions_ended as sessionsEnded,
         (SELECT COUNT(*) FROM stats_session_users u WHERE u.day = s.day) as uniqueUsers
       FROM stats_sessions_daily s
       WHERE day BETWEEN ? AND ? ORDER BY day DESC`,
      [fromKey, toKey]
    );
    return rows;
  };

  const getRegistrationsDaily = async (from, to) => {
    const fromKey = from || getDateKey(Date.now() - 6 * 24 * 60 * 60 * 1000);
    const toKey = to || getDateKey();
    const rows = await all(
      db,
      `SELECT day, registrations FROM stats_registrations_daily
       WHERE day BETWEEN ? AND ? ORDER BY day DESC`,
      [fromKey, toKey]
    );
    return rows;
  };

  const getSessionsSummaryRange = async (days) => {
    const toKey = getDateKey();
    const fromKey = getDateKey(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
    const row = await get(
      db,
      `SELECT
         COALESCE(SUM(sessions_started), 0) AS sessionsStarted,
         COALESCE(SUM(sessions_ended), 0) AS sessionsEnded
       FROM stats_sessions_daily WHERE day BETWEEN ? AND ?`,
      [fromKey, toKey]
    );
    const uniqueRow = await get(
      db,
      `SELECT COUNT(*) as uniqueUsers FROM stats_session_users WHERE day BETWEEN ? AND ?`,
      [fromKey, toKey]
    );
    return {
      from: fromKey,
      to: toKey,
      sessionsStarted: row?.sessionsStarted || 0,
      sessionsEnded: row?.sessionsEnded || 0,
      uniqueUsers: uniqueRow?.uniqueUsers || 0
    };
  };

  const getRegistrationsSummaryRange = async (days) => {
    const toKey = getDateKey();
    const fromKey = getDateKey(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
    const row = await get(
      db,
      `SELECT COALESCE(SUM(registrations), 0) AS registrations
       FROM stats_registrations_daily WHERE day BETWEEN ? AND ?`,
      [fromKey, toKey]
    );
    return {
      from: fromKey,
      to: toKey,
      registrations: row?.registrations || 0
    };
  };

  const getSummary = async () => {
    const today = await getSummaryRange(1);
    const last7 = await getSummaryRange(7);
    const last30 = await getSummaryRange(30);
    const sessionsToday = await getSessionsSummaryRange(1);
    const sessions7 = await getSessionsSummaryRange(7);
    const sessions30 = await getSessionsSummaryRange(30);
    const regToday = await getRegistrationsSummaryRange(1);
    const reg7 = await getRegistrationsSummaryRange(7);
    const reg30 = await getRegistrationsSummaryRange(30);
    return {
      today,
      last7,
      last30,
      sessions: { today: sessionsToday, last7: sessions7, last30: sessions30 },
      registrations: { today: regToday, last7: reg7, last30: reg30 }
    };
  };

  const getEvents = async ({ types, from, to, limit = 200, beforeTs } = {}) => {
    const limitClamped = Math.max(1, Math.min(500, Number(limit) || 200));
    const params = [];
    const where = [];
    if (types?.length) {
      where.push(`type IN (${types.map(() => '?').join(',')})`);
      params.push(...types);
    }
    if (from) {
      where.push('ts >= ?');
      params.push(Date.parse(from));
    }
    if (to) {
      where.push('ts <= ?');
      params.push(Date.parse(to) + 24 * 60 * 60 * 1000 - 1);
    }
    if (beforeTs) {
      where.push('ts < ?');
      params.push(Number(beforeTs));
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await all(
      db,
      `SELECT id, type, ts, userId, username, serverId, meta
       FROM stats_events ${clause}
       ORDER BY ts DESC
       LIMIT ?`,
      [...params, limitClamped]
    );
    return rows;
  };

  const getEventsLive = async ({ types, afterTs, limit = 200 } = {}) => {
    const limitClamped = Math.max(1, Math.min(500, Number(limit) || 200));
    const params = [];
    const where = [];
    if (types?.length) {
      where.push(`type IN (${types.map(() => '?').join(',')})`);
      params.push(...types);
    }
    if (afterTs) {
      where.push('ts > ?');
      params.push(Number(afterTs));
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await all(
      db,
      `SELECT id, type, ts, userId, username, serverId, meta
       FROM stats_events ${clause}
       ORDER BY ts DESC
       LIMIT ?`,
      [...params, limitClamped]
    );
    return rows;
  };

  const cleanupEvents = async () => {
    if (!db) return;
    const cutoff = Date.now() - retentionMs;
    try {
      await run(db, `DELETE FROM stats_events WHERE ts < ?`, [cutoff]);
    } catch (err) {
      console.error('[stats] events cleanup failed:', err?.message || err);
    }
  };

  await cleanupEvents();
  updateMetrics();

  const interval = setInterval(() => {
    flush().catch(() => {});
  }, flushIntervalMs);
  const metricsInterval = setInterval(() => {
    updateMetrics();
  }, 5000);
  const metricsFlushInterval = setInterval(() => {
    flushMetrics().catch(() => {});
  }, 30000);
  const cleanupInterval = setInterval(() => {
    cleanupEvents().catch(() => {});
  }, 24 * 60 * 60 * 1000);

  const shutdown = async () => {
    clearInterval(interval);
    clearInterval(metricsInterval);
    clearInterval(metricsFlushInterval);
    clearInterval(cleanupInterval);
    await flushMetrics();
    await flush();
    db.close();
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  if (process.env.NODE_ENV !== 'production') {
    console.info('[stats] enabled', dbPath);
  }

  return {
    enabled: true,
    trackOnline,
    trackOffline,
    trackSocketConnect,
    trackSocketIdentify,
    trackSocketDisconnect,
    trackJoinServer,
    trackJoinChannel,
    trackMessage,
    trackVoiceJoin,
    trackVoiceLeave,
    onSessionStart,
    onSessionEnd,
    onRegister,
    logEvent,
    getNow,
    getOnlineList,
    getOnlineNow,
    getDaily,
    getSessionsDaily,
    getRegistrationsDaily,
    getSummary,
    getEvents,
    getEventsLive,
    getMetricsNow,
    getMetricsHistory,
    flush,
    shutdown
  };
};

const chunkArray = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) {
    out.push(list.slice(i, i + size));
  }
  return out;
};
