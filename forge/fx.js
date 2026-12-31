/* Movement and sound on the table. The table is redrawn from scratch for every change, so this compares
   where things were before a redraw with where they are after it. */
import { play, unlockSound } from "./sounds.js";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const CARDS = "#opps .card[data-id], #mePanel .card[data-id]";
const EASE = "cubic-bezier(.2,.8,.25,1)";

/* effects still running, so that a redraw in the middle of one carries it on */
let running = [];
function effect(selector, frames, options) {
  const fx = { selector, frames, options: { fill: "backwards", ...options }, start: performance.now() };
  running.push(fx);
  apply(fx);
}
function apply(fx) {
  for (const node of document.querySelectorAll(fx.selector)) node.animate(fx.frames, fx.options).currentTime = performance.now() - fx.start;
}
const card = (id) => `#opps .card[data-id="${CSS.escape(String(id))}"], #mePanel .card[data-id="${CSS.escape(String(id))}"]`;

const inZone = (view, kind) => (view?.zones ?? []).filter((z) => z.zone === kind).flatMap((z) => z.cards.map((c) => ({ ...c, owner: z.ownerId })));

/* what changed in the game, noted now and shown at the next redraw */
let news = [];
export function changed(old, view, meId) {
  if (!old) return;
  const was = new Map(inZone(old, "battlefield").map((c) => [c.id, c])), now = inZone(view, "battlefield"), ids = new Set(now.map((c) => c.id));
  for (const c of now) {
    const before = was.get(c.id);
    if (!before) play("play");
    else if (c.tapped && !before.tapped && !c.isAttacking) play("tap");
    if (c.isAttacking && !before?.isAttacking) { play("attack"); news.push({ type: "attack", id: c.id, mine: c.controllerId === meId }); }
    if ((c.damage ?? 0) > (before?.damage ?? 0)) news.push({ type: "wound", id: c.id });
  }
  for (const id of was.keys()) if (!ids.has(id)) { play("die"); news.push({ type: "gone", id }); }
  const stack = new Set(old.stack.map((s) => s.id));
  if (view.stack.some((s) => !stack.has(s.id))) play("cast");
  for (const p of view.players) {
    const before = old.players.find((x) => x.id === p.id)?.life;
    if (before === undefined || before === p.life) continue;
    play(p.life < before ? "hit" : "heal", p.life < before ? 160 : 0);
    news.push({ type: "life", id: p.id, from: before, to: p.life, mine: p.id === meId });
  }
  const hand = (v) => inZone(v, "hand").filter((c) => c.owner === meId).length;
  if (hand(view) > hand(old)) play("draw");
  if (view.turn !== old.turn && view.activePlayerId === meId) play("turn", 250);
}

/* note where every card is; call just before redrawing */
export function before() {
  return new Map([...document.querySelectorAll(CARDS)].map((node) => [node.dataset.id, {
    node, rect: node.getBoundingClientRect(), width: node.offsetWidth, height: node.offsetHeight,
    tapped: node.classList.contains("tapped"), mine: Boolean(node.closest("#mePanel")),
  }]));
}

/* a copy of a card that has left the table, fading where it stood */
function ghost(old) {
  const node = old.node.cloneNode(true), r = old.rect;
  node.removeAttribute("data-id");
  node.className = "card ghost" + (old.tapped ? " tapped" : "");
  node.style.cssText = `left:${r.left + r.width / 2 - old.width / 2}px;top:${r.top + r.height / 2 - old.height / 2}px;width:${old.width}px;height:${old.height}px`;
  document.body.append(node);
  node.animate([{ opacity: 1, scale: 1, filter: "brightness(1)" }, { opacity: 0.9, scale: 1.08, filter: "brightness(2.2) sepia(1) saturate(4)", offset: 0.25 }, { opacity: 0, scale: 0.7, translate: "0 24px", filter: "brightness(.3)" }], { duration: 700, easing: "ease-in" }).onfinish = () => node.remove();
}

function float(text, anchor, kind) {
  const r = anchor.getBoundingClientRect();
  const node = Object.assign(document.createElement("div"), { className: "float " + kind, textContent: text });
  node.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px`;
  document.body.append(node);
  node.animate([{ opacity: 0, translate: "-50% -30%", scale: 0.6 }, { opacity: 1, translate: "-50% -80%", scale: 1.25, offset: 0.2 }, { opacity: 0, translate: "-50% -230%", scale: 1 }], { duration: 1300, easing: "ease-out" }).onfinish = () => node.remove();
}

/* counts the life total from the old number to the new one */
let counting = new Map();
function count() {
  const now = performance.now();
  for (const [id, c] of counting) {
    const t = Math.min(1, (now - c.start) / 600), node = document.querySelector(`[data-player="${CSS.escape(String(id))}"] .life`);
    if (node) node.textContent = String(Math.round(c.from + (c.to - c.from) * t));
    if (t === 1) counting.delete(id);
  }
  if (counting.size) requestAnimationFrame(count);
}

/* move everything from where it was to where it is now; call just after redrawing */
export function after(old) {
  const events = news;
  news = [];
  running = running.filter((fx) => performance.now() - fx.start < fx.options.duration);
  for (const e of events) {
    if (e.type === "gone" && old.has(String(e.id)) && !still()) ghost(old.get(String(e.id)));
    if (e.type === "life") {
      const panel = `[data-player="${CSS.escape(String(e.id))}"]`, life = document.querySelector(panel + " .life");
      if (!life) continue;
      float((e.to > e.from ? "+" : "−") + Math.abs(e.to - e.from), life, e.to > e.from ? "gain" : "loss");
      if (still()) continue;
      counting.set(e.id, { from: e.from, to: e.to, start: performance.now() });
      if (e.to < e.from) effect(panel, [{ boxShadow: "inset 0 0 70px 14px #ff1a00cc" }, { boxShadow: "inset 0 0 0 0 #ff1a0000" }], { duration: 700 });
    }
  }
  count();
  if (still()) { running = []; return; }
  for (const fx of running) apply(fx);
  for (const node of document.querySelectorAll(CARDS)) {
    const was = old.get(node.dataset.id);
    if (!was) {
      const from = node.closest("#mePanel") ? "0 40px" : "0 -40px";
      effect(card(node.dataset.id), [{ opacity: 0, translate: from, scale: 1.25 }, { opacity: 1, translate: "0 0", scale: 1 }], { duration: 380, easing: EASE });
      continue;
    }
    const r = node.getBoundingClientRect(), dx = was.rect.left + was.rect.width / 2 - (r.left + r.width / 2), dy = was.rect.top + was.rect.height / 2 - (r.top + r.height / 2);
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) node.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: 340, easing: EASE });
    const tapped = node.classList.contains("tapped");
    if (tapped !== was.tapped) effect(card(node.dataset.id), [{ rotate: tapped ? "-90deg" : "90deg" }, { rotate: "0deg" }], { duration: 260, easing: EASE });
  }
  for (const e of events) {
    if (e.type === "attack") effect(card(e.id), [{ translate: "0 0", scale: 1 }, { translate: `0 ${e.mine ? -34 : 34}px`, scale: 1.18, offset: 0.4 }, { translate: "0 0", scale: 1 }], { duration: 520, easing: "ease-in-out" });
    if (e.type === "wound") effect(card(e.id), [{ filter: "none", translate: "0 0" }, { filter: "brightness(1.8) sepia(1) saturate(6) hue-rotate(-40deg)", translate: "-5px 0", offset: 0.2 }, { translate: "5px 0", offset: 0.45 }, { translate: "-3px 0", offset: 0.7 }, { filter: "none", translate: "0 0" }], { duration: 480 });
  }
}

export function reset() {
  news = [];
  running = [];
  counting.clear();
  document.querySelectorAll(".ghost,.float").forEach((n) => n.remove());
}

addEventListener("pointerdown", unlockSound, true);
addEventListener("keydown", unlockSound, true);
