import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../extension/composer.js', import.meta.url), 'utf8');
function setup({ chatId = '123', latestId = 10, role = 'contact', existing = '', rich = false, acceptsPaste = true } = {}) {
  const events = [];
  const editor = {
    textContent: existing, innerText: existing, isConnected: true,
    getClientRects: () => [1], querySelector: () => rich ? {} : null, focus() {},
    dispatchEvent(event) {
      events.push(event.type);
      if (acceptsPaste) this.innerText = this.textContent = event.clipboardData.getData('text/plain');
    },
  };
  const document = {
    querySelectorAll: () => [editor],
    createRange: () => ({ selectNodeContents() {}, collapse() {} }),
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
  };
  const context = vm.createContext({
    document, location: { hash: `#${chatId}` }, setTimeout: fn => { fn(); },
    TelegramDraftAdapter: { snapshot: () => ({ chatId, latest: { id: latestId, role } }) },
    DataTransfer: class {
      data = {}; setData(key, value) { this.data[key] = value; } getData(key) { return this.data[key]; }
    },
    ClipboardEvent: class { constructor(type, options) { this.type = type; Object.assign(this, options); } },
  });
  vm.runInContext(source, context);
  return { insert: args => context.TelegramDraftComposer.insert(args), events, editor };
}
const draft = { chatId: '123', messageId: 10, text: 'Розумію.\nЩо зараз найважливіше?' };
test('inserts multiline plain text through paste without keyboard or send events', async () => {
  const { insert, events, editor } = setup();
  assert.equal(await insert(draft), true);
  assert.equal(editor.innerText, draft.text);
  assert.deepEqual(events, ['paste']);
});
test('refuses another chat, newer messages or an owner reply before modifying the editor', async () => {
  for (const config of [{ chatId: '456' }, { latestId: 11 }, { role: 'owner' }]) {
    const { insert, events } = setup(config);
    await assert.rejects(insert(draft));
    assert.deepEqual(events, []);
  }
});
test('preserves existing text and nontext content', async () => {
  for (const config of [{ existing: 'Моя незавершена відповідь' }, { rich: true }]) {
    const { insert, events, editor } = setup(config);
    await assert.rejects(insert(draft), /вже є чернетка/);
    assert.equal(editor.textContent, config.existing || '');
    assert.deepEqual(events, []);
  }
});
test('does not report success when the Telegram editor ignores paste', async () => {
  const { insert, editor, events } = setup({ acceptsPaste: false });
  await assert.rejects(insert(draft), /не підтвердив/);
  assert.equal(editor.textContent, '');
  assert.deepEqual(events, ['paste']);
});
