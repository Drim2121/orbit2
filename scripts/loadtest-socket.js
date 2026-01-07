import { io } from 'socket.io-client';

const argv = process.argv.slice(2);
const getArg = (name, fallback) => {
  const idx = argv.indexOf(name);
  if (idx === -1) return fallback;
  return argv[idx + 1] || fallback;
};

const url = getArg('--url', 'http://localhost:3001');
const channelId = getArg('--channel', '');
const userId = getArg('--user', '');
const count = Number(getArg('--count', '2000')) || 2000;
const rps = Number(getArg('--rps', '10')) || 10;

if (!channelId || !userId) {
  console.error('Usage: node scripts/loadtest-socket.js --url http://localhost:3001 --channel <channelId> --user <userId> [--count 2000] [--rps 10]');
  process.exit(1);
}

const socket = io(url, { transports: ['websocket'] });

const emitWithAck = (payload) =>
  new Promise((resolve) => {
    socket.emit('message:send', payload, (resp) => resolve(resp));
  });

socket.on('connect', async () => {
  socket.emit('auth:identify', { userId });
  socket.emit('channel:join', { channelId });
  const start = Date.now();
  let sent = 0;
  let rateLimited = 0;
  let ackTotal = 0;
  const interval = Math.max(1, Math.floor(1000 / rps));
  for (let i = 0; i < count; i += 1) {
    const tickStart = Date.now();
    const resp = await emitWithAck({
      channelId,
      authorId: userId,
      content: `socket-load-test ${i + 1}`
    });
    const ackMs = Date.now() - tickStart;
    ackTotal += ackMs;
    if (resp?.error === 'RATE_LIMIT') {
      rateLimited += 1;
    } else if (resp?.ok) {
      sent += 1;
    }
    const elapsed = Date.now() - tickStart;
    const sleep = Math.max(0, interval - elapsed);
    if (sleep > 0) {
      await new Promise((r) => setTimeout(r, sleep));
    }
  }
  const totalMs = Date.now() - start;
  const avgAck = sent + rateLimited > 0 ? Math.round(ackTotal / (sent + rateLimited)) : 0;
  console.info(`Sent ${sent}/${count}, rateLimited=${rateLimited}, avgAckMs=${avgAck}, totalTimeMs=${totalMs}`);
  socket.disconnect();
});

socket.on('connect_error', (err) => {
  console.error('Socket connect error', err?.message || err);
  process.exit(1);
});
