/** Dois tons (a/b) que se alternam de um dia para o seguinte: o Handover colore a data do fato com a cor da casa. */
export function dayTone(day: string): "a" | "b" {
  const [y, m, d] = day.split("-").map(Number);
  const days = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  return days % 2 === 0 ? "a" : "b";
}
