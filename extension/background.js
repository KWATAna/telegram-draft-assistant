import { decide, isCurrent } from './core.js';

const defaults = () => ({ enabled: false, token: '', watches: {}, drafts: {} });
let chain = Promise.resolve();
const serial = fn => { const next = chain.then(fn, fn); chain = next.catch(() => {}); return next; };
const read = async () => (await chrome.storage.local.get('state')).state || defaults();
const save = state => chrome.storage.local.set({ state });

async function request(state, path, body) {
  if (!state.token) throw new Error('Встав pairing token із локального сервісу.');
  let response;
  try {
    response = await fetch(`http://127.0.0.1:4318${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${state.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(5000),
    });
  } catch { throw new Error('Локальний сервіс недоступний. Запусти npm start і перевір token.'); }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

async function currentSnapshot() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('Відкрий вкладку Telegram Web A.');
  let snapshot;
  try { snapshot = await chrome.tabs.sendMessage(tab.id, { type: 'inspect' }); }
  catch { throw new Error('Відкрий web.telegram.org/a/ і онови вкладку після встановлення розширення.'); }
  if (!snapshot || snapshot.error) throw new Error(snapshot?.error || 'Не вдалося прочитати чат.');
  return snapshot;
}

async function submit(state, watch, snapshot, retry = false) {
  const last = snapshot.messages.at(-1);
  if (!last || last.id !== snapshot.latest.id || last.role !== 'contact') throw new Error('Останнє повідомлення має бути вхідним текстом.');
  const job = await request(state, '/jobs', { snapshot: {
    chatId: snapshot.chatId, title: snapshot.title, messages: snapshot.messages,
  }, retry });
  watch.highWater = snapshot.latest.id;
  watch.jobId = job.id;
  watch.jobMessageId = snapshot.latest.id;
  watch.error = '';
  watch.status = 'queued';
  delete state.drafts[watch.chatId];
}

async function handle(message, sender) {
  const fromTelegram = /^https:\/\/web\.telegram\.org\/a\//.test(sender.url || '');
  const fromPanel = sender.url === chrome.runtime.getURL('panel.html');
  if (!fromTelegram && !fromPanel) throw new Error('Unknown sender');
  const state = await read();
  if (fromTelegram) {
    const actualId = /^#(\d+)$/.exec(new URL(sender.url).hash)?.[1];
    if (message.type === 'shouldScan') return Boolean(state.enabled && message.chatId === actualId && state.watches[actualId]);
    if (message.type !== 'snapshot' || !state.enabled || message.snapshot?.chatId !== actualId) return null;
    const snapshot = message.snapshot;
    const watch = state.watches[snapshot.chatId];
    if (!watch) return null;
    if (watch.retryAfter > Date.now()) return null;
    const action = decide(watch, snapshot);
    if (action === 'ignore') return null;
    try {
      if (action === 'draft') await submit(state, watch, snapshot);
      else {
        watch.highWater = snapshot.latest.id;
        watch.jobId = null;
        watch.status = action === 'answered' ? 'watching' : 'unsupported';
        watch.error = action === 'unsupported' ? 'Нове медіаповідомлення: відкрий і переглянь його самостійно.' : '';
        delete state.drafts[watch.chatId];
      }
    } catch (error) { watch.error = error.message; watch.retryAfter = Date.now() + 15_000; }
    await save(state);
    return null;
  }
  switch (message.type) {
    case 'getState': return state;
    case 'settings': {
      if (typeof message.token !== 'string' || message.token.length > 200) throw new Error('Invalid token');
      state.token = message.token.trim(); await save(state);
      return request(state, '/health');
    }
    case 'toggle': state.enabled = !state.enabled; await save(state); return state.enabled;
    case 'watch': {
      const snapshot = await currentSnapshot();
      if (Object.keys(state.watches).length >= 30 && !state.watches[snapshot.chatId]) throw new Error('Ліміт: 30 діалогів.');
      state.watches[snapshot.chatId] = { chatId: snapshot.chatId, title: snapshot.title, highWater: snapshot.latest.id,
        url: snapshot.url, status: 'watching', jobId: null };
      delete state.drafts[snapshot.chatId];
      await save(state); return snapshot.title;
    }
    case 'draftNow': {
      const snapshot = await currentSnapshot();
      const watch = state.watches[snapshot.chatId];
      if (!watch) throw new Error('Спочатку додай поточний чат до списку.');
      if (snapshot.unsupported) throw new Error('Останнє повідомлення не містить підтримуваного тексту.');
      await submit(state, watch, snapshot, true); await save(state); return true;
    }
    case 'insertDraft': {
      const draft = state.drafts[message.chatId];
      const watch = state.watches[message.chatId];
      if (!draft || !watch || draft.messageId !== message.messageId || watch.highWater !== draft.messageId) {
        throw new Error('Ця чернетка вже застаріла. Підготуй нову відповідь.');
      }
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error('Відкрий потрібний діалог Telegram.');
      let result;
      try {
        result = await chrome.tabs.sendMessage(tab.id, {
          type: 'insertDraft', chatId: message.chatId, messageId: draft.messageId, text: draft.draft,
        });
      } catch { throw new Error('Онови вкладку Telegram після оновлення розширення.'); }
      if (!result?.ok) throw new Error(result?.error || 'Вставлення не підтверджене. Перевір поле Telegram.');
      return true;
    }
    case 'remove': delete state.watches[message.chatId]; delete state.drafts[message.chatId]; await save(state); return true;
    case 'dismiss': delete state.drafts[message.chatId]; await save(state); return true;
    case 'clear': await save({ ...defaults(), token: state.token }); return true;
    case 'poll': await poll(state); return true;
    default: throw new Error('Unknown action');
  }
}

async function poll(state) {
  let changed = false;
  for (const watch of Object.values(state.watches)) {
    if (!watch.jobId) continue;
    const job = { id: watch.jobId, messageId: watch.jobMessageId };
    try {
      const result = await request(state, `/jobs/${job.id}`);
      if (!isCurrent(watch, job)) continue;
      if (result.status === 'done') {
        state.drafts[watch.chatId] = { ...result.result, messageId: job.messageId, createdAt: Date.now() };
        watch.jobId = null; watch.status = 'ready'; watch.error = ''; changed = true;
      } else if (result.status === 'error') {
        watch.jobId = null; watch.status = 'error'; watch.error = result.error; changed = true;
      } else if (watch.status !== result.status) { watch.status = result.status; changed = true; }
    } catch (error) {
      watch.jobId = null; watch.status = 'error'; watch.error = error.message; changed = true;
    }
  }
  if (changed) await save(state);
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  serial(() => handle(message, sender)).then(value => respond({ ok: true, value }), error => respond({ ok: false, error: error.message }));
  return true;
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'poll-drafts') void serial(async () => poll(await read()));
});
async function initialize() {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await chrome.alarms.create('poll-drafts', { periodInMinutes: 0.5 });
}
chrome.runtime.onInstalled.addListener(() => void initialize());
chrome.runtime.onStartup.addListener(() => void initialize());
