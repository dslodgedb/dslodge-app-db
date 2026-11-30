// Diagramas do manual (SVG em linha, sem dependências). Cores combinam com o sistema.
const C = { ink: "#231a12", acc: "#a64b0a", accL: "#fbe9d6", line: "#bda58d", ok: "#2f7d4f", okL: "#e2f1e7", red: "#b3261e", redL: "#fbe4e1", blue: "#245c8f", blueL: "#e4eef8", grey: "#f1e9de", mut: "#6b5a4b" };
const KIND = {
  n: { f: "#fff", s: C.line, t: C.ink },
  a: { f: C.accL, s: C.acc, t: C.ink },
  g: { f: C.okL, s: C.ok, t: C.ink },
  r: { f: C.redL, s: C.red, t: C.ink },
  b: { f: C.blueL, s: C.blue, t: C.ink },
  d: { f: C.acc, s: C.acc, t: "#fff" },
  m: { f: C.grey, s: C.line, t: C.mut },
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const lines = (txt, max) => {
  const out = [];
  for (const part of String(txt).split("\n")) {
    let cur = "";
    for (const w of part.split(" ")) {
      if ((cur + " " + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim();
    }
    if (cur) out.push(cur);
  }
  return out;
};
export function svg(w, h, inner) {
  return `<svg class="dg" viewBox="0 0 ${w} ${h}" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Inter, 'DejaVu Sans', sans-serif" font-size="13">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${C.mut}"/></marker></defs>${inner}</svg>`;
}
export function box(x, y, w, h, txt, k = "n", o = {}) {
  const c = KIND[k];
  const max = Math.max(8, Math.floor(w / (o.fs ?? 13) * 1.75));
  const ls = lines(txt, max);
  const lh = (o.fs ?? 13) + 3;
  const y0 = y + h / 2 - ((ls.length - 1) * lh) / 2 + 4;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx ?? 10}" fill="${c.f}" stroke="${c.s}" stroke-width="1.5"/>` +
    ls.map((l, i) => `<text x="${x + w / 2}" y="${y0 + i * lh}" text-anchor="middle" fill="${c.t}" font-size="${o.fs ?? 13}" ${o.bold ? 'font-weight="600"' : ""}>${esc(l)}</text>`).join("");
}
export function diamond(x, y, w, h, txt, k = "a") {
  const c = KIND[k];
  const ls = lines(txt, Math.floor(w / 8));
  const cx = x + w / 2, cy = y + h / 2;
  return `<polygon points="${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}" fill="${c.f}" stroke="${c.s}" stroke-width="1.5"/>` +
    ls.map((l, i) => `<text x="${cx}" y="${cy - ((ls.length - 1) * 8) + i * 16 + 4}" text-anchor="middle" fill="${c.t}" font-size="12">${esc(l)}</text>`).join("");
}
export function arrow(x1, y1, x2, y2, label = "", o = {}) {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.color ?? C.mut}" stroke-width="1.8" ${o.dash ? 'stroke-dasharray="5 4"' : ""} marker-end="url(#ar)"/>` +
    (label ? `<text x="${mx + (o.dx ?? 0)}" y="${my + (o.dy ?? -6)}" text-anchor="middle" fill="${C.mut}" font-size="11.5">${esc(label)}</text>` : "");
}
export function label(x, y, txt, o = {}) {
  return `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? "start"}" fill="${o.color ?? C.mut}" font-size="${o.fs ?? 12}" ${o.bold ? 'font-weight="600"' : ""}>${esc(txt)}</text>`;
}
// Fila de caixas com setas entre elas
export function row(items, { y = 20, w = 120, h = 54, gap = 26, x0 = 12, k = "n" } = {}) {
  let s = "";
  items.forEach((it, i) => {
    const x = x0 + i * (w + gap);
    const [txt, kk] = Array.isArray(it) ? it : [it, k];
    s += box(x, y, w, h, txt, kk);
    if (i < items.length - 1) s += arrow(x + w + 2, y + h / 2, x + w + gap - 2, y + h / 2);
  });
  return s;
}
export const colors = C;

// ---------------------------------------------------------------- diagramas
export const D = {};

D.mapa = svg(900, 330, [
  box(330, 10, 240, 44, "DS Lodge — o caderno digital das duas casas", "d", { bold: true }),
  arrow(450, 54, 450, 80),
  `<line x1="95" y1="80" x2="805" y2="80" stroke="${C.line}" stroke-width="1.5"/>`,
  ...[
    [10, "Overview", "Home\nDaily Tasks\nNotifications"],
    [155, "Residents & Presence", "Residents\nWelfare Check\nSeen · Absences\nNo Shows · Warnings\nBed map · Continuity"],
    [300, "Occurrences", "Handover\nMaintenance"],
    [445, "Services", "Fridge\nFood Delivery\nDinner\nLaundry"],
    [590, "Team & Management\n(só Admin)", "Roster · Purchases\nHours · Holidays\nReports · People\nAudit · Settings"],
    [735, "Settings\n(todos)", "My account\nNotifications\n(Admin: Handover,\nSystem, Registers)"],
  ].flatMap(([x, t, items]) => [
    `<line x1="${x + 70}" y1="80" x2="${x + 70}" y2="98" stroke="${C.line}" stroke-width="1.5"/>`,
    box(x, 98, 140, 48, t, "a", { bold: true }),
    box(x, 154, 140, 150, items, "n", { fs: 12 }),
  ]),
].join(""));

D.perfis = svg(900, 250, [
  box(20, 20, 250, 56, "Conta de casa (Staff)\nrecepção de cada casa", "a", { bold: true }),
  box(325, 20, 250, 56, "Conta Admin\nManager · Owner · Developer", "d", { bold: true }),
  box(630, 20, 250, 56, "Porter e Cleaner\nsó aparecem na escala", "m", { bold: true }),
  box(20, 96, 250, 130, "• Vê só a própria casa\n• Faz Welfare Check, Seen, Handover, Dinner, Fridge, Laundry, entregas\n• Não vê Roster, Hours, Reports, People, Audit", "n", { fs: 12 }),
  box(325, 96, 250, 130, "• Vê as duas casas e troca de casa\n• Tudo da conta de casa +\n• Roster, Purchases, Hours, Reports, People, Audit, Settings completo\n• Entra com e-mail, senha e código por e-mail", "n", { fs: 12 }),
  box(630, 96, 250, 130, "• Não têm login\n• Existem para montar o Roster e calcular horas\n• Quem trabalha na recepção usa a conta da casa", "n", { fs: 12 }),
].join(""));

D.dia = (() => {
  const x0 = 40, W = 820, hr = (h) => x0 + ((h - 7 + 24) % 24) * (W / 24);
  const ticks = [7, 9, 11, 13, 15, 17, 19, 21, 23, 1, 3, 5, 7];
  let s = "";
  s += box(x0, 34, hr(19) - x0, 34, "Turno Day · 07:00–19:00", "a", { bold: true });
  s += box(hr(19), 34, x0 + W - hr(19), 34, "Turno Night · 19:00–07:00", "b", { bold: true });
  s += box(hr(12), 78, x0 + W - hr(12) - (W / 24) * 7 - 0, 30, "Float · 12:00–24:00 (as duas casas)", "g");
  s += box(hr(9), 118, hr(13) - hr(9), 28, "Limpeza 09–13", "m", { fs: 12 });
  ticks.forEach((h, i) => { const x = x0 + i * (W / 12); s += `<line x1="${x}" y1="152" x2="${x}" y2="160" stroke="${C.mut}"/>` + label(x, 176, String(h).padStart(2, "0") + ":00", { anchor: "middle", fs: 11 }); });
  s += `<line x1="${x0}" y1="156" x2="${x0 + W}" y2="156" stroke="${C.mut}" stroke-width="1.5"/>`;
  s += label(x0, 16, "O dia do sistema (dia operacional) vai das 07:00 às 07:00, hora de Dublin", { bold: true, color: C.ink, fs: 13 });
  s += label(x0, 204, "Às 01:00 de terça ainda é o dia operacional de segunda. Welfare Checks acontecem em horários fixos (Settings > System) e a Handover tem checks de 2 em 2 horas.", { fs: 11.5 });
  return svg(900, 215, s);
})();

D.rotina = svg(900, 150, row([
  ["Entrou no turno:\nabra a Home", "a"], ["Handover:\nOpen shift", "a"], ["Welfare Check\nnos horários", "g"], ["Registre tudo\nno Handover", "n"], ["Jantar, geladeira,\nentregas, lavanderia", "n"], ["Fim: Seen e\nHand Over Shift", "d"],
], { w: 122, gap: 24, y: 40, x0: 10 }));

D.morador = (() => {
  let s = "";
  s += box(10, 30, 120, 54, "Admit Resident\n(PASS ID)", "g");
  s += arrow(132, 57, 168, 57);
  s += box(170, 30, 140, 54, "Estadia ativa\nWelfare Check · Seen", "a");
  s += arrow(312, 57, 348, 57);
  s += box(350, 30, 140, 54, "Cancel Bed\n(com motivo)", "r");
  s += arrow(492, 57, 528, 57);
  s += box(530, 30, 150, 54, "Confirm Cancellation\n(Admin)", "r");
  s += arrow(682, 57, 718, 57);
  s += box(720, 30, 160, 54, "Cama livre\nex-residente (histórico)", "m");
  s += box(170, 130, 140, 50, "Transfer\n(troca de cama/quarto)", "n");
  s += arrow(240, 86, 240, 128, "", { dash: true });
  s += box(170, 200, 140, 50, "Absence\n(cama guardada)", "b");
  s += arrow(210, 130, 210, 86, "", { dash: true });
  s += box(350, 130, 140, 50, "Withdraw Cancellation\n(desfaz a decisão)", "g");
  s += arrow(420, 128, 420, 86, "", { color: C.ok });
  s += label(570, 130, "Se a pessoa volta a aparecer, a decisão pode", { fs: 11.5 });
  s += label(570, 146, "ser retirada antes da confirmação.", { fs: 11.5 });
  s += label(330, 220, "Readmitir um ex-residente usa o mesmo PASS ID: o cadastro volta, com uma nova estadia.", { fs: 11.5 });
  return svg(900, 270, s);
})();

D.presenca = (() => {
  let s = "";
  s += diamond(20, 20, 200, 90, "A pessoa foi vista pela equipe?", "a");
  s += arrow(222, 65, 290, 65, "sim");
  s += box(292, 40, 170, 50, "Seen (Day ou Night)", "g");
  s += arrow(120, 112, 120, 150, "não");
  s += diamond(20, 152, 200, 90, "Avisou que ia sair?", "a");
  s += arrow(222, 197, 290, 197, "sim");
  s += box(292, 172, 170, 50, "Absence registrada\n(não é No Show)", "b");
  s += arrow(120, 244, 120, 280, "não");
  s += box(20, 282, 200, 50, "No Show", "r");
  s += label(500, 50, "Contam como visto: Welfare Check marcado Seen,", { fs: 11.5 });
  s += label(500, 66, "Dinner recebido e chegada do dia.", { fs: 11.5 });
  s += label(500, 200, "Home e No Shows mostram a lista de manhã.", { fs: 11.5 });
  s += label(260, 310, "A gestão revisa cada nome: se foi engano, registre o Seen ou a ausência que faltou.", { fs: 11.5 });
  return svg(900, 345, s);
})();

D.codigo = (() => {
  let s = "";
  s += label(450, 26, "Anatomia do código de report", { anchor: "middle", bold: true, color: C.ink, fs: 14 });
  s += box(120, 40, 200, 70, "AMS", "d", { fs: 30, bold: true });
  s += box(330, 40, 280, 70, "261130", "a", { fs: 30, bold: true });
  s += box(620, 40, 160, 70, "008", "g", { fs: 30, bold: true });
  s += label(220, 132, "Casa", { anchor: "middle", bold: true, color: C.ink });
  s += label(220, 148, "AMS = Amiens · CNL = Connolly", { anchor: "middle", fs: 11.5 });
  s += label(470, 132, "Data do registro (AAMMDD)", { anchor: "middle", bold: true, color: C.ink });
  s += label(470, 148, "26 · 11 · 30 = 30/11/2026 (Dublin)", { anchor: "middle", fs: 11.5 });
  s += label(700, 132, "Ordem no dia", { anchor: "middle", bold: true, color: C.ink });
  s += label(700, 148, "001 a 999, por casa", { anchor: "middle", fs: 11.5 });
  s += box(20, 176, 410, 120, "RECEBEM CÓDIGO\n• Notas do Handover\n• Pedidos de manutenção\n• Warning e Final Warning\n• Cancel Bed · Confirm Cancellation · Withdraw Cancellation\n• Desativar Final Warning\n• Cada leitura de geladeira fora da faixa", "g", { fs: 12 });
  s += box(450, 176, 430, 120, "NÃO RECEBEM\n• Welfare Check\n• Abrir e encerrar turno\n• Lavanderia\n• Vínculo de entrega do Tesco\n\nO código nunca muda e nunca é reaproveitado, mesmo que o registro seja anulado.", "m", { fs: 12 });
  return svg(900, 310, s);
})();

D.warning = (() => {
  let s = "";
  s += box(10, 30, 120, 56, "New Warning\n(residente + o que houve)", "a");
  s += arrow(132, 58, 160, 58);
  s += box(162, 30, 130, 56, "O sistema cria a entrada no Handover", "n");
  s += arrow(294, 58, 322, 58);
  s += box(324, 30, 120, 56, "Gera o código\nAMS…", "g");
  s += arrow(446, 58, 474, 58);
  s += box(476, 30, 180, 56, "Pop-up: digite o código de novo (não fecha sozinho)", "d");
  s += arrow(658, 58, 700, 58);
  s += box(702, 30, 180, 56, "Confirmado: Warning registrada", "g");
  s += arrow(566, 88, 566, 130, "fechou a página sem confirmar", { dx: 0, dy: 16 });
  s += box(456, 132, 220, 50, "Fica marcada \"Warning code not confirmed\" (vermelho, visível ao Admin)", "r", { fs: 12 });
  s += box(10, 132, 380, 50, "Alternativa: \"Use a report that already exists\" — usa um report da mesma casa, não anulado, dentro de 7 dias (configurável), em vez de criar outra entrada.", "b", { fs: 12 });
  s += label(10, 214, "Os pop-ups de Cancel Bed, manutenção e geladeira também mostram o código (clicável), mas não pedem para digitar de novo.", { fs: 11.5 });
  return svg(900, 230, s);
})();

D.finalwarning = (() => {
  let s = "";
  s += box(10, 20, 170, 56, "Final Warning ativo\n(etiqueta FW)", "r");
  s += arrow(182, 48, 218, 48);
  s += box(220, 20, 170, 56, "Admin: Deactivate Final Warning", "a");
  s += arrow(392, 48, 428, 48);
  s += box(430, 20, 220, 56, "Mostra o código do report original (clicável)\nDeactivate? Sim / Não\n+ motivo", "n", { fs: 12 });
  s += arrow(652, 48, 688, 48);
  s += box(690, 20, 190, 56, "Nova entrada com código próprio no Handover", "g");
  s += label(10, 112, "A Final Warning deixa de aparecer como ativa, mas o histórico fica para sempre.", { fs: 11.5 });
  return svg(900, 125, s);
})();

D.geladeira = (() => {
  let s = "";
  s += box(10, 30, 130, 56, "Fridge: digite a temperatura", "a");
  s += arrow(142, 58, 170, 58);
  s += diamond(172, 22, 150, 72, "Dentro da faixa?", "a");
  s += arrow(324, 58, 366, 58, "sim");
  s += box(368, 34, 140, 48, "Leitura normal", "g");
  s += arrow(246, 96, 246, 130, "não");
  s += box(150, 132, 190, 56, "Entrada com código no Handover + pop-up com o código + aviso ao Admin", "r", { fs: 12 });
  s += arrow(342, 160, 380, 160);
  s += box(382, 132, 210, 56, "Ponto de atenção em VERMELHO no Handover e na Home", "r", { fs: 12 });
  s += arrow(594, 160, 632, 160);
  s += diamond(634, 122, 140, 76, "Resolvido?", "a");
  s += arrow(776, 160, 810, 160);
  s += box(812, 132, 78, 56, "Sai da lista", "g", { fs: 12 });
  s += label(640, 220, "Saída do vermelho: nova leitura dentro da faixa  ou  \"Mark as handled\" com uma nota do que foi feito.", { fs: 11.5 });
  s += label(10, 220, "Não há mínimo de leituras: cada leitura fora da faixa vira um registro.", { fs: 11.5 });
  return svg(900, 240, s);
})();

D.manutencao = (() => {
  let s = "";
  s += box(10, 30, 140, 56, "New Maintenance Request\n(local, o que houve, prioridade)", "a", { fs: 12 });
  s += arrow(152, 58, 190, 58);
  s += box(192, 30, 120, 56, "Open\n(prazo sugerido)", "n");
  s += arrow(314, 58, 352, 58);
  s += box(354, 30, 130, 56, "In progress", "b");
  s += arrow(486, 58, 524, 58);
  s += box(526, 30, 130, 56, "Resolved", "g");
  s += arrow(252, 88, 252, 130, "passou do prazo", { dy: 12, dx: 40 });
  s += box(160, 132, 200, 50, "Overdue (vermelho) + lembrete ao Admin", "r", { fs: 12 });
  s += arrow(362, 156, 410, 156);
  s += box(412, 132, 250, 50, "Resolved · In progress (novo prazo) · On hold (com nota) · Lembrar em 24 h", "n", { fs: 12 });
  s += label(680, 50, "Prioridades:", { bold: true, color: C.ink });
  s += label(680, 68, "Urgent · Normal · Low", { fs: 12 });
  s += label(680, 86, "Cada pedido recebe um código.", { fs: 12 });
  return svg(900, 200, s);
})();

D.handover = (() => {
  let s = "";
  s += box(10, 30, 120, 56, "Open shift\n(quem assume)", "g");
  s += arrow(132, 58, 160, 58);
  s += box(162, 30, 160, 56, "Escreva a nota\n+ tags + autor", "a");
  s += arrow(324, 58, 352, 58);
  s += box(354, 30, 130, 56, "Save Entry\n(recebe código)", "d");
  s += arrow(486, 58, 514, 58);
  s += box(516, 30, 170, 56, "Timeline do dia\n(todos veem)", "n");
  s += arrow(688, 58, 716, 58);
  s += box(718, 30, 160, 56, "Hand Over Shift\n(passa o turno)", "g");
  s += arrow(420, 88, 420, 126);
  s += box(300, 128, 240, 56, "Tag vermelha (Incident, Health…)\n→ notificação ao Admin", "r", { fs: 12 });
  s += arrow(250, 88, 250, 126, "", { dash: true });
  s += box(10, 128, 220, 56, "Atalhos: New Maintenance Request e New Warning", "b", { fs: 12 });
  s += label(560, 150, "Notas não se apagam: o Admin ou o autor", { fs: 11.5 });
  s += label(560, 166, "podem corrigir ou anular com motivo.", { fs: 11.5 });
  return svg(900, 205, s);
})();

D.rota = (() => {
  let s = "";
  s += box(10, 30, 130, 56, "Roster\n(New Shift, rascunho)", "a");
  s += arrow(142, 58, 170, 58);
  s += box(172, 30, 130, 56, "Publish week", "d");
  s += arrow(304, 58, 332, 58);
  s += box(334, 30, 140, 56, "Dia do turno:\nOpen shift no Handover", "n");
  s += arrow(476, 58, 504, 58);
  s += box(506, 30, 140, 56, "Fim do turno:\nHand Over Shift", "n");
  s += arrow(648, 58, 676, 58);
  s += box(678, 30, 200, 56, "Hours: confirma horários (Confirm Handover Times ou Use Roster Times)", "g", { fs: 12 });
  s += box(10, 120, 300, 52, "Cobertura mínima: 1 pessoa Office no Day e no Night por casa e 1 Float das 12h às 24h. Se faltar, o Admin recebe um aviso.", "r", { fs: 12 });
  s += box(330, 120, 280, 52, "Admin, Porter e Float podem ocupar turnos Day/Night; Cleaner só limpeza.", "b", { fs: 12 });
  s += box(630, 120, 250, 52, "Turno trocado depois de publicar aparece como mudança (coluna nova).", "m", { fs: 12 });
  return svg(900, 190, s);
})();

D.compras = (() => {
  let s = "";
  s += row([["Created\n(New Order)", "a"], ["Placed\n(Mark as placed)", "a"], ["Awaiting Delivery", "b"], ["Delivered", "g"]], { w: 150, gap: 40, y: 20, x0: 20, h: 54 });
  s += box(20, 110, 380, 56, "Tesco: o Admin define quantidade e preço de cada item (Buy standard, Buy more, Buy less, Don't buy).", "n", { fs: 12 });
  s += box(420, 110, 460, 56, "Quando a equipe registra a entrega do Tesco em Food Delivery, ela aparece em \"Tesco deliveries to link\": escolha o pedido e clique em Link. O pedido vira Delivered e o Handover recebe uma nota.", "g", { fs: 12 });
  return svg(900, 180, s);
})();

D.entrega = (() => {
  let s = "";
  s += box(10, 30, 130, 56, "New Delivery\n(fornecedor + produto)", "a");
  s += arrow(142, 58, 170, 58);
  s += box(172, 30, 190, 56, "Campos obrigatórios mudam por fornecedor (ex.: Ripley's exige Batch code e Best before)", "n", { fs: 12 });
  s += arrow(364, 58, 392, 58);
  s += box(394, 30, 130, 56, "Save", "d");
  s += arrow(526, 58, 554, 58);
  s += box(556, 30, 150, 56, "Perto do vencimento: expires soon", "r", { fs: 12 });
  s += arrow(708, 58, 736, 58);
  s += box(738, 30, 142, 56, "Tesco: Admin vincula ao pedido", "g", { fs: 12 });
  return svg(900, 110, s);
})();

D.avisos = (() => {
  let s = "";
  s += box(10, 20, 170, 150, "O QUE GERA AVISO\n• Geladeira fora da faixa\n• Manutenção nova ou vencida\n• Tag vermelha no Handover\n• Warning registrada\n• Entrega recebida ou vencendo\n• Escala abaixo do mínimo\n• Horas para confirmar", "a", { fs: 12 });
  s += arrow(182, 95, 236, 95);
  s += box(238, 50, 190, 90, "Notifications\n(lista na tela)\nMark as read · Mark all as read", "n");
  s += arrow(430, 95, 484, 95);
  s += box(486, 30, 190, 130, "Push no celular dos Admins\n(título com o código do report)\nEscolhido em Settings > Notifications", "g", { fs: 12 });
  s += box(696, 30, 184, 130, "Marcar como lido não resolve o problema: só tira da lista.", "m", { fs: 12 });
  return svg(900, 190, s);
})();

D.bastidores = (() => {
  let s = "";
  s += box(10, 30, 150, 60, "Navegador ou app\n(PWA)", "a");
  s += arrow(162, 60, 200, 60);
  s += box(202, 30, 160, 60, "Site na Vercel\nds-lodge.vercel.app", "n");
  s += arrow(364, 60, 402, 60);
  s += box(404, 30, 170, 60, "Banco e login\n(Supabase)", "n");
  s += arrow(576, 60, 614, 60);
  s += box(616, 30, 130, 60, "Função de push", "b");
  s += arrow(748, 60, 776, 60);
  s += box(778, 30, 102, 60, "Celular\nAdmin", "g");
  s += box(10, 130, 280, 52, "Código no GitHub: toda mudança passa por testes automáticos antes de ir ao ar.", "m", { fs: 12 });
  s += box(310, 130, 280, 52, "Backup do banco a cada hora (GitHub Actions) e testes em massa toda noite.", "m", { fs: 12 });
  s += box(610, 130, 270, 52, "Audit guarda quem fez o quê; ele não pode ser editado.", "m", { fs: 12 });
  return svg(900, 200, s);
})();
