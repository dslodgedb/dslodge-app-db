// Guarda o rascunho na memória da sessão do navegador até o app dizer que recebeu.
const APP = "https://ds-lodge.vercel.app";
const MAX_AGE_MS = 2 * 3600_000; // tempo para fazer login com o código por e-mail

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !msg) return;
  const fromPopup = sender.url === chrome.runtime.getURL("popup.html");
  const fromApp = Boolean(sender.tab) && sender.frameId === 0 && sender.origin === APP;

  if (msg.type === "send-draft" && fromPopup) {
    void (async () => {
      await chrome.storage.session.set({ pending: { id: crypto.randomUUID(), at: Date.now(), draft: msg.draft } });
      await chrome.tabs.create({ url: `${APP}/price-history` });
      reply(true);
    })();
    return true;
  }
  if (msg.type === "get-draft" && fromApp) {
    void (async () => {
      const { pending } = await chrome.storage.session.get("pending");
      if (pending && Date.now() - pending.at > MAX_AGE_MS) { await chrome.storage.session.remove("pending"); return reply(null); }
      reply(pending ? { id: pending.id, draft: pending.draft } : null);
    })();
    return true;
  }
  if (msg.type === "ack-draft" && fromApp) {
    void (async () => {
      const { pending } = await chrome.storage.session.get("pending");
      if (pending?.id === msg.id) await chrome.storage.session.remove("pending");
      reply(true);
    })();
    return true;
  }
});
