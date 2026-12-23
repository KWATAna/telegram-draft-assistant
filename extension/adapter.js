/* Source-backed Telegram Web A selectors. No app internals, cookies or session tokens. */
(() => {
  function snapshot(document, location) {
    const chatId = /^#(\d+)$/.exec(location.hash)?.[1];
    if (!chatId) return { error: 'Відкрий приватний чат у Telegram Web A (без пошуку або тем).' };
    const selected = document.querySelector('.Chat.private.selected');
    const selectedHref = selected && (selected.getAttribute('href') || selected.querySelector('a[href]')?.getAttribute('href'));
    if (selectedHref && selectedHref !== `#${chatId}`) return { error: 'Чекаю перемикання діалогу.' };
    const header = document.querySelector('.MiddleHeader .ChatInfo .title');
    if (!header) return { error: 'Чекаю заголовка приватного діалогу.' };
    const title = header.textContent?.trim().slice(0, 200) || chatId;
    const lists = [...document.querySelectorAll('.MessageList')].filter(el => el.getClientRects().length);
    if (lists.length !== 1 || lists[0].classList.contains('is-animating')) return { error: 'Чекаю завантаження діалогу.' };
    const list = lists[0];
    // Watching old scrolled history could mistake history loading for new messages.
    if (list.scrollHeight - list.scrollTop - list.clientHeight > 180) return { error: 'Прокрути діалог до останніх повідомлень.' };
    const rows = [...list.querySelectorAll('.Message[data-message-id]')];
    if (!rows.length) return { error: 'Повідомлень ще не видно.' };
    const messages = rows.map(row => {
      const id = Number(row.getAttribute('data-message-id'));
      const textNode = row.querySelector('.text-content');
      let text = '';
      if (textNode) {
        const copy = textNode.cloneNode(true);
        copy.querySelectorAll('.MessageMeta, .Reactions, .message-reactions, .message-subheader').forEach(el => el.remove());
        copy.querySelectorAll('img[alt]').forEach(el => el.replaceWith(el.alt));
        copy.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
        text = copy.textContent?.trim().slice(0, 4000) || '';
      }
      return { id, role: row.classList.contains('own') ? 'owner' : 'contact', text };
    }).filter(m => Number.isSafeInteger(m.id) && m.id > 0).sort((a, b) => a.id - b.id);
    const deduped = [...new Map(messages.map(m => [m.id, m])).values()];
    const latest = deduped.at(-1);
    if (!latest) return { error: 'Не вдалося прочитати ідентифікатори повідомлень.' };
    return { chatId, title, latest, messages: deduped.filter(m => m.text).slice(-30),
      unsupported: !latest.text, url: `https://web.telegram.org/a/#${chatId}` };
  }
  globalThis.TelegramDraftAdapter = { snapshot };
})();
