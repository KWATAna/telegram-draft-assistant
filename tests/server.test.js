import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { makeServer } from '../src/server.js';

const snapshot = { chatId: '123', title: 'Test', messages: [{ id: 1, role: 'contact', text: 'Привіт' }] };
async function fixture(t, generator) {
  const server = makeServer({ token: 'test-token', generator });
  // Exercise the real HTTP handler without opening a socket: this execution environment
  // forbids listen(). Transport-level validation remains a manual installation check.
  return async (path, { body, token = 'test-token', headers = {} } = {}) => new Promise(resolve => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    req.method = body ? 'POST' : 'GET'; req.url = path;
    req.headers = Object.fromEntries(Object.entries({ Host: '127.0.0.1:4318', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers }).map(([key, value]) => [key.toLowerCase(), value]));
    const responseHeaders = {};
    let status;
    const res = {
      setHeader(key, value) { responseHeaders[key] = value; },
      writeHead(code, more = {}) { status = code; Object.assign(responseHeaders, more); },
      end(value) { resolve(new Response(value, { status, headers: responseHeaders })); },
    };
    server.emit('request', req, res);
  });
}
test('requires pairing and rejects webpage origins and unexpected hosts', async t => {
  const request = await fixture(t, async () => ({}));
  assert.equal((await request('/health', { token: 'wrong' })).status, 401);
  assert.equal((await request('/health', { headers: { Origin: 'https://web.telegram.org' } })).status, 403);
  assert.equal((await request('/health', { headers: { Host: 'attacker.invalid' } })).status, 403);
  assert.equal((await request('/health', { headers: { Origin: `chrome-extension://${'a'.repeat(32)}` } })).status, 200);
});
test('enqueue returns promptly, deduplicates and runs only one generation at a time', async t => {
  const releases = [];
  let calls = 0;
  const request = await fixture(t, async () => {
    calls++;
    await new Promise(resolve => releases.push(resolve));
    return { draft: 'Привіт!', needsReview: false, note: '' };
  });
  const first = await (await request('/jobs', { body: { snapshot } })).json();
  const duplicate = await (await request('/jobs', { body: { snapshot } })).json();
  assert.equal(first.id, duplicate.id);
  const second = await (await request('/jobs', { body: { snapshot: { ...snapshot, messages: [{ id: 2, role: 'contact', text: 'Як справи?' }] } } })).json();
  assert.equal(calls, 1);
  assert.equal((await (await request(`/jobs/${second.id}`)).json()).status, 'queued');
  releases.shift()(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  const result = await (await request(`/jobs/${first.id}`)).json();
  assert.equal(result.status, 'done'); assert.equal(result.result.draft, 'Привіт!');
  assert.equal('snapshot' in result, false);
  releases.shift()();
});
test('generator errors are surfaced and can be retried', async t => {
  const request = await fixture(t, async () => { throw new Error('Login required'); });
  const job = await (await request('/jobs', { body: { snapshot } })).json();
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'error'); assert.equal(result.error, 'Login required');
  const retry = await (await request('/jobs', { body: { snapshot } })).json();
  assert.notEqual(retry.id, job.id);
});
test('invalid conversations are rejected without invoking the generator', async t => {
  let calls = 0;
  const request = await fixture(t, async () => { calls++; });
  assert.equal((await request('/jobs', { body: { snapshot: { ...snapshot, chatId: '-1' } } })).status, 400);
  assert.equal((await request('/jobs', { body: { snapshot: { ...snapshot, messages: [] } } })).status, 400);
  assert.equal(calls, 0);
  assert.equal((await request('/jobs/nonexistent')).status, 404);
});
