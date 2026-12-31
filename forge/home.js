/* The front page: every deck shown by its commander, with the games played so far. */
import { $, el, button, picture, modal } from "./util.js";
import { decks, show } from "./decks.js";
import { games, tally, clear } from "./history.js";

export function go(view) {
  document.querySelectorAll("nav button,.view").forEach((x) => x.classList.remove("on"));
  document.querySelector(`nav [data-v="${view}"]`).classList.add("on");
  $("#v-" + view).classList.add("on");
  if (view === "home") renderHome();
  dispatchEvent(new CustomEvent("emberhall:view", { detail: view }));
}

/* choose a deck everywhere, then open the page that uses it */
function use(index, view) {
  show(index);
  for (const id of ["#myDeck", "#friendDeck", "#practiceDeck"]) $(id).value = index;
  go(view);
}

const rate = (r) => `${r.win} won · ${r.loss} lost`;

function tile(d, index, record) {
  const commanders = d.cards.filter((e) => e.cmd), cmd = commanders[0]?.card;
  /* the whole card is shown, never cropped, so the artist's name stays on it */
  const art = el("div", { className: "art" }, el("span", { textContent: cmd?.name ?? "No commander yet" }));
  if (cmd?.img) art.append(picture(cmd.img, cmd.name));
  const r = record.get(d.name);
  return el("div", { className: "panel tile" }, art,
    el("strong", { textContent: d.name }),
    el("div", { className: "dim", textContent: commanders.map((e) => e.card.name).join(" + ") || "No commander yet" }),
    el("div", { className: "dim", textContent: r ? rate(r) : "No games yet" }),
    el("div", { className: "row" }, button("Play", () => use(index, "play"), "go"), button("Practice", () => use(index, "practice")), button("Edit", () => use(index, "decks"))));
}

export function renderHome() {
  const list = games(), byDeck = tally(list, "deck");
  const tiles = decks.map((d, i) => (d.cards.length ? tile(d, i, byDeck) : null)).filter(Boolean);
  $("#tiles").replaceChildren(...(tiles.length ? tiles : [el("div", { className: "panel" },
    el("p", { textContent: "No decks yet. Import a list or generate a quick deck to begin." }), button("Make a deck", () => go("decks"), "go"))]));

  const box = $("#record");
  if (!list.length) return box.replaceChildren(el("h3", { textContent: "Your record" }), el("p", { className: "dim", textContent: "Finished games show up here." }));
  const total = list.reduce((a, g) => (a[g.result]++, a), { win: 0, loss: 0 });
  const table = (title, key) => el("table", { className: "mana" }, el("tr", {}, el("th", { textContent: title }), el("th", { textContent: "Won" }), el("th", { textContent: "Lost" }), el("th", { textContent: "Win rate" })),
    ...[...tally(list, key)].filter(([name]) => name).sort((a, b) => b[1].win + b[1].loss - a[1].win - a[1].loss).map(([name, r]) =>
      el("tr", {}, el("td", { textContent: name }), el("td", { textContent: r.win }), el("td", { textContent: r.loss }), el("td", { textContent: Math.round((r.win / (r.win + r.loss)) * 100) + "%" }))));
  const recent = list.slice(-10).reverse().map((g) => el("div", { className: "game" },
    el("b", { className: g.result, textContent: g.result === "win" ? "Won" : "Lost" }),
    ` ${g.deck} vs ${g.against.join(", ")}`,
    el("span", { className: "dim", textContent: ` · turn ${g.turns}${g.friends ? " · with friends" : ""} · ${new Date(g.t).toLocaleDateString()}` })));
  box.replaceChildren(el("h3", { textContent: "Your record" }), el("p", { textContent: `${list.length} games · ${rate(total)}` }),
    table("Deck", "deck"), table("Commander", "cmd"), el("h4", { textContent: "Recent games" }), ...recent,
    button("Clear record", () => modal("Clear your game record?", [["Clear", clear]])));
}

export function initHome() {
  document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => go(b.dataset.v)));
  $("#homeLink").onclick = () => go("home");
  addEventListener("emberhall:history", renderHome);
  addEventListener("emberhall:decks", renderHome);
  renderHome();
}
