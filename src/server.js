import { createServer } from 'node:http';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { generate } from './generator.js';
import { validateSnapshot } from './prompt.js';

export function makeServer({ token, generator = generate } = {}) {
  if (!token) throw new Error('Pairing token required');
  const jobs = new Map();
  const keys = new Map();
  const queue = [];
  let running = false;
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const job = queue.shift();
        job.status = 'running';
        try { job.result = await generator(job.snapshot); job.status = 'done'; }
        catch (error) { job.status = 'error'; job.error = error.message.slice(0, 300); }
        delete job.snapshot;
      }
    } finally { running = false; }
  }
  function reply(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (req.headers.host !== `127.0.0.1:${server.address()?.port ?? 4318}`
      || (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin))) return reply(res, 403, { error: 'Origin rejected' });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const expected = Buffer.from(`Bearer ${token}`);
    const received = Buffer.from(req.headers.authorization || '');
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return reply(res, 401, { error: 'Pairing token required' });
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/health') return reply(res, 200, { ok: true, provider: 'codex-cli' });
    if (req.method === 'GET' && url.pathname.startsWith('/jobs/')) {
      const job = jobs.get(url.pathname.slice(6));
      if (!job) return reply(res, 404, { error: 'Job expired or server restarted; retry.' });
      return reply(res, 200, { id: job.id, status: job.status, result: job.result, error: job.error });
    }
    if (req.method !== 'POST' || url.pathname !== '/jobs') return reply(res, 404, { error: 'Not found' });
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 150_000) { reply(res, 413, { error: 'Request too large' }); req.resume(); return; }
      }
      const data = JSON.parse(body);
      const snapshot = validateSnapshot(data.snapshot);
      const key = `${snapshot.chatId}:${snapshot.messages.at(-1).id}`;
      const existing = keys.get(key);
      if (existing && jobs.get(existing)?.status !== 'error' && !data.retry) return reply(res, 200, { id: existing });
      if (queue.length >= 20) return reply(res, 429, { error: 'Queue full; try later' });
      // Bound retained private results. They are never written to disk by this service.
      for (const [id, old] of jobs) {
        if (['done', 'error'].includes(old.status) && (Date.now() - old.createdAt > 3_600_000 || jobs.size >= 100)) {
          jobs.delete(id); if (keys.get(old.key) === id) keys.delete(old.key);
        }
      }
      const job = { id: randomUUID(), key, snapshot, createdAt: Date.now(), status: 'queued' };
      jobs.set(job.id, job); keys.set(key, job.id); queue.push(job);
      reply(res, 202, { id: job.id });
      void drain();
    } catch { reply(res, 400, { error: 'Invalid conversation payload' }); }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = randomBytes(24).toString('hex');
  const server = makeServer({ token });
  server.listen(4318, '127.0.0.1', () => {
    console.log('Telegram Draft Assistant: http://127.0.0.1:4318');
    console.log(`Pairing token (paste into the extension panel): ${token}`);
    console.log('Keep this terminal open. Draft generation uses your Codex login and usage limits.');
  });
  server.on('error', (error) => { console.error(`Cannot start service: ${error.code || 'unknown error'}`); process.exitCode = 1; });
}
