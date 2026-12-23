/* Insert only after an explicit owner action. Never trigger keyboard or send-button events. */
(() => {
  const normalized = text => text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

  async function insert({ chatId, messageId, text }) {
    if (typeof text !== 'string' || !text.trim() || text.length > 8000) throw new Error('Порожня або завелика чернетка.');
    const snapshot = TelegramDraftAdapter.snapshot(document, location);
    if (snapshot.error) throw new Error(snapshot.error);
    if (snapshot.chatId !== chatId) throw new Error('Відкрий діалог, для якого підготовлено цю чернетку.');
    if (snapshot.latest.id !== messageId || snapshot.latest.role !== 'contact') {
      throw new Error('Діалог уже змінився. Спочатку підготуй нову чернетку.');
    }
    const editors = [...document.querySelectorAll('#MiddleColumn #editable-message-text[contenteditable="true"]')]
      .filter(el => el.getClientRects().length);
    if (editors.length !== 1) throw new Error('Не вдалося знайти єдине поле повідомлення Telegram.');
    const editor = editors[0];
    if (editor.textContent.replace(/[\u200b\ufeff]/g, '').trim()
      || editor.querySelector('img, video, audio, canvas, [contenteditable="false"]')) {
      throw new Error('У полі Telegram вже є чернетка. Прибери або збережи її перед вставленням.');
    }

    // Let the editor handle its native paste pipeline. In particular, avoid assigning
    // textContent/innerHTML, which would bypass ProseMirror state and its undo history.
    editor.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = document.getSelection();
    if (!selection) throw new Error('Не вдалося встановити курсор у полі Telegram.');
    selection.removeAllRanges();
    selection.addRange(range);
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    await new Promise(resolve => setTimeout(resolve, 100));
    if (!editor.isConnected || location.hash !== `#${chatId}`) {
      throw new Error('Діалог перемкнувся під час вставлення. Перевір поле повідомлення.');
    }
    if (normalized(editor.innerText || editor.textContent) !== normalized(text)) {
      throw new Error('Telegram не підтвердив вставлення. Перевір поле — повідомлення не надсилалося.');
    }
    return true;
  }
  globalThis.TelegramDraftComposer = { insert };
})();
