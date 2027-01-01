/* One deck against random precons, round after round, until it loses. */
import { $, el, button } from "./util.js";
import { decks } from "./decks.js";
import { precons, pickDeck } from "./precons.js";
import { playMatch, toast } from "./table.js";

const KEY = "emberhall.gauntlet";
const opponentsIn = (round) => Math.min(3, Math.ceil(round / 2));

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s) return { deck: String(s.deck ?? ""), round: Number(s.round) || 0, beaten: Array.isArray(s.beaten) ? s.beaten.map(String) : [], best: Number(s.best) || 0, over: Boolean(s.over) };
  } catch { /* start fresh */ }
  return { deck: "", round: 0, beaten: [], best: 0, over: false };
}
function store(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not remembered */ }
  renderGauntlet();
}

/* the run remembers its deck by name, since the order of the lists can change */
function valueOf(name) {
  const own = decks.findIndex((d) => d.name === name);
  if (own >= 0) return String(own);
  const pre = precons().findIndex((p) => p.name === name);
  return pre >= 0 ? "pre:" + pre : "";
}

async function playRound() {
  const s = load(), say = (t) => ($("#gauntletMsg").textContent = t);
  if ($("#startBtn").disabled) return;
  try {
    const mine = await pickDeck(valueOf(s.deck), say);
    if (!mine?.cards.length) throw new Error(`the deck "${s.deck}" is no longer here`);
    const opponents = [];
    for (let i = 0; i < opponentsIn(s.round); i++)
      opponents.push(await pickDeck("pre:random", say, [mine.name, ...s.beaten, ...opponents.map((o) => o.name)]));
    say("");
    playMatch(mine, opponents, s.round);
  } catch (e) { say("Could not start the round: " + e.message); toast("Could not start the round: " + e.message); }
}

function begin() {
  const value = $("#gauntletDeck").value;
  if (!value) return ($("#gauntletMsg").textContent = "Make or pick a deck first.");
  const name = value.startsWith("pre:") ? precons()[Number(value.slice(4))]?.name : decks[value]?.name;
  store({ ...load(), deck: name, round: 1, beaten: [], over: false });
  playRound();
}

/* called when a gauntlet game ends; returns the buttons for the results screen */
export function roundOver(round, won, opponents, quit) {
  const s = load();
  if (s.round !== round || s.over) return [];
  if (won) {
    store({ ...s, round: round + 1, best: Math.max(s.best, round), beaten: [...s.beaten, ...opponents] });
    return [[`Next round (${round + 1})`, () => { quit(); playRound(); }], ["Back", quit]];
  }
  store({ ...s, over: true });
  return [["Start again", () => { quit(); store({ ...load(), round: 1, beaten: [], over: false }); playRound(); }], ["Back", quit]];
}

export function renderGauntlet() {
  const s = load(), box = $("#gauntletBox");
  const running = s.round > 0 && !s.over;
  const lines = [];
  if (s.best) lines.push(`Best run: ${s.best} round${s.best === 1 ? "" : "s"} won.`);
  if (running) lines.push(`${s.deck}: round ${s.round} is next, against ${opponentsIn(s.round)} opponent${opponentsIn(s.round) === 1 ? "" : "s"}.`);
  else if (s.over) lines.push(`Your last run ended in round ${s.round} with ${s.deck}.`);
  box.replaceChildren(...lines.map((t) => el("p", { textContent: t })),
    ...(running ? [el("div", { className: "row" }, button(`Play round ${s.round}`, playRound, "go"), button("Give up this run", () => store({ ...s, over: true })))]
      : [el("div", { className: "row" }, el("label", {}, "Your deck ", $("#gauntletDeck")), button("Start a run", begin, "go"))]));
}

export function initGauntlet() {
  const select = el("select", { id: "gauntletDeck" });
  $("#gauntletBox").append(select);
  addEventListener("emberhall:decks", () => {
    /* offers the same decks as the ordinary picker */
    const node = $("#gauntletDeck") ?? select, was = node.value;
    node.innerHTML = $("#myDeck").innerHTML;
    node.value = was;
    if (node.selectedIndex < 0) node.selectedIndex = 0;
  });
  renderGauntlet();
}
