import sqlite3 from 'sqlite3';
import fsp from 'fs/promises';
import path from 'path';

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

const toMessage = (row) => {
  if (!row) return null;
  let msg = null;
  try {
    msg = row.payload ? JSON.parse(row.payload) : null;
  } catch {
    msg = null;
  }
  if (!msg || typeof msg !== 'object') {
    msg = {
      id: row.id,
      channelId: row.channelId,
      authorId: row.userId,
      content: row.content || '',
      createdAt: new Date(row.createdAt).toISOString()
    };
  } else {
    if (!msg.createdAt) msg.createdAt = new Date(row.createdAt).toISOString();
    if (!msg.channelId) msg.channelId = row.channelId;
    if (!msg.authorId) msg.authorId = row.userId;
    if (msg.content === undefined) msg.content = row.content || '';
  }
  return msg;
};

const ensureColumns = async (db) => {
  const columns = await all(db, 'PRAGMA table_info(messages)');
  const colNames = new Set(columns.map((c) => c.name));
  if (!colNames.has('serverId')) await run(db, 'ALTER TABLE messages ADD COLUMN serverId TEXT');
  if (!colNames.has('pinned')) await run(db, 'ALTER TABLE messages ADD COLUMN pinned INTEGER DEFAULT 0');
  if (!colNames.has('pinnedAt')) await run(db, 'ALTER TABLE messages ADD COLUMN pinnedAt INTEGER');
  if (!colNames.has('deletedAt')) await run(db, 'ALTER TABLE messages ADD COLUMN deletedAt INTEGER');
  if (!colNames.has('payload')) await run(db, 'ALTER TABLE messages ADD COLUMN payload TEXT');
};

export const createMessageStore = async (dbPath) => {
  await fsp.mkdir(path.dirname(dbPath), { recursive: true });
  const db = new sqlite3.Database(dbPath);
  await run(db, 'PRAGMA journal_mode = WAL');
  await run(db, 'PRAGMA synchronous = NORMAL');
  await run(db, 'PRAGMA temp_store = MEMORY');
  await run(db, 'PRAGMA busy_timeout = 5000');
  await run(
    db,
    `CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      channelId TEXT NOT NULL,
      serverId TEXT NULL,
      userId TEXT NOT NULL,
      content TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      pinned INTEGER DEFAULT 0,
      pinnedAt INTEGER,
      deletedAt INTEGER,
      payload TEXT NOT NULL
    )`
  );
  await ensureColumns(db);
  await run(db, 'CREATE INDEX IF NOT EXISTS idx_messages_channel_createdAt ON messages(channelId, createdAt)');
  await run(db, 'CREATE INDEX IF NOT EXISTS idx_messages_server_createdAt ON messages(serverId, createdAt)');

  const insertMessage = async (msg) => {
    const createdAtMs = Number.isFinite(Number(msg.createdAtMs))
      ? Number(msg.createdAtMs)
      : Number.isFinite(Date.parse(msg.createdAt))
        ? Date.parse(msg.createdAt)
        : Date.now();
    const payload = JSON.stringify(msg);
    await run(
      db,
      `INSERT OR REPLACE INTO messages (id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        msg.id,
        msg.channelId,
        msg.serverId || null,
        msg.authorId,
        msg.content || '',
        createdAtMs,
        msg.pinned ? 1 : 0,
        msg.pinnedAt || null,
        msg.deletedAt || null,
        payload
      ]
    );
  };

  const updateMessage = async (messageId, msg) => {
    const payload = JSON.stringify(msg);
    await run(
      db,
      `UPDATE messages
       SET content = ?, pinned = ?, pinnedAt = ?, deletedAt = ?, payload = ?
       WHERE id = ?`,
      [
        msg.content || '',
        msg.pinned ? 1 : 0,
        msg.pinnedAt || null,
        msg.deletedAt || null,
        payload,
        messageId
      ]
    );
  };

  const getMessageById = async (messageId) => {
    const row = await get(
      db,
      'SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload FROM messages WHERE id = ?',
      [messageId]
    );
    return toMessage(row);
  };

  const getMessages = async ({ channelId, limit = 50, before = null }) => {
    const params = [channelId];
    let sql =
      'SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload FROM messages WHERE channelId = ?';
    if (before && typeof before === 'object' && before.createdAt && before.id) {
      sql += ' AND (createdAt < ? OR (createdAt = ? AND id < ?))';
      params.push(before.createdAt, before.createdAt, before.id);
    } else if (before && typeof before === 'string' && before.includes(':')) {
      const [createdAtRaw, id] = before.split(':');
      const createdAt = Number(createdAtRaw);
      if (Number.isFinite(createdAt) && id) {
        sql += ' AND (createdAt < ? OR (createdAt = ? AND id < ?))';
        params.push(createdAt, createdAt, id);
      }
    } else if (before && Number.isFinite(Number(before))) {
      sql += ' AND createdAt < ?';
      params.push(Number(before));
    }
    sql += ' ORDER BY createdAt DESC, id DESC LIMIT ?';
    params.push(limit);
    const rows = await all(db, sql, params);
    const messages = rows.map(toMessage).reverse();
    const last = rows[rows.length - 1];
    const nextCursor = last ? `${last.createdAt}:${last.id}` : null;
    return { messages, nextCursor };
  };

  const getMessagesAround = async (channelId, messageId, limit = 30) => {
    const targetRow = await get(
      db,
      'SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload FROM messages WHERE id = ? AND channelId = ?',
      [messageId, channelId]
    );
    if (!targetRow) return { before: [], target: null, after: [] };
    const target = toMessage(targetRow);
    const half = Math.floor(limit / 2);
    const beforeRows = await all(
      db,
      'SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload FROM messages WHERE channelId = ? AND createdAt < ? ORDER BY createdAt DESC LIMIT ?',
      [channelId, targetRow.createdAt, half]
    );
    const afterRows = await all(
      db,
      'SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload FROM messages WHERE channelId = ? AND createdAt > ? ORDER BY createdAt ASC LIMIT ?',
      [channelId, targetRow.createdAt, half]
    );
    return {
      before: beforeRows.map(toMessage).reverse(),
      target,
      after: afterRows.map(toMessage)
    };
  };

  const searchChannelMessages = async (channelId, q, limit = 50) => {
    const rows = await all(
      db,
      `SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload
       FROM messages
       WHERE channelId = ? AND deletedAt IS NULL AND LOWER(content) LIKE LOWER(?)
       ORDER BY createdAt DESC
       LIMIT ?`,
      [channelId, `%${q}%`, limit]
    );
    return rows.map(toMessage);
  };

  const searchMessagesGlobal = async (serverIds, q, limit = 100) => {
    if (!Array.isArray(serverIds) || serverIds.length === 0) return [];
    const placeholders = serverIds.map(() => '?').join(',');
    const rows = await all(
      db,
      `SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload
       FROM messages
       WHERE serverId IN (${placeholders}) AND deletedAt IS NULL AND LOWER(content) LIKE LOWER(?)
       ORDER BY createdAt DESC
       LIMIT ?`,
      [...serverIds, `%${q}%`, limit]
    );
    return rows.map((row) => ({
      message: toMessage(row),
      channelId: row.channelId,
      serverId: row.serverId
    }));
  };

  const getPinnedMessages = async (channelId) => {
    const rows = await all(
      db,
      `SELECT id, channelId, serverId, userId, content, createdAt, pinned, pinnedAt, deletedAt, payload
       FROM messages
       WHERE channelId = ? AND pinned = 1
       ORDER BY pinnedAt DESC`,
      [channelId]
    );
    return rows.map(toMessage);
  };

  const countMessages = async () => {
    const row = await get(db, 'SELECT COUNT(*) as count FROM messages');
    return row?.count || 0;
  };

  return {
    insertMessage,
    updateMessage,
    getMessages,
    getMessageById,
    getMessagesAround,
    searchChannelMessages,
    searchMessagesGlobal,
    getPinnedMessages,
    countMessages
  };
};
