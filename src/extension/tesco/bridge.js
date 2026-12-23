// Ponte no app: só responde a dois pedidos conhecidos da própria página. Não lê nada do app.
window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  if (e.data?.type === "dslodge:receipt-request") {
    chrome.runtime.sendMessage({ type: "get-draft" }).then((r) => {
      if (r) window.postMessage({ type: "dslodge:receipt-draft", id: r.id, draft: r.draft }, location.origin);
    }).catch(() => {});
  }
  if (e.data?.type === "dslodge:receipt-ack" && typeof e.data.id === "string") {
    chrome.runtime.sendMessage({ type: "ack-draft", id: e.data.id }).catch(() => {});
  }
});
