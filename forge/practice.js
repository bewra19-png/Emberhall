/* Solo practice: draw, mulligan and play out turns to see how a deck flows. No rules are enforced. */
import { $, el, button, picture, preview, hidePreview, modal, shuffle } from "./util.js";
import { pickDeck } from "./precons.js";
import { play } from "./sounds.js";

let state = null, uid = 0;
const isLand = (c) => c.type.split("—")[0].includes("Land");

async function start() {
  const say = (t) => ($("#practiceMsg").textContent = t);
  let d;
  try { d = await pickDeck($("#practiceDeck").value, say); } catch (e) { return say("Could not load the deck: " + e.message); }
  say("");
  if (!d?.cards.length) return ($("#practiceMsg").textContent = "Make or import a deck first.");
  const all = d.cards.flatMap((e) => Array.from({ length: e.qty }, () => ({ id: ++uid, card: e.card, cmd: e.cmd })));
  state = { deck: all, mulligans: 0 };
  deal();
}
function deal() {
  const commanders = state.deck.filter((c) => c.cmd), library = shuffle(state.deck.filter((c) => !c.cmd));
  Object.assign(state, { library, command: commanders, hand: library.splice(0, 7), field: [], graveyard: [], exile: [], turn: 1, life: 40, lands: 0, choosing: true });
  play("draw");
  render();
}
/* the first mulligan is free in Commander; after that one card goes to the bottom for each */
const owed = () => Math.max(0, state.mulligans - 1);

function move(c, to) {
  for (const zone of ["library", "command", "hand", "field", "graveyard", "exile"]) {
    const i = state[zone].indexOf(c);
    if (i >= 0) state[zone].splice(i, 1);
  }
  c.tapped = false;
  if (to === "bottom") state.library.push(c);
  else if (to === "top") state.library.unshift(c);
  else state[to].push(c);
}
function draw() {
  if (!state.library.length) return ($("#practiceMsg").textContent = "Your library is empty.");
  state.hand.push(state.library.shift());
  play("draw");
  render();
}
function playCard(c) {
  const permanent = !/Instant|Sorcery/.test(c.card.type.split("—")[0]);
  if (isLand(c.card)) state.lands++;
  move(c, permanent ? "field" : "graveyard");
  play(permanent ? "play" : "cast");
  render();
}
function nextTurn() {
  state.turn++;
  state.lands = 0;
  for (const c of state.field) c.tapped = false;
  play("turn");
  draw();
}

function options(c, where) {
  const to = (label, zone) => [label, () => { move(c, zone); render(); }];
  const list = [];
  if (where === "hand") list.push(["Play", () => playCard(c)], to("Discard", "graveyard"));
  if (where === "command") list.push(["Cast", () => playCard(c)]);
  if (where !== "hand") list.push(to("To hand", "hand"));
  if (where === "field") list.push(to("To graveyard", "graveyard"), to("To command zone", "command"));
  if (where !== "exile") list.push(to("Exile", "exile"));
  list.push(to("Top of library", "top"), to("Bottom of library", "bottom"));
  modal(c.card.name, list);
}

function node(c, where) {
  const b = el("button", { className: "card" + (c.tapped ? " tapped" : ""), type: "button" });
  b.setAttribute("aria-label", c.card.name);
  b.append(el("b", { textContent: c.card.name }), el("br"), c.card.type);
  if (c.card.img) b.append(picture(c.card.img, c.card.name));
  if (where === "command") b.append(el("span", { className: "badge", textContent: "★" }));
  b.onmouseenter = () => preview(c.card.img, c.card.img ? "" : c.card.text);
  b.onmouseleave = hidePreview;
  b.oncontextmenu = (e) => { e.preventDefault(); hidePreview(); options(c, where); };
  b.onclick = () => {
    hidePreview();
    if (state.choosing) {
      if (where !== "hand" || !state.picking) return;
      move(c, "bottom");
      if (--state.picking === 0) state.choosing = false;
      render();
    } else if (where === "field") { c.tapped = !c.tapped; play("tap"); render(); }
    else if (where === "hand") playCard(c);
    else options(c, where);
  };
  return b;
}

function pile(title, zone) {
  return button(`${title} (${state[zone].length})`, () => modal(title, [], state[zone].map((c) => node(c, zone))));
}
const zoneRow = (cards, where, cls = "") => el("div", { className: "zone " + cls }, ...cards.map((c) => node(c, where)));

function render() {
  const box = $("#practiceTable");
  $("#practiceMsg").textContent = "";
  if (!state) return box.replaceChildren();
  const lands = state.hand.filter((c) => isLand(c.card)).length;
  const bar = el("div", { className: "panel" });
  if (state.choosing) {
    bar.append(el("h3", { textContent: state.picking ? `Click ${state.picking} card(s) to put on the bottom` : "Your opening hand" }),
      el("div", { className: "dim", textContent: `${lands} land(s) in hand` + (state.mulligans ? ` · mulligans taken: ${state.mulligans}` : "") }));
    if (!state.picking) bar.append(el("div", { className: "row" },
      button("Keep", () => { if (owed()) state.picking = owed(); else state.choosing = false; render(); }, "go"),
      button("Mulligan", () => { state.mulligans = Math.min(7, state.mulligans + 1); deal(); })));
  } else {
    const life = (n) => () => { state.life += n; render(); };
    bar.append(el("h3", { textContent: `Turn ${state.turn}` }),
      el("div", { className: "dim", textContent: `Lands played this turn: ${state.lands} · library ${state.library.length}. Click a card in hand to play it, a card on the table to tap it. Right-click or use "Move a card" for more.` }),
      el("div", { className: "row" }, button("Next turn", nextTurn, "go"), button("Draw a card", draw),
        button("Shuffle", () => { shuffle(state.library); render(); }),
        button("Move a card", () => modal("Move which card?", [], [...state.command.map((c) => [c, "command"]), ...state.field.map((c) => [c, "field"]), ...state.hand.map((c) => [c, "hand"])].map(([c, where]) => {
          const n = node(c, where);
          n.onclick = () => options(c, where);
          return n;
        }))),
        el("span", { className: "life", textContent: state.life }), button("−1", life(-1)), button("+1", life(1)),
        pile("Graveyard", "graveyard"), pile("Exile", "exile"),
        button("Search library", () => modal("Library", [["Shuffle and close", () => { shuffle(state.library); render(); }]], [...state.library].sort((a, b) => a.card.name.localeCompare(b.card.name)).map((c) => node(c, "library"))))));
  }
  const parts = [bar];
  if (!state.choosing) parts.push(zoneRow(state.field.filter((c) => !isLand(c.card)), "field"), zoneRow(state.field.filter((c) => isLand(c.card)), "field"));
  parts.push(el("div", { className: "dim", textContent: "Command zone and hand" }), el("div", { className: "zone hand" }, ...state.command.map((c) => node(c, "command")), ...state.hand.map((c) => node(c, "hand"))));
  box.replaceChildren(...parts);
}

export function initPractice() {
  $("#practiceBtn").onclick = start;
  $("#practiceDeck").onchange = () => { state = null; render(); };
}
