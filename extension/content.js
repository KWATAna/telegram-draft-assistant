(() => {
  let sending = false;
  let lastHash = location.hash;
  let changedAt = Date.now();
  async function scan() {
    if (sending) return;
    sending = true;
    try {
      if (location.hash !== lastHash) { lastHash = location.hash; changedAt = Date.now(); }
      if (Date.now() - changedAt < 2000) return;
      const chatId = /^#(\d+)$/.exec(location.hash)?.[1];
      const response = chatId && await chrome.runtime.sendMessage({ type: 'shouldScan', chatId });
      if (response?.ok && response.value) {
        const snapshot = TelegramDraftAdapter.snapshot(document, location);
        if (!snapshot.error) await chrome.runtime.sendMessage({ type: 'snapshot', snapshot });
      }
    } catch { /* Reloading an extension invalidates its previous content scripts. */ }
    finally { sending = false; }
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'inspect') respond(TelegramDraftAdapter.snapshot(document, location));
    if (message.type === 'insertDraft' && sender.id === chrome.runtime.id) {
      TelegramDraftComposer.insert(message).then(
        () => respond({ ok: true }),
        error => respond({ ok: false, error: error.message }),
      );
      return true;
    }
  });
  // Polling also covers changes delivered while the Telegram tab is in the background.
  // Browser sleeping/discarded tabs remain an explicit limitation.
  setInterval(scan, 2000);
})();
