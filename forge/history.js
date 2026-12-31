/* A record of finished games, kept in this browser. */
const KEY = "emberhall.history", MAX = 500;
const str = (v) => (typeof v === "string" ? v.slice(0, 120) : "");

export function clean(g) {
  if (!g || !["win", "loss"].includes(g.result) || !Number(g.t)) return null;
  return { t: Number(g.t), deck: str(g.deck), cmd: str(g.cmd), against: (Array.isArray(g.against) ? g.against : []).slice(0, 3).map(str), result: g.result, turns: Number(g.turns) | 0, friends: Boolean(g.friends) };
}
export function games() {
  try { return (JSON.parse(localStorage.getItem(KEY)) || []).map(clean).filter(Boolean); } catch { return []; }
}
function store(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.sort((a, b) => a.t - b.t).slice(-MAX))); } catch { /* not remembered */ }
  dispatchEvent(new Event("emberhall:history"));
}
export function record(game) {
  const g = clean(game);
  if (g) store([...games(), g]);
}
/* used when a backup is loaded; games already here are not doubled */
export function merge(list) {
  const have = games(), seen = new Set(have.map((g) => g.t));
  store([...have, ...list.map(clean).filter((g) => g && !seen.has(g.t))]);
}
export function clear() { store([]); }

export function tally(list, key) {
  const out = new Map();
  for (const g of list) {
    const row = out.get(g[key]) ?? { win: 0, loss: 0 };
    row[g.result]++;
    out.set(g[key], row);
  }
  return out;
}
