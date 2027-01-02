/* How often a deck's openings work. No page code here, so it can be run on its own. */
const COLORS = "WUBRGC";
const isLand = (c) => c.type.split("—")[0].includes("Land");

const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return k < 0 || k > n ? 0 : r; };
/* chance of between lo and hi lands among "seen" cards from a library of "size" holding "lands" */
export function between(size, lands, seen, lo, hi = seen) {
  let p = 0;
  for (let k = lo; k <= Math.min(hi, seen); k++) p += (choose(lands, k) * choose(size - lands, seen - k)) / choose(size, seen);
  return p;
}

/* the colored symbols of a cost, each as the colors that would pay it */
export const pips = (cost) => [...cost.split("//")[0].matchAll(/\{([^}]+)\}/g)]
  .map(([, s]) => (s.includes("P") || /\d/.test(s) ? "" : [...s].filter((x) => COLORS.includes(x)).join("")))
  .filter(Boolean);

/* can every symbol be paid by a different one of these lands? */
function covers(need, lands) {
  const used = [];
  const place = (i) => i === need.length || lands.some((makes, j) => {
    if (used[j] || ![...need[i]].some((x) => makes.includes(x))) return false;
    used[j] = true;
    const ok = place(i + 1);
    used[j] = false;
    return ok;
  });
  return place(0);
}

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The chance of having the lands and colors for a card on the turn matching its mana value, going first,
   from seven cards and one draw a turn after that, playing one land a turn. */
export function onTime(library, card, own, trials = 20000) {
  const turn = Math.max(1, Math.ceil(card.mv)), need = pips(card.cost), random = seeded(1), deck = [...library];
  /* a card that fetches a land can bring whichever of the commander's colors is short */
  const fetched = own.length ? own : ["C"];
  const makes = deck.map((c) => (!isLand(c) ? null : /search your library for [^.]*\b(land|plains|island|swamp|mountain|forest)/i.test(c.text) ? fetched : c.makes ?? []));
  const order = deck.map((_, i) => i);
  let good = 0;
  for (let n = 0; n < trials; n++) {
    const lands = [];
    let held = 0, played = 0;
    for (let i = 0; i < 6 + turn && i < order.length; i++) {
      const j = i + ((random() * (order.length - i)) | 0);
      [order[i], order[j]] = [order[j], order[i]];
      if (makes[order[i]]) { lands.push(makes[order[i]]); held++; }
      if (i >= 6 && held) { held--; played++; }
    }
    if (played >= Math.min(turn, card.mv) && covers(need, lands)) good++;
  }
  return good / trials;
}

export function odds(d) {
  const library = d.cards.filter((e) => !e.cmd).flatMap((e) => Array(e.qty).fill(e.card));
  if (library.length < 40) return null;
  const size = library.length, lands = library.filter(isLand).length;
  const hand = between(size, lands, 7, 2, 4);
  const own = [...new Set(d.cards.filter((e) => e.cmd).flatMap((e) => e.card.ci))];
  return {
    size, lands, hand, withMulligan: 1 - (1 - hand) ** 2,
    drops: [3, 4, 5].map((turn) => [turn, between(size, lands, 6 + turn, turn)]),
    commanders: d.cards.filter((e) => e.cmd).map((e) => e.card).map((c) => ({ name: c.name, turn: Math.max(1, Math.ceil(c.mv)), chance: library.every((x) => !isLand(x) || x.makes) ? onTime(library, c, own) : null })),
  };
}
