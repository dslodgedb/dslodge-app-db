const $ = (id) => document.getElementById(id);
const euro = (c) => `€${(c / 100).toFixed(2)}`;
const REASONS = {
  wrong_site: "Open your finished order on www.tesco.ie, then click this button again.",
  not_an_order: "This is the trolley or checkout. Those prices are not final. Open the finished order instead.",
  no_products: "No products found on this page. Open the order details and wait for the list to load.",
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date());

async function run() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let res;
  try {
    // Só com o clique da pessoa (activeTab) e só na aba atual.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["capture.js", "diagnose.js"] });
    [{ result: res }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, args: [today()], func: (d) => globalThis.dslodgeCapture(document, new URL(location.href), d) });
  } catch { res = { ok: false, reason: "wrong_site" }; }

  if (!res || (!res.ok && res.reason === "wrong_site")) { $("status").textContent = REASONS.wrong_site; return; }
  $("diag").hidden = false;
  $("diag").onclick = async () => {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => globalThis.dslodgeDiagnose(document) });
    await navigator.clipboard.writeText(result);
    $("diag").textContent = "Copied. Names and numbers are masked.";
  };
  if (!res.ok) { $("status").textContent = REASONS[res.reason] ?? REASONS.no_products; return; }

  const { draft } = res;
  const review = draft.lines.filter((l) => l.warnings.length).length;
  $("status").textContent = `${draft.lines.length} product${draft.lines.length === 1 ? "" : "s"} read${review ? `, ${review} to check` : ""}.${draft.estimated ? " Prices still look estimated." : ""}`;
  for (const l of draft.lines) {
    const li = document.createElement("li"), small = document.createElement("small");
    li.textContent = l.description || `Product ${l.product_id}`;
    small.textContent = `${l.quantity ?? "?"} × · ${l.gross_cents === null ? "price to check" : euro(l.gross_cents)}`;
    li.append(small);
    $("lines").append(li);
  }
  $("lines").hidden = false;
  $("send").hidden = false;
  $("send").onclick = async () => { $("send").disabled = true; await chrome.runtime.sendMessage({ type: "send-draft", draft }); window.close(); };
}
void run();
