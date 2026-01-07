const RATE_LIMIT_MS = 1000;
const REPEAT_WINDOW_MS = 60_000;
const MUTE_MS = 60_000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const STALE_MS = 10 * 60 * 1000;

const lastMessageAtByUser = new Map();
const muteUntilByUser = new Map();
const repeatStateByUser = new Map();

const normalizeText = (text) =>
  String(text || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

const cleanupStale = (now = Date.now()) => {
  for (const [userId, lastAt] of lastMessageAtByUser.entries()) {
    if (now - lastAt > STALE_MS) {
      lastMessageAtByUser.delete(userId);
    }
  }
  for (const [userId, muteUntil] of muteUntilByUser.entries()) {
    if (muteUntil <= now) {
      muteUntilByUser.delete(userId);
    }
  }
  for (const [userId, state] of repeatStateByUser.entries()) {
    if (!state || now - state.lastAt > REPEAT_WINDOW_MS) {
      repeatStateByUser.delete(userId);
    }
  }
};

setInterval(() => cleanupStale(), CLEANUP_INTERVAL_MS).unref?.();

export const checkAndRecordMessage = ({ userId, text, now = Date.now(), allowEmpty = false } = {}) => {
  if (!userId) {
    return { ok: false, status: 401, body: { code: 'UNAUTHORIZED' } };
  }

  const mutedUntil = muteUntilByUser.get(userId) || 0;
  if (mutedUntil > now) {
    const retryAfterMs = mutedUntil - now;
    if (process.env.NODE_ENV !== 'production') {
      console.info('[spamGuard] muted', `user=${userId}`, `until=${mutedUntil}`, 'reason=repeated_message');
    }
    return {
      ok: false,
      status: 429,
      body: { code: 'MUTED', mutedUntil, retryAfterMs }
    };
  }

  const normalized = normalizeText(text);
  if (!allowEmpty && !normalized) {
    return { ok: false, status: 400, body: { code: 'EMPTY_MESSAGE' } };
  }

  const lastAt = lastMessageAtByUser.get(userId) || 0;
  const since = now - lastAt;
  if (since < RATE_LIMIT_MS) {
    const retryAfterMs = RATE_LIMIT_MS - since;
    if (process.env.NODE_ENV !== 'production') {
      console.info('[spamGuard] rate_limit', `user=${userId}`, `retryAfterMs=${retryAfterMs}`);
    }
    return {
      ok: false,
      status: 429,
      body: { code: 'RATE_LIMIT', retryAfterMs }
    };
  }

  if (normalized) {
    const state = repeatStateByUser.get(userId);
    if (state && state.text === normalized && now - state.firstAt <= REPEAT_WINDOW_MS) {
      const nextCount = state.count + 1;
      const nextState = { text: normalized, count: nextCount, firstAt: state.firstAt, lastAt: now };
      repeatStateByUser.set(userId, nextState);
      if (nextCount > 5) {
        const mutedUntilNext = now + MUTE_MS;
        muteUntilByUser.set(userId, mutedUntilNext);
        if (process.env.NODE_ENV !== 'production') {
          console.info('[spamGuard] muted', `user=${userId}`, `until=${mutedUntilNext}`, 'reason=repeated_message');
        }
        return {
          ok: false,
          status: 429,
          body: { code: 'MUTED', mutedUntil: mutedUntilNext, retryAfterMs: MUTE_MS }
        };
      }
    } else {
      repeatStateByUser.set(userId, { text: normalized, count: 1, firstAt: now, lastAt: now });
    }
  }

  lastMessageAtByUser.set(userId, now);
  cleanupStale(now);
  return { ok: true };
};
