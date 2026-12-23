const $ = id => document.getElementById(id);
async function send(type, args = {}) {
  const response = await chrome.runtime.sendMessage({ type, ...args });
  if (!response?.ok) throw new Error(response?.error || 'Розширення недоступне.');
  return response.value;
}
function node(tag, className, text) {
  const element = document.createElement(tag); element.className = className; element.textContent = text; return element;
}
function button(text, className, action) {
  const element = node('button', className, text);
  element.addEventListener('click', () => run(element, action)); return element;
}
async function run(element, action) {
  element.disabled = true;
  try { const message = await action(); $('notice').textContent = typeof message === 'string' ? message : ''; }
  catch (error) { $('notice').textContent = error.message; }
  finally { element.disabled = false; }
}
const labels = { watching: 'Чекаю нового повідомлення', queued: 'У черзі', running: 'Codex готує відповідь…', ready: 'Чернетка готова', error: 'Потрібна перевірка', unsupported: 'Медіа потребує твого перегляду' };
let signature = '';
function render(state) {
  $('mode').textContent = state.enabled ? 'Спостереження увімкнене' : 'Спостереження вимкнене';
  $('toggle').textContent = state.enabled ? 'Призупинити' : 'Увімкнути';
  const next = JSON.stringify([state.watches, state.drafts]);
  if (next === signature) return;
  signature = next;
  $('chats').replaceChildren();
  const watches = Object.values(state.watches);
  if (!watches.length) $('chats').append(node('p', 'empty', 'Відкрий приватний діалог у Telegram Web A та натисни «Додати поточний чат». Для наступної людини відкрий ще одну вкладку.'));
  for (const watch of watches) {
    const card = node('section', 'card', '');
    const heading = node('div', 'row spread', '');
    heading.append(node('h2', 'chat-title', watch.title), button('×', 'remove', () => send('remove', { chatId: watch.chatId })));
    card.append(heading, node('p', 'status', labels[watch.status] || watch.status));
    if (watch.error) card.append(node('p', 'note', watch.error));
    const draft = state.drafts[watch.chatId];
    if (draft) {
      card.append(node('div', 'draft', draft.draft));
      if (draft.needsReview || draft.note) card.append(node('p', 'note', `${draft.needsReview ? 'Перевір уважніше. ' : ''}${draft.note}`));
      const actions = node('div', 'row', '');
      actions.append(button('Вставити чернетку', '', async () => {
        await send('insertDraft', { chatId: watch.chatId, messageId: draft.messageId });
        return 'Чернетку вставлено в Telegram. Відредагуй і надішли її самостійно.';
      }),
        button('Прибрати', 'secondary', () => send('dismiss', { chatId: watch.chatId })));
      card.append(actions);
    }
    $('chats').append(card);
  }
}
for (const [id, action] of [
  ['connect', async () => { await send('settings', { token: $('token').value }); return 'Локальний сервіс підключений.'; }],
  ['toggle', async () => { await send('toggle'); }],
  ['watch', async () => `Додано: ${await send('watch')}. Залиш цю вкладку відкритою.`],
  ['draft', async () => { await send('draftNow'); return 'Запит на чернетку додано до черги.'; }],
  ['clear', async () => { await send('clear'); return 'Список і чернетки очищено. Поточні запити Codex можуть завершитися на сервісі.'; }],
]) $(id).addEventListener('click', () => run($(id), action));
chrome.storage.onChanged.addListener(changes => { if (changes.state?.newValue) render(changes.state.newValue); });
try { const state = await send('getState'); $('token').value = state.token; render(state); }
catch (error) { $('notice').textContent = error.message; }
setInterval(() => { void send('poll').catch(error => { $('notice').textContent = error.message; }); }, 3000);
