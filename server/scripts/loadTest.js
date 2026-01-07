import 'dotenv/config';

const argv = process.argv.slice(2);
const getArg = (name, fallback) => {
  const idx = argv.indexOf(name);
  if (idx === -1) return fallback;
  return argv[idx + 1] || fallback;
};

const apiBase = getArg('--api', process.env.API_BASE || 'http://localhost:3001');
const channelId = getArg('--channel', '');
const userId = getArg('--user', '');
const count = Number(getArg('--count', '2000')) || 2000;

if (!channelId || !userId) {
  console.error('Usage: node scripts/loadTest.js --channel <channelId> --user <userId> [--count 2000] [--api http://localhost:3001]');
  process.exit(1);
}

const run = async () => {
  const start = Date.now();
  for (let i = 0; i < count; i += 1) {
    const body = {
      authorId: userId,
      content: `load-test ${i + 1}`,
      attachments: []
    };
    const res = await fetch(`${apiBase}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const text = await res.text();
      console.error('Request failed', res.status, text);
      process.exit(1);
    }
  }
  const ms = Date.now() - start;
  console.info(`Sent ${count} messages in ${ms}ms`);
};

run().catch((err) => {
  console.error('Load test failed', err);
  process.exit(1);
});
