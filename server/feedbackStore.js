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

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const createFeedbackStore = async (dbPath) => {
  await fsp.mkdir(path.dirname(dbPath), { recursive: true });
  const db = new sqlite3.Database(dbPath);
  await run(db, 'PRAGMA journal_mode = WAL');
  await run(db, 'PRAGMA synchronous = NORMAL');
  await run(db, 'PRAGMA temp_store = MEMORY');
  await run(db, 'PRAGMA busy_timeout = 5000');

  await run(
    db,
    `CREATE TABLE IF NOT EXISTS feedback (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      authorId TEXT NOT NULL,
      authorName TEXT NOT NULL,
      authorAvatarUrl TEXT,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    )`
  );
  await run(
    db,
    `CREATE TABLE IF NOT EXISTS feedback_comments (
      id TEXT PRIMARY KEY,
      feedbackId TEXT NOT NULL,
      authorId TEXT NOT NULL,
      authorName TEXT NOT NULL,
      authorAvatarUrl TEXT,
      body TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    )`
  );

  await run(db, 'CREATE INDEX IF NOT EXISTS idx_feedback_createdAt ON feedback(createdAt)');
  await run(db, 'CREATE INDEX IF NOT EXISTS idx_feedback_type_status ON feedback(type, status)');
  await run(db, 'CREATE INDEX IF NOT EXISTS idx_feedback_comments_feedbackId ON feedback_comments(feedbackId)');

  const createFeedback = async (entry) => {
    await run(
      db,
      `INSERT INTO feedback (id, type, status, title, body, authorId, authorName, authorAvatarUrl, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.type,
        entry.status,
        entry.title,
        entry.body,
        entry.authorId,
        entry.authorName,
        entry.authorAvatarUrl || null,
        entry.createdAt,
        entry.updatedAt
      ]
    );
  };

  const getFeedbackById = async (id) => {
    return get(
      db,
      `SELECT id, type, status, title, body, authorId, authorName, authorAvatarUrl, createdAt, updatedAt
       FROM feedback WHERE id = ?`,
      [id]
    );
  };

  const listFeedback = async ({ type, status, q, limit = 10, offset = 0, sort = 'new' } = {}) => {
    const where = [];
    const params = [];

    if (type) {
      where.push('type = ?');
      params.push(type);
    }
    if (status) {
      where.push('status = ?');
      params.push(status);
    }
    if (q) {
      where.push('(LOWER(title) LIKE ? OR LOWER(body) LIKE ?)');
      const needle = `%${String(q).toLowerCase()}%`;
      params.push(needle, needle);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = sort === 'old' ? 'createdAt ASC' : 'createdAt DESC';
    const limitClamped = clamp(Number(limit) || 10, 1, 50);
    const offsetClamped = Math.max(0, Number(offset) || 0);

    const rows = await all(
      db,
      `SELECT id, type, status, title, body, authorId, authorName, authorAvatarUrl, createdAt, updatedAt
       FROM feedback ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
      [...params, limitClamped, offsetClamped]
    );

    const countRow = await get(
      db,
      `SELECT COUNT(*) as total FROM feedback ${whereSql}`,
      params
    );

    return {
      items: rows,
      total: countRow?.total || 0
    };
  };

  const updateFeedbackStatus = async (id, status, updatedAt) => {
    await run(
      db,
      `UPDATE feedback SET status = ?, updatedAt = ? WHERE id = ?`,
      [status, updatedAt, id]
    );
  };

  const deleteFeedback = async (id) => {
    await run(db, `DELETE FROM feedback_comments WHERE feedbackId = ?`, [id]);
    await run(db, `DELETE FROM feedback WHERE id = ?`, [id]);
  };

  const listComments = async (feedbackId) => {
    return all(
      db,
      `SELECT id, feedbackId, authorId, authorName, authorAvatarUrl, body, createdAt
       FROM feedback_comments WHERE feedbackId = ?
       ORDER BY createdAt ASC`,
      [feedbackId]
    );
  };

  const addComment = async (entry) => {
    await run(
      db,
      `INSERT INTO feedback_comments (id, feedbackId, authorId, authorName, authorAvatarUrl, body, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.feedbackId,
        entry.authorId,
        entry.authorName,
        entry.authorAvatarUrl || null,
        entry.body,
        entry.createdAt
      ]
    );
  };

  const deleteComment = async (commentId) => {
    await run(db, `DELETE FROM feedback_comments WHERE id = ?`, [commentId]);
  };

  return {
    createFeedback,
    getFeedbackById,
    listFeedback,
    updateFeedbackStatus,
    deleteFeedback,
    listComments,
    addComment,
    deleteComment
  };
};
