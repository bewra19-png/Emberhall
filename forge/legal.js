/* Keeps a game from starting with a deck that breaks the rules, and offers to put it right. */
import { el, button, modal } from "./util.js";
import { problems } from "./rules.js";
import { decks, fetchCards, cleanCard, missing, commit, show } from "./decks.js";
import { replacement, basicFor } from "./standins.js";

export const deckProblems = (d) => problems(d, missing);

/* the banned list changes, so saved decks ask again once in each visit */
const checked = new WeakSet();
export async function refreshLegality(d, progress) {
  if (checked.has(d)) return;
  try {
    const found = await fetchCards(d.cards.map((e) => e.card.name), progress);
    for (const e of d.cards) {
      const now = found.get(e.card.name.split(" // ")[0].toLowerCase());
      if (now) e.card.legal = now.legal;
    }
    checked.add(d);
  } catch { /* offline: go by what was saved */ }
}

/* the cards that would leave and arrive, or why it has to be done by hand */
function plan(d) {
  const found = deckProblems(d), cards = d.cards.map((e) => ({ ...e })), out = [], add = [];
  for (const p of found) {
    if (!p.entry) continue;
    const e = cards[d.cards.indexOf(p.entry)];
    e.qty -= p.extra;
    out.push({ card: e.card, qty: p.extra });
  }
  const leaders = cards.filter((e) => e.cmd);
  if (!leaders.length || found.some((p) => !p.entry && !p.text.includes("needs exactly"))) return null;
  const colors = [...new Set(leaders.flatMap((e) => e.card.ci))];
  const short = 100 - cards.reduce((a, e) => a + e.qty, 0);
  if (short < 0) return null;
  const taken = new Set(cards.filter((e) => e.qty).map((e) => e.card.name).concat(out.map((x) => x.card.name)));
  const like = out.flatMap((x) => Array.from({ length: x.qty }, () => x.card));
  const lands = cards.reduce((a, e) => a + (e.card.type.includes("Land") ? e.qty : 0), 0);
  let basics = 0;
  for (let i = 0; i < short; i++) {
    let name = like[i] && replacement(like[i], colors, taken);
    /* nothing to copy: lands until there are enough, then cards that draw */
    if (!name && !like[i] && lands + basics >= 37) name = replacement({ type: "Sorcery", text: "", mv: 3 }, colors, taken);
    if (!name) { name = basicFor(colors, basics); basics++; } else taken.add(name);
    add.push(name);
  }
  return { cards: cards.filter((e) => e.qty > 0), out, add };
}

async function apply(d, fix, say) {
  const found = await fetchCards(fix.add, say);
  const cards = fix.cards;
  for (const name of fix.add) {
    const card = found.get(name.toLowerCase()) ?? cleanCard({ name, layout: "normal", type: "Basic Land" });
    const e = cards.find((x) => x.card.name === card.name);
    if (e) e.qty++; else cards.push({ card, qty: 1, cmd: false });
  }
  /* a precon stays as printed; the changes go into a copy of it */
  if (decks.includes(d)) { d.cards = cards; commit(); return d; }
  const copy = { ...d, cards };
  for (let i = 2; decks.some((x) => x.name === copy.name); i++) copy.name = `${d.name} (${i})`;
  decks.push(copy);
  show(decks.length - 1);
  return copy;
}

const tally = (names) => [...names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map())].map(([n, q]) => (q > 1 ? `${q} ${n}` : n)).join(", ");

export function explain(d, toast, title = "This deck is not legal yet") {
  const found = deckProblems(d), fix = plan(d);
  const list = el("ul", {}, ...found.map((p) => el("li", { textContent: p.text })));
  const body = el("div", { className: "stops" }, list);
  if (fix && (fix.out.length || fix.add.length)) {
    const apply_ = button(decks.includes(d) ? "Make these changes" : "Make these changes in a copy", async () => {
      apply_.disabled = true;
      try {
        const done = await apply(d, fix, () => {});
        const mine = document.querySelector("#myDeck"), friend = document.querySelector("#friendDeck");
        for (const select of [mine, friend]) select.value = String(decks.indexOf(done));
        document.querySelector("#modal").classList.remove("on");
        toast(`${done.name} is ready. Start the game again.`);
      } catch (e) { apply_.disabled = false; toast("Could not make the changes: " + e.message); }
    }, "go");
    if (fix.out.length) body.append(el("p", { textContent: "Take out: " + tally(fix.out.flatMap((x) => Array(x.qty).fill(x.card.name))) }));
    if (fix.add.length) body.append(el("p", { textContent: "Put in: " + tally(fix.add) }));
    body.append(el("div", { className: "row" }, apply_));
  } else {
    const absent = d.cards.some((e) => e.cmd && missing(e.card));
    body.append(el("p", { className: "dim", textContent: absent ? "The game engine does not have this commander yet, so choose another deck." : "This one has to be changed by hand on the Decks tab: pick a commander that is allowed, or take cards out until there are 100." }));
  }
  modal(title, [], [body]);
}
