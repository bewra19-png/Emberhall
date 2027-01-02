/* The game table. Forge holds every rule; this file only shows its state and sends back the player's answers. */
import { createForgeEngine } from "@manabrew/forge-wasm";
import { extraAssets } from "./extra.js";
import { standIns, initStandIns } from "./standins.js";
import { deckProblems, explain, refreshLegality } from "./legal.js";
import { openReport, noteError, noteAnswer, engineLog, clearReport } from "./report.js";
import { $, el, button, picture, preview, hidePreview, modal, closeModal, shuffle } from "./util.js";
import { tokenImage } from "./tokens.js";
import { newBackground, matPicker } from "./theme.js";
import { tracker } from "./commanders.js";
import { pickDeck } from "./precons.js";
import { stopsAt, turnBar, initKeys } from "./turn.js";
import { roundOver } from "./gauntlet.js";
import * as fx from "./fx.js";
import { arrows, banner } from "./arrows.js";
import { record } from "./history.js";
import { play, soundOn, setSound } from "./sounds.js";
import { decks, generate, toEngineDeck, upgradeDeck, fetchCards } from "./decks.js";

let game = null; // {engine, view, prompt, ui, images, meId, ...}

const STEPS = { untap: "Untap", upkeep: "Upkeep", draw: "Draw", main1: "Main phase", combatBegin: "Start of combat", combatDeclareAttackers: "Attackers", combatDeclareBlockers: "Blockers", combatFirstStrikeDamage: "First strike damage", combatDamage: "Combat damage", combatEnd: "End of combat", main2: "Second main phase", endOfTurn: "End step", cleanup: "Cleanup" };
const DESTINATIONS = { libraryTop: "Top of library", libraryBottom: "Bottom of library", graveyard: "Graveyard", exile: "Exile", hand: "Hand" };
const COLORS = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colorless" };

export const say = (text) => log(text);
const log = (text) => $("#log").prepend(el("div", { textContent: text }));
export function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.style.display = "block";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.style.display = "none"), 6000);
}

/* ---------- lookups ---------- */
const players = () => game.view?.players ?? [];
const player = (id) => players().find((p) => p.id === id);
const nameOf = (id) => (id === game.meId ? "You" : player(id)?.name ?? "Opponent");
const zones = (kind) => (game.view?.zones ?? []).filter((z) => z.zone === kind);
const zoneOf = (kind, owner) => zones(kind).find((z) => z.ownerId === owner) ?? { cards: [], count: 0 };
const seen = (cards) => cards.filter((c) => c.visibility !== "hidden");
const battlefield = () => zones("battlefield").flatMap((z) => seen(z.cards));
function findCard(id) {
  for (const z of game.view?.zones ?? []) for (const c of z.cards) if (c.id === id && c.visibility !== "hidden") return c;
  return game.prompt?.input.cards?.find((c) => c.id === id);
}
const cardName = (id) => findCard(id)?.identity.name ?? "a card";

function imageFor(card) {
  if (card.isFaceDown) return "";
  const known = game.images.get(card.identity.name.split(" // ")[0].toLowerCase());
  /* a token that copies a card wears that card's picture */
  if (!known) return card.identity.isToken ? tokenImage(card, redraw) : "";
  return card.isTransformed && known.img2 ? known.img2 : known.img;
}

/* pictures can arrive in bunches, so draw once for all of them */
let pending = 0;
function redraw() {
  clearTimeout(pending);
  pending = setTimeout(renderAll, 50);
}

/* ---------- cards ---------- */
function cardText(c) {
  const bits = [`${c.identity.name}${c.manaCost && c.manaCost !== "no cost" ? "  " + c.manaCost : ""}`, [...c.supertypes, ...c.types].join(" ") + (c.subtypes.length ? " - " + c.subtypes.join(" ") : "")];
  if (c.text) bits.push(c.text.replace(/\\n/g, "\n"));
  if (c.keywords.length) bits.push(c.keywords.join(", "));
  if (c.power !== null && c.power !== undefined) bits.push(`${c.power}/${c.toughness}${c.damage ? `, ${c.damage} damage` : ""}`);
  return bits.join("\n");
}

function cardNode(c, { small = false, inPlay = false } = {}) {
  const node = el("button", { className: "card", type: "button" });
  node.dataset.id = c.id;
  node.setAttribute("aria-label", c.identity.name);
  const src = imageFor(c);
  node.append(el("b", { textContent: c.isFaceDown ? "Face-down card" : c.identity.name }), el("br"), c.identity.isToken ? "Token " + c.types.join(" ") : c.types.join(" "));
  if (src) node.append(picture(src, c.identity.name));
  if (small) node.classList.add("attached");
  if (inPlay) {
    if (c.tapped) node.classList.add("tapped");
    if (c.summoningSick && c.types.includes("Creature")) node.classList.add("sick");
    if (c.types.includes("Creature")) node.append(el("span", { className: "badge", textContent: `${c.power}/${c.toughness}` }));
    else if (c.types.includes("Planeswalker") && c.counters) node.append(el("span", { className: "badge", textContent: String(Object.values(c.counters)[0] ?? "") }));
    const marks = [];
    for (const [kind, n] of Object.entries(c.counters)) if (n && !(c.types.includes("Planeswalker") && /loyalty/i.test(kind))) marks.push(`${n} ${kind.toLowerCase()}`);
    if (c.damage) marks.push(`${c.damage} dmg`);
    if (marks.length) node.append(el("span", { className: "marks" }, ...marks.map((m) => el("span", { textContent: m }))));
  }
  node.onmouseenter = () => preview(src, inPlay || !src ? cardText(c) : "");
  node.onmouseleave = hidePreview;
  node.oncontextmenu = (e) => {
    e.preventDefault();
    hidePreview();
    modal(c.identity.name, [], [el("div", { className: "large" }, src ? picture(src, c.identity.name) : null, el("div", { textContent: cardText(c) }))]);
  };
  if (inPlay && game.fresh.has(c.id)) node.classList.add("fresh");
  decorate(node, c, inPlay);
  return node;
}

/* what this card means to the question being asked: highlight, label and click */
function decorate(node, c, inPlay) {
  const input = game.auto ? null : game.prompt?.input, ui = game.ui;
  const tag = (text) => node.append(el("span", { className: "tag", textContent: text }));
  if (inPlay && c.isAttacking) tag(c.attackingPlayerId ? "attacks " + nameOf(c.attackingPlayerId) : "attacking");
  const blocked = inPlay && game.view.combatAssignments.find((a) => a.blockerId === c.id);
  if (blocked) tag("blocks " + cardName(blocked.attackerId));
  if (!input) return;
  const act = (fn, chosen) => { node.classList.add(chosen ? "sel" : "can"); node.onclick = () => { hidePreview(); fn(); }; };
  switch (input.type) {
    case "chooseAction": {
      const actions = input.actions.filter((a) => a.cardId === c.id);
      if (actions.length) act(() => chooseFor(c, actions));
      break;
    }
    case "payManaCost": {
      const actions = input.actions.filter((a) => a.cardId === c.id);
      if (actions.length) act(() => chooseFor(c, actions));
      break;
    }
    case "chooseBoardTargets": {
      const ref = input.candidates.find((t) => t.id === c.id);
      if (ref) act(() => toggleTarget(ref), ui.targets.some((t) => t.id === c.id));
      break;
    }
    case "chooseAttackers": {
      const mine = input.attackers.find((a) => a.attackerId === c.id);
      if (mine) {
        const at = ui.attacks.get(c.id);
        if (at) tag("→ " + targetLabel(at));
        act(() => toggleAttacker(mine), Boolean(at));
      } else if (input.attackTargets.some((t) => t.id === c.id)) act(() => { ui.defender = c.id; renderAll(); }, ui.defender === c.id);
      break;
    }
    case "chooseBlockers": {
      if (input.availableBlockerIds.includes(c.id)) {
        const at = ui.blocks.get(c.id);
        if (at) tag("blocks " + cardName(at));
        act(() => toggleBlocker(c.id), Boolean(at) || ui.blocker === c.id);
      } else if (input.attackers.some((a) => a.attackerId === c.id)) act(() => blockAttacker(c.id), false);
      break;
    }
  }
}

/* ---------- reporting a problem ---------- */
/* one line for each answer given, with cards by name */
function answered(prompt, output) {
  const action = output.actionId && prompt.input.actions?.find((a) => a.id === output.actionId);
  const what = action ? `${cardName(action.cardId)}: ${actionLabel(action)}`
    : JSON.stringify(output, (k, v) => (typeof v === "string" && k !== "type" && findCard(v) ? cardName(v) : v)).slice(0, 300);
  let passedOver = "";
  /* an automatic pass only matters if something could have been done instead */
  if (game.auto && output.type === "pass") {
    const could = prompt.input.actions.filter((x) => x.type === "cast" || (x.type === "activateAbility" && !x.isManaAbility));
    if (!could.length) return;
    passedOver = ` (could have: ${could.slice(0, 5).map((x) => `${cardName(x.cardId)}: ${actionLabel(x).slice(0, 60)}`).join("; ")})`;
  }
  noteAnswer(`turn ${game.view?.turn ?? 0} ${game.view?.step ?? ""} ${prompt.input.type}${game.auto ? " (automatic)" : ""} -> ${what}${passedOver}`);
}

function snapshot() {
  const view = game.view, lines = [], names = (cards) => seen(cards).map((c) => c.identity.name + (c.isFaceDown ? " [face down]" : "") + (c.tapped ? " [tapped]" : "")).join("; ") || "-";
  if (view) {
    lines.push("--- Table", `turn ${view.turn}, ${view.step}, ${nameOf(view.activePlayerId)} to play${game.over ? `, over: ${game.over}` : ""}`);
    for (const p of players()) {
      lines.push(`${nameOf(p.id)}: ${p.life} life, hand ${zoneOf("hand", p.id).count}, library ${zoneOf("library", p.id).count}`);
      lines.push("  battlefield: " + names(battlefield().filter((c) => c.controllerId === p.id)));
      for (const kind of ["hand", "command", "graveyard", "exile"]) if (seen(zoneOf(kind, p.id).cards).length) lines.push(`  ${kind}: ${names(zoneOf(kind, p.id).cards)}`);
    }
    lines.push("stack: " + (view.stack.map((s) => `${s.identity.name} (${nameOf(s.controllerId)})`).join("; ") || "empty"));
  }
  const prompt = game.prompt ?? game.lastPrompt;
  if (prompt) lines.push(`--- ${game.prompt ? "Waiting on" : "Last question"}: ${prompt.input.type}`,
    ...(prompt.input.actions ?? []).map((a) => `  can: ${cardName(a.cardId)}: ${actionLabel(a)}`), "screen: " + $("#promptTitle").textContent + " | " + $("#promptText").textContent);
  return { lines, log: [...$("#log").children].map((n) => n.textContent).reverse(), decks: game.decks ?? [] };
}
const report = () => openReport(snapshot(), toast);

/* ---------- answering ---------- */
function respond(output) {
  const prompt = game?.prompt;
  if (!prompt) return;
  try { answered(prompt, output); } catch { /* the report can do without this line */ }
  clearTimeout(game.timer);
  game.prompt = null;
  game.auto = false;
  game.lastPrompt = prompt;
  hidePreview();
  try {
    if (output.type === "cancel") game.commanders.cancel();
    game.engine.respond(prompt.promptId, { type: prompt.input.type, output });
  } catch (error) {
    game.prompt = prompt;
    toast(error.message);
  }
  renderAll();
}

function chooseFor(c, actions) {
  const run = (a) => respond({ type: "act", actionId: a.id });
  if (actions.length === 1) return run(actions[0]);
  /* Forge names both ways of casting a morph or disguise card the same; the face-down one comes second */
  const hides = /\b(mega)?morph\b|\bdisguise\b/i.test(`${c.text ?? ""} ${(c.keywords ?? []).join(" ")}`);
  const casts = actions.filter((a) => a.type === "cast");
  const label = (a) => (hides && casts.length === 2 && casts[0].label === casts[1].label && a === casts[1] ? "Cast face down" : actionLabel(a).replaceAll("CARDNAME", c.identity.name));
  modal(c.identity.name, actions.map((a) => [label(a), () => run(a)]));
}
function actionLabel(a) {
  if (a.type === "cast") return a.label || "Play";
  if (a.type === "undoMana") return "Untap";
  if (a.type === "useResource") return "Use for " + a.resource;
  if (a.type === "releaseResource") return "Take back from " + a.resource;
  if (a.producedMana?.length) return "Add " + a.producedMana.map((m) => COLORS[m.color] ?? m.color ?? "mana").join(" or ");
  const text = a.description || "Use ability";
  return a.cost && !text.includes(":") ? a.cost + ": " + text : text; // Forge's description often states the cost already
}

function toggleTarget(ref) {
  const input = game.prompt.input, list = game.ui.targets, i = list.findIndex((t) => t.id === ref.id);
  if (i >= 0) list.splice(i, 1);
  else {
    if (list.length >= input.maxTargets) list.shift();
    list.push(ref);
  }
  if (input.maxTargets === 1 && input.minTargets === 1 && list.length === 1) return respond({ type: "boardTargets", chosen: list });
  renderAll();
}

const targetLabel = (id) => game.prompt.input.attackTargets.find((t) => t.id === id)?.label ?? nameOf(id);
function toggleAttacker(a) {
  const { attacks, defender } = game.ui;
  if (attacks.has(a.attackerId)) {
    if (!a.mustAttack) attacks.delete(a.attackerId);
    else attacks.set(a.attackerId, defender);
  } else attacks.set(a.attackerId, a.validTargetIds.includes(defender) ? defender : a.validTargetIds[0]);
  renderAll();
}
function toggleBlocker(id) {
  const ui = game.ui, attackers = game.prompt.input.attackers.filter((a) => a.validBlockerIds.includes(id));
  if (ui.blocks.has(id)) { ui.blocks.delete(id); ui.blocker = null; }
  else if (attackers.length === 1) ui.blocks.set(id, attackers[0].attackerId);
  else ui.blocker = ui.blocker === id ? null : id;
  renderAll();
}
function blockAttacker(attackerId) {
  const ui = game.ui, a = game.prompt.input.attackers.find((x) => x.attackerId === attackerId);
  if (!ui.blocker) return toast("Click one of your creatures first, then the attacker it should block.");
  if (!a.validBlockerIds.includes(ui.blocker)) return toast("That creature cannot block this attacker.");
  ui.blocks.set(ui.blocker, attackerId);
  ui.blocker = null;
  renderAll();
}

/* ---------- the question bar ---------- */
function freshUi(input) {
  const ui = { targets: [], attacks: new Map(), blocks: new Map(), blocker: null, picks: [] };
  if (input.type === "chooseAttackers") {
    ui.defender = input.attackTargets[0]?.id;
    for (const a of input.attackers) if (a.mustAttack) ui.attacks.set(a.attackerId, a.validTargetIds[0]);
  }
  if (input.type === "reorder") ui.order = [...input.items];
  if (input.type === "chooseDamageAssignmentOrder") ui.order = [...input.blockerIds];
  if (input.type === "scry") ui.where = new Map(input.cards.map((c) => [c.id, input.zones[0]]));
  if (input.type === "chooseColor") ui.colors = {};
  if (input.type === "chooseCombatDamageAssignment") {
    let left = input.totalDamage;
    const ids = [...input.blockerIds];
    ui.damage = new Map();
    for (const id of ids) {
      const c = findCard(id), lethal = input.attackerHasDeathtouch ? 1 : Math.max(0, (Number(c?.toughness) || 1) - (c?.damage ?? 0));
      const n = Math.min(left, lethal);
      ui.damage.set(id, n);
      left -= n;
    }
    if (input.defenderId) ui.damage.set(input.defenderId, left);
    else if (left && ids.length) ui.damage.set(ids.at(-1), ui.damage.get(ids.at(-1)) + left);
  }
  return ui;
}

/* a card shown inside the question, for choices that are not on the table */
function choiceCard(c, chosen, onclick) {
  const node = cardNode(c);
  node.classList.remove("can", "sel");
  node.classList.add(chosen ? "sel" : "can");
  if (chosen) node.append(el("span", { className: "tag", textContent: "chosen" }));
  node.onclick = () => { hidePreview(); onclick(); };
  return node;
}

function questionBar() {
  const prompt = game.auto ? null : game.prompt, input = prompt?.input, ui = game.ui;
  const title = $("#promptTitle"), text = $("#promptText"), cards = [], buttons = [];
  const turn = game.view ? `Turn ${game.view.turn}, ${nameOf(game.view.activePlayerId) === "You" ? "your turn" : nameOf(game.view.activePlayerId) + "'s turn"}: ${STEPS[game.view.step] ?? game.view.step}` : "Shuffling up...";
  let head = input?.presentation?.title || turn, body = input?.presentation?.description || input?.presentation?.text || "";
  if (prompt?.sourceCard && input.type !== "chooseAction") body = [prompt.sourceCard.identity.name, prompt.sourceAbilityText, body].filter(Boolean).join(": ");
  if (game.over) { head = game.over; body = ""; buttons.push(button("New game", () => (game.engine?.leaveWarning && !game.view?.gameOver ? modal(game.engine.leaveWarning, [["Leave", quit]]) : quit()), "go")); }
  else if (!input) body = game.view?.stack.length ? "Watch the stack..." : "Waiting for the other players...";
  else switch (input.type) {
    case "mulligan": {
      head = "Your opening hand";
      body = input.mulliganCount ? `Mulligans taken: ${input.mulliganCount}` : "Keep these seven cards?";
      buttons.push(button("Keep", () => respond({ type: "mulliganDecision", keep: true }), "go"), button("Mulligan", () => respond({ type: "mulliganDecision", keep: false })));
      break;
    }
    case "mulliganPutBack":
    case "chooseCards": {
      const putBack = input.type === "mulliganPutBack";
      const min = putBack ? input.count : input.min, max = putBack ? input.count : input.max;
      const list = putBack ? input.cards?.length ? input.cards : input.handCardIds.map(findCard).filter(Boolean) : input.cards;
      const send = () => respond(putBack ? { type: "mulliganPutBackDecision", cardIds: ui.picks } : { type: "chooseCardsDecision", chosenCardIds: ui.picks });
      if (putBack) head = `Put ${input.count} card(s) on the bottom`;
      body = [body, `Chosen ${ui.picks.length} of ${min === max ? min : min + " to " + max}`].filter(Boolean).join(". ");
      for (const c of list) cards.push(choiceCard(c, ui.picks.includes(c.id), () => {
        const i = ui.picks.indexOf(c.id);
        if (i >= 0) ui.picks.splice(i, 1);
        else { if (ui.picks.length >= max) ui.picks.shift(); ui.picks.push(c.id); }
        renderAll();
      }));
      const ok = button("Confirm", send, "go");
      ok.disabled = ui.picks.length < min || ui.picks.length > max;
      buttons.push(ok);
      break;
    }
    case "chooseAction": {
      const mine = game.view.activePlayerId === game.meId, waiting = game.view.stack.length;
      head = turn;
      /* a card you may play from somewhere the table does not show, such as the top of your library */
      const shown = new Set(game.view.zones.filter((z) => z.zone !== "library").flatMap((z) => seen(z.cards).map((c) => c.id)));
      for (const id of new Set(input.actions.filter((a) => a.type !== "undoMana" && !shown.has(a.cardId)).map((a) => a.cardId))) {
        const c = findCard(id);
        if (c) cards.push(choiceCard(c, false, () => chooseFor(c, input.actions.filter((a) => a.cardId === id))));
      }
      body = momentary(input, game.view) ? "Your attacker got through. Click a glowing card to swap it in, or continue." : waiting ? "Something is on the stack. Respond with a glowing card, or let it happen." : input.actions.some((a) => a.type === "cast") ? "Click a glowing card to play it." : "Nothing to play right now.";
      buttons.push(button(waiting ? "Let it resolve" : mine && game.view.step === "main1" ? "Go to combat" : "Continue", () => respond({ type: "pass", exhaustStack: false }), "go"));
      if (!waiting) buttons.push(button(mine ? "End turn" : "Skip to next turn", () => { game.skipTurn = game.view.turn; respond({ type: "pass", exhaustStack: false }); }));
      break;
    }
    case "payManaCost": {
      head = `Pay ${input.manaCost} for ${input.cardName}`;
      body = input.actions.some((a) => a.type === "useResource") ? "Click lands to tap them, or click glowing cards to help pay. Tap for me finishes the rest." : "Click lands to tap them.";
      if (input.canConfirmFromPool) buttons.push(button("Confirm", () => respond({ type: "pay", auto: false }), "go"));
      else buttons.push(button("Tap for me", () => respond({ type: "pay", auto: true }), "go"));
      for (const a of input.actions.filter((x) => x.type === "payLife")) buttons.push(button(`Pay ${a.amount} life`, () => respond({ type: "act", actionId: a.id })));
      buttons.push(button("Cancel", () => respond({ type: "cancel" })));
      break;
    }
    case "chooseAttackers": {
      head = "Declare attackers";
      body = input.attackTargets.length > 1 ? "Pick who to attack, then click your creatures." : "Click the creatures that should attack.";
      if (input.attackTargets.length > 1) for (const t of input.attackTargets) buttons.push(button(t.label, () => { ui.defender = t.id; renderAll(); }, ui.defender === t.id ? "go" : ""));
      buttons.push(button("Attack with all", () => { for (const a of input.attackers) ui.attacks.set(a.attackerId, a.validTargetIds.includes(ui.defender) ? ui.defender : a.validTargetIds[0]); renderAll(); }));
      buttons.push(button(ui.attacks.size ? `Confirm ${ui.attacks.size} attacker(s)` : "No attack", () => respond({ type: "declareAttackers", assignments: [...ui.attacks].map(([attackerId, targetId]) => ({ attackerId, targetId })) }), "go"));
      break;
    }
    case "chooseBlockers": {
      head = "Declare blockers";
      body = input.error || "Click your creature, then the attacker it blocks.";
      buttons.push(button(ui.blocks.size ? "Confirm blocks" : "No blocks", () => respond({ type: "declareBlockers", assignments: [...ui.blocks].map(([blockerId, attackerId]) => ({ blockerId, attackerId })) }), "go"));
      break;
    }
    case "chooseBoardTargets": {
      body = [body, `Chosen ${ui.targets.length} of ${input.minTargets === input.maxTargets ? input.minTargets : input.minTargets + " to " + input.maxTargets}. Click a highlighted card or player.`].filter(Boolean).join(". ");
      /* cards in graveyards, exile and the like are offered here */
      const onTable = new Set([...battlefield(), ...seen(zoneOf("hand", game.meId).cards)].map((c) => c.id));
      for (const ref of input.candidates.filter((t) => t.kind === "card" && !onTable.has(t.id))) {
        const c = findCard(ref.id);
        if (c) cards.push(choiceCard(c, ui.targets.some((t) => t.id === ref.id), () => toggleTarget(ref)));
      }
      const ok = button("Confirm", () => respond({ type: "boardTargets", chosen: ui.targets }), "go");
      ok.disabled = ui.targets.length < input.minTargets;
      buttons.push(ok);
      if (input.cancellable) buttons.push(button("Cancel", () => respond({ type: "cancel" })));
      break;
    }
    case "chooseBoolean":
      buttons.push(button(input.confirmLabel || "Yes", () => respond({ type: "decision", value: true }), "go"), button(input.denyLabel || "No", () => respond({ type: "decision", value: false })));
      break;
    case "chooseFromSelection": {
      const single = input.maxTotal === 1;
      const weight = () => ui.picks.reduce((a, i) => a + (input.options[i].weight || 1), 0);
      input.options.forEach((o, i) => {
        const n = ui.picks.filter((x) => x === i).length;
        buttons.push(button((n ? `✓${n > 1 ? "×" + n : ""} ` : "") + o.label, () => {
          if (single) return respond({ type: "selectionDecision", chosenIndices: [i] });
          if (n && (!o.canRepeat || weight() + (o.weight || 1) > input.maxTotal)) ui.picks = ui.picks.filter((x) => x !== i);
          else if (weight() + (o.weight || 1) <= input.maxTotal) ui.picks.push(i);
          renderAll();
        }));
      });
      if (!single || input.minTotal === 0) {
        const ok = button(single ? "None" : "Confirm", () => respond({ type: "selectionDecision", chosenIndices: [...ui.picks].sort((a, b) => a - b) }), "go");
        ok.disabled = weight() < input.minTotal;
        buttons.push(ok);
      }
      break;
    }
    case "chooseColor": {
      const total = Object.values(ui.colors).reduce((a, b) => a + b, 0);
      if (input.amount > 1) body = [body, `Chosen ${total} of ${input.amount}`].filter(Boolean).join(". ");
      for (const color of input.validColors) buttons.push(button((COLORS[color] ?? color) + (ui.colors[color] ? ` ×${ui.colors[color]}` : ""), () => {
        if (input.amount === 1) return respond({ type: "colorDecision", chosenColors: { [color]: 1 } });
        if (ui.colors[color] && !input.repeatAllowed) delete ui.colors[color];
        else if (total < input.amount) ui.colors[color] = (ui.colors[color] ?? 0) + 1;
        renderAll();
      }));
      if (input.amount > 1) {
        const ok = button("Confirm", () => respond({ type: "colorDecision", chosenColors: ui.colors }), "go");
        ok.disabled = total !== input.amount;
        buttons.push(ok, button("Reset", () => { ui.colors = {}; renderAll(); }));
      }
      break;
    }
    case "chooseNumber": {
      const box = el("input", { type: "number", min: input.min, max: input.max, value: ui.number ?? input.min });
      box.oninput = () => (ui.number = box.value);
      box.setAttribute("aria-label", "Number");
      buttons.push(box, button("Confirm", () => respond({ type: "numberDecision", chosenNumber: Math.min(input.max, Math.max(input.min, Math.round(Number(box.value)) || input.min)) }), "go"));
      break;
    }
    case "scry": {
      body = body || "Choose where each card goes. Left is first.";
      for (const c of input.cards) {
        const where = el("select", {}, ...input.zones.map((z) => el("option", { value: z, textContent: DESTINATIONS[z] ?? z })));
        where.value = ui.where.get(c.id);
        where.setAttribute("aria-label", "Destination for " + c.identity.name);
        where.onchange = () => ui.where.set(c.id, where.value);
        cards.push(el("div", { className: "pick" }, cardNode(c), where));
      }
      buttons.push(button("Confirm", () => respond({ type: "scryDecision", zoneCardIds: input.zones.map((z) => input.cards.filter((c) => ui.where.get(c.id) === z).map((c) => c.id)) }), "go"));
      break;
    }
    case "reorder":
    case "chooseDamageAssignmentOrder": {
      const blockers = input.type === "chooseDamageAssignmentOrder";
      if (blockers) head = "Order the blockers for damage";
      body = [body, "First in the list is on the left."].filter(Boolean).join(" ");
      ui.order.forEach((item, i) => {
        const c = blockers ? findCard(item) : item.card;
        const move = button("← Earlier", () => { [ui.order[i - 1], ui.order[i]] = [ui.order[i], ui.order[i - 1]]; renderAll(); });
        move.disabled = i === 0;
        cards.push(el("div", { className: "pick" }, c ? cardNode(c) : el("span", { textContent: item.oracle ?? "?" }), el("span", { textContent: blockers ? "" : (item.oracle ?? "").slice(0, 80) }), move));
      });
      buttons.push(button("Confirm order", () => respond(blockers ? { type: "damageAssignmentOrderDecision", orderedBlockerIds: ui.order } : { type: "reorderDecision", orderedIds: ui.order.map((x) => x.id) }), "go"));
      break;
    }
    case "chooseCombatDamageAssignment": {
      head = `Assign ${input.totalDamage} damage from ${cardName(input.attackerId)}`;
      for (const [id, n] of ui.damage) {
        const label = id === input.defenderId ? (findCard(id) ? cardName(id) : nameOf(id)) : cardName(id);
        const box = el("input", { type: "number", min: 0, max: input.totalDamage, value: n });
        box.oninput = () => ui.damage.set(id, Math.max(0, Math.round(Number(box.value)) || 0));
        cards.push(el("label", { className: "pick" }, label, box));
      }
      buttons.push(button("Confirm", () => {
        const total = [...ui.damage.values()].reduce((a, b) => a + b, 0);
        if (total !== input.totalDamage) return toast(`Assign exactly ${input.totalDamage} damage (now ${total}).`);
        respond({ type: "combatDamageAssignmentDecision", assignments: [...ui.damage].map(([assigneeId, damage]) => ({ assigneeId, damage })) });
      }, "go"));
      break;
    }
    case "revealCards": {
      head = head || "Revealed cards";
      for (const c of input.cards) cards.push(cardNode(c));
      buttons.push(button("OK", () => respond({ type: "revealCardsAcknowledged" }), "go"));
      break;
    }
    default:
      body = `Emberhall cannot answer this question yet (${input.type}). Please use Report a problem and send it to Claude.`;
  }
  title.textContent = head;
  text.textContent = body;
  $("#promptCards").replaceChildren(...cards);
  $("#promptButtons").replaceChildren(...buttons);
}

/* ---------- the board ---------- */
/* Cards that are the same in every way that matters share one stack. Creature tokens are spread out
   whenever they might have to be picked one by one. */
function stackKey(c, input) {
  const basic = c.types.includes("Land") && !c.types.includes("Creature");
  const token = c.identity.isToken && !["chooseAttackers", "chooseBlockers", "chooseBoardTargets"].includes(input?.type);
  if ((!basic && !token) || c.attachmentIds.length || c.isAttacking || game.view.combatAssignments.some((a) => a.blockerId === c.id)) return c.id;
  return JSON.stringify([c.identity.name, c.tapped, c.summoningSick && c.types.includes("Creature"), c.power, c.toughness, c.damage, c.counters, c.keywords, game.fresh.has(c.id),
    (input?.actions ?? []).some((a) => a.cardId === c.id), input?.type === "chooseBoardTargets" && input.candidates.some((t) => t.id === c.id)]);
}
const CARD_BACK = "https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg";

const taxLabel = (p) => {
  const taxes = game.commanders.of(p.id).map((c) => game.commanders.tax(c.id));
  return taxes.some(Boolean) ? `Tax +${taxes.join(" / +")}` : "Commander";
};
/* 21 combat damage from one commander loses the game, so each one is counted apart */
const damageChips = (p) => Object.entries(p.commanderDamage).filter(([, n]) => n).map(([id, n]) => {
  const name = game.commanders.name(id);
  const chip = el("div", { className: "cmdmg" + (n >= 15 ? " danger" : ""), textContent: `${name.split(",")[0]} ${n}/21` });
  chip.title = `Commander damage from ${name}: ${n} of 21`;
  return chip;
});

/* the places every player has: commander, deck, graveyard and exile */
function zoneRail(p, mine) {
  const slot = (kind, label, count, ...inside) =>
    el("div", { className: "slot " + kind }, el("div", { className: "holder" }, ...inside), el("span", { textContent: count === null ? label : `${label} ${count}` }));

  const commanders = seen(zoneOf("command", p.id).cards).map((c) => cardNode(c));
  const library = zoneOf("library", p.id).count;
  const back = el("div", { className: "back", title: `${library} cards` });
  if (library) back.append(picture(CARD_BACK, "Card back"));

  const pile = (kind, label) => {
    const z = zoneOf(kind, p.id), cards = seen(z.cards), whose = mine ? "Your" : p.name + "'s";
    const open = () => modal(`${whose} ${label.toLowerCase()}`, [], cards.map((c) => {
      const node = cardNode(c);
      if (node.onclick) { const act = node.onclick; node.onclick = () => { closeModal(); act(); }; }
      return node;
    }));
    const top = cards.length ? cardNode(cards[cards.length - 1]) : null;
    if (!top) return slot(kind, label, z.count);
    /* a card in here that can be used right now lights the pile up */
    const usable = cards.some((c) => cardNode(c).onclick);
    top.onclick = open;
    top.setAttribute("aria-label", `${whose} ${label.toLowerCase()}, ${z.count} cards`);
    top.className = "card" + (usable ? " can" : "");
    top.querySelector(".marks")?.remove();
    return slot(kind, label, z.count, top);
  };

  return el("div", { className: "rail" },
    slot("commander" + (commanders.length > 1 ? " pair" : ""), taxLabel(p), null, ...commanders),
    slot("library", "Deck", library, ...(library ? [back] : [])),
    pile("graveyard", "Grave"), pile("exile", "Exile"), ...damageChips(p));
}

function playerArea(p) {
  const input = game.prompt?.input, mine = p.id === game.meId;
  const info = el("div", { className: "row" }, el("strong", { textContent: mine ? "You" : p.name }), el("span", { className: "life", textContent: String(p.life) }));
  const hand = zoneOf("hand", p.id), bits = [];
  if (!mine) bits.push(`hand ${hand.count}`);
  if (p.counters.poison) bits.push(`poison ${p.counters.poison}`);
  const pool = Object.entries(p.manaPool).filter(([, n]) => n).map(([c, n]) => `${n}${c}`);
  if (pool.length) bits.push("mana " + pool.join(" "));
  if (p.status !== "playing") bits.push("out of the game");
  info.append(el("span", { className: "dim", textContent: bits.join(" · ") }));
  const here = battlefield().filter((c) => c.controllerId === p.id), ids = new Set(battlefield().map((c) => c.id));
  const lands = el("div", { className: "zone" }), others = el("div", { className: "zone" });
  const groups = new Map();
  for (const c of here.filter((c) => !(c.attachedTo && ids.has(c.attachedTo)))) {
    const key = stackKey(c, input);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  for (const group of groups.values()) {
    const c = group[0];
    const row = c.types.includes("Land") && !c.types.includes("Creature") ? lands : others;
    const node = cardNode(c, { inPlay: true });
    if (group.length > 1) node.append(el("span", { className: "count", textContent: "×" + group.length }));
    row.append(node);
    for (const a of battlefield().filter((x) => x.attachedTo === c.id)) row.append(cardNode(a, { inPlay: true, small: true }));
  }

  const handZone = mine ? el("div", { className: "zone hand" }, ...seen(hand.cards).map((c) => cardNode(c))) : null;
  /* the hand is held like a fan */
  handZone?.childNodes.forEach((node, i) => {
    const off = i - (handZone.childElementCount - 1) / 2, spread = Math.min(1, 8 / handZone.childElementCount);
    node.style.setProperty("--tilt", `${(off * 3.2 * spread).toFixed(2)}deg`);
    node.style.setProperty("--drop", `${Math.min(10, off * off * 0.6 * spread).toFixed(1)}px`);
  });
  const rows = (mine ? [others, lands] : [lands, others]).filter((row) => row.childElementCount);
  const field = el("div", { className: "field" }, ...rows), board = el("div", { className: "board" }, zoneRail(p, mine), field);

  const area = el("div", {}, ...(mine ? [board, info, handZone] : [info, board]));
  const panel = mine ? $("#mePanel") : el("div", { className: "panel" });
  const scrolled = mine ? panel.querySelector(".hand")?.scrollLeft : 0;
  panel.replaceChildren(area);
  panel.dataset.player = p.id;
  if (scrolled) handZone.scrollLeft = scrolled;
  panel.className = "panel" + (game.view.activePlayerId === p.id ? " active" : "");
  panel.onclick = null;
  if (input?.type === "chooseBoardTargets") {
    const ref = input.candidates.find((t) => t.kind === "player" && t.id === p.id);
    if (ref) {
      panel.classList.add("target");
      if (game.ui.targets.some((t) => t.id === p.id)) panel.classList.add("chosen");
      panel.onclick = (e) => { if (!e.target.closest("button")) toggleTarget(ref); };
      info.append(button("Target " + (mine ? "yourself" : p.name), () => toggleTarget(ref), "go"));
    }
  }
  return panel;
}

function stackBox() {
  const box = $("#stackBox"), stack = game.view.stack, input = game.prompt?.input;
  box.style.display = stack.length ? "" : "none";
  box.replaceChildren(el("strong", { textContent: "On the stack" }), el("div", { className: "grid" }, ...stack.map((s) => {
    const src = game.images.get(s.identity.name.split(" // ")[0].toLowerCase())?.img;
    const aims = s.targets.map((t) => (t.kind === "player" ? nameOf(t.id) : cardName(t.id))).join(", ");
    const item = el("div", { className: "stackitem" },
      src ? el("span", { className: "card" }, picture(src, s.identity.name)) : null,
      el("div", {}, el("b", { textContent: `${s.identity.name} (${nameOf(s.controllerId)})` }), el("div", { textContent: s.text }), el("div", { className: "dim", textContent: aims ? "Target: " + aims : "" })));
    const ref = input?.type === "chooseBoardTargets" && input.candidates.find((t) => t.id === s.id || (t.kind === "spell" && t.id === s.sourceId));
    if (ref) {
      item.classList.add("target");
      if (game.ui.targets.some((t) => t.id === ref.id)) item.classList.add("chosen");
      item.onclick = () => toggleTarget(ref);
    }
    item.dataset.stack = s.id;
    return item;
  })));
}

/* the last thing an opponent cast, kept up so it is not missed */
function spotlight() {
  const box = $("#spot"), s = game.spot;
  if (!s) return box.replaceChildren(el("span", { className: "dim", textContent: "What your opponents cast shows up here. Cards with a blue edge are new since your last turn." }));
  const src = game.images.get(s.name.split(" // ")[0].toLowerCase())?.img;
  const aims = s.targets.map((t) => (t.kind === "player" ? nameOf(t.id) : cardName(t.id))).join(", ");
  box.replaceChildren(el("b", { textContent: `${nameOf(s.by)}: ${s.name}` }), ...(src ? [picture(src, s.name)] : []), el("div", { textContent: s.text }), ...(aims ? [el("div", { className: "warn", textContent: "Target: " + aims })] : []));
}

function renderAll() {
  if (!game?.view) return;
  const was = fx.before();
  questionBar();
  stackBox();
  spotlight();
  const others = players().filter((p) => p.id !== game.meId);
  $("#opps").classList.toggle("many", others.length > 1);
  $("#opps").replaceChildren(...others.map(playerArea));
  const me = player(game.meId);
  if (me) playerArea(me);
  fx.after(was);
  turnBar(game.over ? null : game.view, game.meId, renderAll);
  arrows(links());
}

/* who is aiming at what: attacks (including ones not yet confirmed), blocks and targets */
function links() {
  if (game.over) return [];
  const out = [], input = game.auto ? null : game.prompt?.input;
  const card = (id) => ({ kind: "card", id }), end = (id) => (player(id) ? { kind: "player", id } : card(id));
  for (const c of battlefield()) {
    const at = c.attackingPlayerId ?? c.attackingCardId ?? c.attackTargetId;
    if (c.isAttacking && at) out.push({ from: card(c.id), to: end(at), kind: "attack" });
  }
  if (input?.type === "chooseAttackers") for (const [id, at] of game.ui.attacks) out.push({ from: card(id), to: end(at), kind: "attack" });
  for (const a of game.view.combatAssignments) out.push({ from: card(a.blockerId), to: card(a.attackerId), kind: "block" });
  if (input?.type === "chooseBlockers") for (const [id, at] of game.ui.blocks) out.push({ from: card(id), to: card(at), kind: "block" });
  for (const s of game.view.stack) for (const t of s.targets) {
    const to = t.kind === "player" ? { kind: "player", id: t.id } : t.kind === "spell" ? { kind: "spell", id: t.id } : card(t.id);
    out.push({ from: { kind: "spell", id: s.id }, to, kind: "aim" });
  }
  return out;
}

/* ---------- engine events ---------- */
/* actions that exist only once your attacker is past the blockers */
const momentary = (input, view) => view.step === "combatDeclareBlockers" && view.activePlayerId === game.meId &&
  input.actions.some((a) => (a.type === "cast" ? a.mode?.cost === "sneak" : a.type === "activateAbility" && /^(commander )?(ninjutsu|bloodrush)/i.test(a.description ?? "")));

/* Forge asks at every step. Only stop the game when there is a real choice to make. */
function autoAnswer(prompt) {
  const input = prompt.input, view = game.view, full = $("#fullControl").checked;
  if (input.type === "diceRolled") {
    const first = input.rolls?.find((r) => r.highlighted);
    if (first) log(`Dice roll: ${first.label === "You" ? "you go" : first.label + " goes"} first.`);
    return { output: { type: "diceRolledAcknowledged" }, delay: 0 };
  }
  /* with convoke, delve and the like, which cards to use is the player's call */
  const helpers = input.type === "payManaCost" && input.actions.some((a) => a.type === "useResource" || a.type === "releaseResource");
  if (input.type === "payManaCost" && $("#autoPay").checked && !helpers) {
    if (input.canConfirmFromPool) return { output: { type: "pay", auto: false }, delay: 0 };
    /* try once per card; if Forge cannot finish it, the player takes over */
    if (game.autoPaid !== input.cardId + input.manaCost + view.turn) {
      game.autoPaid = input.cardId + input.manaCost + view.turn;
      return { output: { type: "pay", auto: true }, delay: 0 };
    }
    return null;
  }
  if (input.type !== "chooseAction" || full) return null;
  const pass = (delay) => ({ output: { type: "pass", exhaustStack: false }, delay });
  const top = view.stack.at(-1) ?? null;
  const choices = input.actions.some((a) => a.type === "cast" || (a.type === "activateAbility" && !a.isManaAbility));
  if (top) {
    if (top.controllerId === game.meId) return pass(400);
    return choices ? null : pass(1300);
  }
  /* ninjutsu and the like can only be used right now, so stop whatever the chosen stops are */
  if (momentary(input, view)) return null;
  if (game.skipTurn === view.turn) return pass(0);
  const mine = view.activePlayerId === game.meId;
  if (!choices) return pass(mine ? 60 : 250);
  return stopsAt(view.step, mine) ? null : pass(mine ? 60 : 250);
}

function onPrompt(prompt) {
  if (prompt.input.type === "gameOver") return finish();
  if (prompt.decidingPlayerId && game.meId && prompt.decidingPlayerId !== game.meId) return;
  game.prompt = prompt;
  game.ui = freshUi(prompt.input);
  const auto = autoAnswer(prompt);
  game.auto = Boolean(auto);
  if (auto) {
    const current = game;
    current.timer = setTimeout(() => { if (game === current && current.prompt === prompt) respond(auto.output); }, auto.delay);
    if (!auto.delay) return;
  } else game.autoPaid = prompt.input.type === "payManaCost" ? game.autoPaid : null;
  renderAll();
}

/* what happened since the last look: new turns, spells and lands */
function narrate(old, view) {
  if (!old) return;
  if (view.turn !== old.turn) {
    banner(view.activePlayerId === game.meId ? "Your turn" : `${nameOf(view.activePlayerId)}'s turn`, view.activePlayerId === game.meId);
    log(`Turn ${view.turn}: ${view.activePlayerId === game.meId ? "you" : nameOf(view.activePlayerId)}`);
    /* "new" marks last from the end of your turn until your next turn ends */
    if (old.activePlayerId === game.meId) game.fresh.clear();
  }
  const known = new Set(old.stack.map((s) => s.id));
  for (const s of view.stack) if (!known.has(s.id) && s.controllerId !== game.meId) game.spot = { by: s.controllerId, name: s.identity.name, text: s.text, targets: s.targets };
  for (const s of view.stack) if (!known.has(s.id)) log(`${nameOf(s.controllerId)}: ${s.identity.name}${s.targets.length ? " → " + s.targets.map((t) => (t.kind === "player" ? nameOf(t.id) : cardName(t.id))).join(", ") : ""}`);
  const was = new Set(old.zones.filter((z) => z.zone === "battlefield").flatMap((z) => z.cards.map((c) => c.id)));
  for (const c of battlefield()) {
    if (was.has(c.id)) continue;
    if (c.controllerId !== game.meId) game.fresh.add(c.id);
    if (c.types.includes("Land")) log(`${nameOf(c.controllerId)} played ${c.identity.name}`);
  }
}

function onState(state) {
  const old = game.view, before = new Map(players().map((p) => [p.id, p.life]));
  game.view = state.gameView;
  game.meId ??= players().find((p) => p.isHuman)?.id;
  game.commanders.see(game.view);
  narrate(old, game.view);
  fx.changed(old, game.view, game.meId);
  for (const p of players()) {
    const was = before.get(p.id);
    if (was !== undefined && was !== p.life) log(`${nameOf(p.id)}: ${was} → ${p.life} life`);
  }
  const me = player(game.meId);
  if (game.view.gameOver || (me && me.status !== "playing")) return finish();
  renderAll();
}

function finish() {
  if (game.over) return;
  clearTimeout(game.timer);
  const me = player(game.meId), winner = game.view?.winnerId;
  game.over = winner === game.meId ? "You win!" : me && me.status !== "playing" ? "You lost." : winner ? `${nameOf(winner)} wins.`
    : game.view?.turn ? "The game is over." : "Forge could not start this game. A card in one of the decks is probably the cause, so please send Claude both deck lists.";
  game.prompt = null;
  /* only games that reached a result go into the record */
  if (game.view?.turn && (winner || (me && me.status !== "playing"))) record({ ...game.meta, t: Date.now(), against: players().filter((p) => p.id !== game.meId).map((p) => p.name), result: winner === game.meId ? "win" : "loss", turns: game.view.turn });
  arrows([]);
  if (winner === game.meId) play("win", 500);
  else if (game.view?.turn) play("lose", 500);
  log(game.over);
  renderAll();
  if (game.view?.turn) results(winner);
}

function results(winner) {
  const turns = game.view.turn, list = players();
  const rows = list.map((p) => el("tr", { className: p.id === winner ? "winner" : "" },
    el("td", { textContent: (p.id === game.meId ? "You" : p.name) + (p.id === winner ? " (winner)" : "") }),
    el("td", { textContent: game.commanders.of(p.id).map((c) => c.name).join(" + ") }),
    el("td", { textContent: String(p.life) }),
    el("td", { textContent: Object.entries(p.commanderDamage).filter(([, n]) => n).map(([id, n]) => `${n} from ${game.commanders.name(id).split(",")[0]}`).join(", ") || "none" })));
  const head = el("tr", {}, ...["Player", "Commander", "Life", "Commander damage taken"].map((t) => el("th", { textContent: t })));
  const actions = [];
  /* a game with friends is restarted from its lobby instead */
  const round = game.meta.gauntlet;
  if (round) actions.push(...roundOver(round, winner === game.meId, lastGame.opponents.map((d) => d.name), quit));
  else if (!game.engine?.leaveWarning && lastGame) actions.push(["Rematch", () => { const again = lastGame; quit(); start(again); }], ["New opponent", quit]);
  actions.push(["Report a problem", report]);
  modal(game.over, actions, [el("div", { className: "results" }, el("p", { textContent: `The game lasted ${turns} turn${turns === 1 ? "" : "s"}.` }), el("table", { className: "mana" }, head, ...rows))]);
}

function onError(error) {
  console.warn("Forge", error);
  noteError(`${error.code ?? "engine"}: ${error.message ?? error}`);
  if (error.code === "stalePrompt") return;
  toast("Forge: " + (error.message ?? "something went wrong"));
  /* put the question back so the player can answer it differently */
  if (error.code && game.lastPrompt && !game.prompt) {
    game.prompt = game.lastPrompt;
    game.ui = freshUi(game.prompt.input);
    renderAll();
  }
}

/* ---------- starting and leaving ---------- */
/* Lays out an empty table. The caller then connects whatever runs the game and passes its messages in. */
export async function openTable(cards, intro, progress = () => {}, meta = {}) {
  if (game) quit();
  const images = new Map();
  for (const c of cards) {
    const [front, back] = c.name.split(" // ");
    images.set(front.toLowerCase(), c);
    if (back && c.img2) images.set(back.toLowerCase(), { ...c, img: c.img2, img2: "" });
  }
  clearReport();
  const current = (game = { images, meta, commanders: tracker(), view: null, prompt: null, fresh: new Set(), early: [] });
  $("#setup").style.display = "none";
  $("#table").style.display = "";
  newBackground();
  document.body.classList.add("playing");
  $("#promptTitle").textContent = "Shuffling up...";
  for (const id of ["#promptText", "#promptCards", "#promptButtons", "#opps", "#mePanel", "#stackBox", "#spot", "#log"]) $(id).replaceChildren();
  log(intro);
  /* basic lands and the like may have been saved without a picture */
  const missing = [...images.values()].filter((c) => !c.img).map((c) => c.name);
  if (missing.length) fetchCards(missing, progress).then((found) => { for (const [k, c] of found) images.set(k, c); if (game === current) renderAll(); }).catch(() => {});

  const handle = { state: (m) => onState(m.state), prompt: (m) => onPrompt(m.prompt), error: (m) => onError(m.error) };
  return {
    /* the deck lists to put in a problem report */
    decks(list) { current.decks = list; },
    connect(engine) {
      if (game === current) current.engine = engine;
      else engine.dispose();
    },
    receive(message) {
      if (game === current) handle[message.kind]?.(message);
    },
    /* the other side is gone */
    ended(why) {
      if (game !== current) return;
      clearTimeout(current.timer);
      current.over = why;
      current.prompt = null;
      current.engine = null;
      log(why);
      if (current.view) renderAll();
      else { quit(); toast(why); }
    },
  };
}

function quit() {
  clearTimeout(game?.timer);
  game?.engine?.dispose();
  game = null;
  fx.reset();
  arrows([]);
  document.querySelector(".banner")?.remove();
  closeModal();
  hidePreview();
  $("#table").style.display = "none";
  document.body.classList.remove("playing");
  $("#setup").style.display = "";
  $("#log").replaceChildren();
}

/* a match set up elsewhere, such as a gauntlet round */
export function playMatch(mine, opponents, gauntlet) {
  document.querySelector('nav [data-v="play"]').click();
  return start({ mine, opponents, gauntlet });
}

export const deckMeta = (d, friends = false) => ({ deck: d.name, cmd: d.cards.filter((e) => e.cmd).map((e) => e.card.name).join(" + "), friends });

let lastGame = null;

/* "again" holds the decks of the game just played */
async function start(again) {
  const btn = $("#startBtn"), msg = $("#startMsg"), say = (t) => (msg.textContent = t);
  if (!again && !$("#myDeck").value) return say("Make or import a deck first.");
  if (!crossOriginIsolated) return say("The game engine cannot start on this address: the server is missing two security headers.");
  btn.disabled = true;
  try {
    const mine = again?.mine ?? (await pickDeck($("#myDeck").value, say));
    if (!mine?.cards.length) throw new Error("make or import a deck first");
    await upgradeDeck(mine, say);
    await refreshLegality(mine, say);
    if (deckProblems(mine).length) {
      say("This deck breaks the Commander rules, so the game did not start.");
      explain(mine, toast);
      btn.disabled = false;
      return;
    }
    const opponents = again ? [...again.opponents] : [], count = again ? 0 : Number($("#opponents").value), pick = $("#aiDeck").value;
    for (let i = 0; i < count; i++) {
      let d = pick === "gen" ? null : await pickDeck(pick, say, [mine, ...opponents].map((x) => x.name));
      if (pick === "gen") {
        try { d = await generate(shuffle([..."WUBRG"])[0], say); }
        catch (e) { d = mine; toast(`Could not build a random deck (${e.message}), so the AI plays a copy of yours.`); }
      }
      if (!d?.cards.length) throw new Error("the AI deck is empty");
      await upgradeDeck(d, say);
      opponents.push(d);
    }
    lastGame = { mine, opponents };
    /* the decks as the AI will play them */
    const swaps = [], seats = $("#aiSwap").checked ? [] : opponents;
    if ($("#aiSwap").checked) for (const d of opponents) {
      const r = await standIns(d, say);
      seats.push(r.deck);
      if (r.swaps.length) swaps.push(`${d.name}: the AI cannot use ${r.swaps.length} card(s), so it plays ${r.swaps.map(([a, b]) => `${b} for ${a}`).join(", ")}.`);
    }
    const gauntlet = again?.gauntlet;
    const cards = [mine, ...seats].flatMap((d) => d.cards.map((e) => e.card));
    const table = await openTable(cards, "Playing " + mine.name + " against " + opponents.map((d) => d.name).join(", ") + ".", say, { ...deckMeta(mine), gauntlet });
    swaps.forEach((line) => log(line));
    say("Loading the game engine. The first time can take half a minute...");
    table.decks([mine, ...seats]);
    const engine = await createForgeEngine({ onEvent: engineLog, onState: (state) => table.receive({ kind: "state", state }), onPrompt: (prompt) => table.receive({ kind: "prompt", prompt }), onError: (error) => table.receive({ kind: "error", error }) });
    table.connect({ respond: (promptId, action) => engine.respond(promptId, action), dispose: () => engine.dispose() });
    const decks = [mine, ...seats].map(toEngineDeck);
    await engine.startGame({ deck: decks[0], opponentDecks: decks.slice(1), forgeAssets: await extraAssets(decks), startingLife: 40 });
    say("");
  } catch (error) {
    quit();
    say("Could not start the game: " + error.message);
  }
  btn.disabled = false;
}

export function initTable() {
  $("#startBtn").onclick = () => start();
  initStandIns();
  $("#matBtn").onclick = () => modal("Table background", [], [matPicker()]);
  $("#reportBtn").onclick = () => game && report();
  $("#quitBtn").onclick = () => (game?.over && !game.engine?.leaveWarning ? quit() : modal(game?.engine?.leaveWarning ?? "Leave this game?", [["Leave", quit]]));
  $("#fullControl").onchange = () => renderAll();
  initKeys();
  $("#sound").checked = soundOn();
  $("#sound").onchange = (e) => { setSound(e.target.checked); if (e.target.checked) play("turn", 100); };
}
