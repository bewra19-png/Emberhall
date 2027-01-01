/* Movement and sound on the table. The table is redrawn from scratch for every change, so this compares
   where things were before a redraw with where they are after it. */
import { play, unlockSound } from "./sounds.js";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const CARDS = "#opps .card[data-id], #mePanel .card[data-id]";
const EASE = "cubic-bezier(.2,.8,.25,1)";
/* every movement takes this much longer than the timings written below */
const SLOW = 1.15;
const go = (node, frames, options) => node?.animate(frames, { ...options, duration: options.duration * SLOW, delay: (options.delay ?? 0) * SLOW });

/* effects still running, so that a redraw in the middle of one carries it on */
let running = [];
function effect(selector, frames, options) {
  const fx = { selector, frames, options: { fill: "backwards", ...options }, start: performance.now() };
  running.push(fx);
  apply(fx);
}
function apply(fx) {
  for (const node of document.querySelectorAll(fx.selector)) go(node, fx.frames, fx.options).currentTime = performance.now() - fx.start;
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
    if (!before) { play("play"); news.push({ type: "enter", id: c.id, land: c.types.includes("Land") }); }
    else if (c.tapped && !before.tapped && !c.isAttacking) play("tap");
    if (c.isAttacking && !before?.isAttacking) { play("attack"); news.push({ type: "attack", id: c.id, mine: c.controllerId === meId }); }
    if ((c.damage ?? 0) > (before?.damage ?? 0)) news.push({ type: "wound", id: c.id });
  }
  for (const id of was.keys()) if (!ids.has(id)) { play("die"); news.push({ type: "gone", id }); }
  const stack = new Set(old.stack.map((s) => s.id));
  const cast = view.stack.filter((s) => !stack.has(s.id));
  if (cast.length) { play("cast"); news.push({ type: "cast", id: cast.at(-1).id }); }
  for (const p of view.players) {
    const before = old.players.find((x) => x.id === p.id)?.life;
    if (before === undefined || before === p.life) continue;
    play(p.life < before ? "hit" : "heal", p.life < before ? 160 : 0);
    news.push({ type: "life", id: p.id, from: before, to: p.life, mine: p.id === meId });
    /* creatures that were swinging at this player hit home */
    if (p.life < before) for (const c of [...was.values()].filter((c) => c.isAttacking && (c.attackingPlayerId ?? c.attackTargetId) === p.id).slice(0, 6)) news.push({ type: "strike", id: c.id, player: p.id });
  }
  const hand = (v) => inZone(v, "hand").filter((c) => c.owner === meId).length;
  if (hand(view) > hand(old)) play("draw");
  if (view.turn !== old.turn && view.activePlayerId === meId) play("turn", 250);
}

/* note where every card is; call just before redrawing */
export function before() {
  return new Map([...document.querySelectorAll(CARDS)].map((node) => [node.dataset.id, {
    node, rect: node.getBoundingClientRect(), width: node.offsetWidth, height: node.offsetHeight,
    tapped: node.classList.contains("tapped"), mine: Boolean(node.closest("#mePanel")), zone: zoneOf(node),
  }]));
}
const zoneOf = (node) => (node.closest(".hand") ? "hand" : node.closest(".field") ? "field" : node.closest(".slot")?.classList[1] ?? "");

/* a copy of a card that has left the table, fading where it stood */
function ghost(old) {
  const node = old.node.cloneNode(true), r = old.rect;
  node.removeAttribute("data-id");
  node.className = "card ghost" + (old.tapped ? " tapped" : "");
  node.style.cssText = `left:${r.left + r.width / 2 - old.width / 2}px;top:${r.top + r.height / 2 - old.height / 2}px;width:${old.width}px;height:${old.height}px`;
  document.body.append(node);
  go(node, [{ opacity: 1, scale: 1, filter: "brightness(1)" }, { opacity: 0.9, scale: 1.08, filter: "brightness(2.2) sepia(1) saturate(4)", offset: 0.25 }, { opacity: 0, scale: 0.7, translate: "0 24px", filter: "brightness(.3)" }], { duration: 700, easing: "ease-in" }).onfinish = () => node.remove();
}

const centre = (r) => [r.left + r.width / 2, r.top + r.height / 2];
function spawn(cls, x, y) {
  const node = Object.assign(document.createElement("div"), { className: cls });
  node.style.cssText = `left:${x}px;top:${y}px`;
  document.body.append(node);
  return node;
}
function sparks([x, y], amount, delay = 0) {
  for (let i = 0; i < amount; i++) {
    const node = spawn("spark", x, y), angle = Math.random() * Math.PI * 2, far = 25 + Math.random() * 75;
    go(node, [{ opacity: 1, translate: "0 0", scale: 1 }, { opacity: 0, translate: `${Math.cos(angle) * far}px ${Math.sin(angle) * far + 30}px`, scale: 0.2 }], { duration: 450 + Math.random() * 450, delay, fill: "backwards", easing: "cubic-bezier(.15,.7,.4,1)" }).onfinish = () => node.remove();
  }
}
function ring([x, y], delay = 0) {
  const node = spawn("ring", x, y);
  go(node, [{ opacity: 0.9, scale: 0.2 }, { opacity: 0, scale: 1.7 }], { duration: 520, delay, fill: "backwards", easing: "ease-out" }).onfinish = () => node.remove();
}
/* a loose copy of a card, free to travel over the whole table */
function loose(source, width, height, [x, y]) {
  const node = source.cloneNode(true);
  node.removeAttribute("data-id");
  node.classList.remove("tapped", "attached", "fresh", "can", "sel");
  node.classList.add("flying");
  node.style.cssText = `left:${x - width / 2}px;top:${y - height / 2}px;width:${width}px;height:${height}px`;
  document.body.append(node);
  return node;
}
/* the real card stays unseen while its copy is on the way */
const hide = (id, duration) => effect(card(id), [{ opacity: 0 }, { opacity: 0, offset: 0.97 }, { opacity: 1 }], { duration });

/* carries a card from one place to another in an arc; back is a card back that turns over on the way */
function fly(node, from, { delay = 0, duration = 520, back = null, land = false } = {}) {
  const to = centre(node.getBoundingClientRect()), width = node.offsetWidth, height = node.offsetHeight;
  if (!width) return;
  const copy = loose(node, width, height, to), dx = from.at[0] - to[0], dy = from.at[1] - to[1], scale = from.width / width || 1;
  if (back) {
    const cover = back.cloneNode(true);
    cover.className = "back cover";
    copy.append(cover);
    go(cover, [{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0, offset: 0.55 }, { opacity: 0 }], { duration, delay, fill: "both" });
  }
  const tilt = dx > 0 ? 7 : -7;
  go(copy, [
    { translate: `${dx}px ${dy}px`, scale, rotate: "0deg", filter: "drop-shadow(0 2px 3px #000a)" },
    { translate: `${dx * 0.45}px ${dy * 0.45 - 50}px`, scale: Math.max(scale, 1) * 1.28, rotate: tilt + "deg", transform: back ? "perspective(600px) rotateY(90deg)" : "none", filter: "drop-shadow(0 22px 18px #000c)", offset: 0.5 },
    { translate: "0 0", scale: 1, rotate: "0deg", transform: "none", filter: "drop-shadow(0 2px 3px #000a)" },
  ], { duration, delay, fill: "backwards", easing: "cubic-bezier(.35,.05,.25,1)" }).onfinish = () => copy.remove();
  hide(node.dataset.id, delay + duration);
  if (land) { ring(to, delay + duration); sparks(to, 7, delay + duration); }
}

/* a spell is held up large for a moment before it settles onto the stack */
function showcase(id) {
  const item = document.querySelector(`[data-stack="${CSS.escape(String(id))}"]`), img = item?.querySelector("img");
  const board = document.querySelector("#board");
  if (!img || !board) return;
  const b = board.getBoundingClientRect(), at = [b.left + b.width / 2, b.top + b.height * 0.42], to = centre(item.getBoundingClientRect());
  const node = spawn("showcase", ...at), face = img.cloneNode();
  face.loading = "eager";
  node.append(face);
  go(node, [
    { opacity: 0, translate: "-50% -40%", scale: 0.5, transform: "perspective(900px) rotateY(-70deg)" },
    { opacity: 1, translate: "-50% -50%", scale: 1.06, transform: "none", offset: 0.22 },
    { opacity: 1, translate: "-50% -50%", scale: 1, offset: 0.75 },
    { opacity: 0, translate: `calc(-50% + ${to[0] - at[0]}px) calc(-50% + ${to[1] - at[1]}px)`, scale: 0.25 },
  ], { duration: 1250, easing: "ease-in-out" }).onfinish = () => node.remove();
}

/* an attacker charges the player it is hitting and comes back */
function strike(id, player, old, order) {
  const life = document.querySelector(`[data-player="${CSS.escape(String(player))}"] .life`), here = document.querySelector(card(id)), was = old.get(String(id));
  const source = here ?? was?.node;
  if (!life || !source) return;
  const width = here?.offsetWidth || was.width, height = here?.offsetHeight || was.height, at = centre(here ? here.getBoundingClientRect() : was.rect), hit = centre(life.getBoundingClientRect());
  const copy = loose(source, width, height, at), dx = hit[0] - at[0], dy = hit[1] - at[1], delay = order * 110, duration = 620;
  go(copy, [
    { translate: "0 0", scale: 1 },
    { translate: `${-dx * 0.06}px ${-dy * 0.06}px`, scale: 1.2, offset: 0.25 },
    { translate: `${dx * 0.88}px ${dy * 0.88}px`, scale: 1.1, filter: "brightness(1.7) drop-shadow(0 0 14px #ff5a1f)", offset: 0.5 },
    { translate: "0 0", scale: 1 },
  ], { duration, delay, fill: "backwards", easing: "ease-in-out" }).onfinish = () => copy.remove();
  if (here) hide(id, delay + duration);
  sparks(hit, 16, delay + duration * 0.5);
  ring(hit, delay + duration * 0.5);
}

function float(text, anchor, kind) {
  const r = anchor.getBoundingClientRect();
  const node = Object.assign(document.createElement("div"), { className: "float " + kind, textContent: text });
  node.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px`;
  document.body.append(node);
  go(node, [{ opacity: 0, translate: "-50% -30%", scale: 0.6 }, { opacity: 1, translate: "-50% -80%", scale: 1.25, offset: 0.2 }, { opacity: 0, translate: "-50% -230%", scale: 1 }], { duration: 1300, easing: "ease-out" }).onfinish = () => node.remove();
}

/* counts the life total from the old number to the new one */
let counting = new Map();
function count() {
  const now = performance.now();
  for (const [id, c] of counting) {
    const t = Math.min(1, (now - c.start) / (600 * SLOW)), node = document.querySelector(`[data-player="${CSS.escape(String(id))}"] .life`);
    if (node) node.textContent = String(Math.round(c.from + (c.to - c.from) * t));
    if (t === 1) counting.delete(id);
  }
  if (counting.size) requestAnimationFrame(count);
}

/* move everything from where it was to where it is now; call just after redrawing */
export function after(old) {
  const events = news;
  news = [];
  running = running.filter((fx) => performance.now() - fx.start < fx.options.duration * SLOW);
  for (const e of events) {
    if (e.type === "gone" && old.has(String(e.id)) && !still() && !document.querySelector(card(e.id))) {
      ghost(old.get(String(e.id)));
      sparks(centre(old.get(String(e.id)).rect), 18, 150);
    }
    if (e.type === "life") {
      const panel = `[data-player="${CSS.escape(String(e.id))}"]`, life = document.querySelector(panel + " .life");
      if (!life) continue;
      float((e.to > e.from ? "+" : "−") + Math.abs(e.to - e.from), life, e.to > e.from ? "gain" : "loss");
      if (still()) continue;
      counting.set(e.id, { from: e.from, to: e.to, start: performance.now() });
      if (e.to < e.from) effect(panel, [{ boxShadow: "inset 0 0 70px 14px #ff1a00cc" }, { boxShadow: "inset 0 0 0 0 #ff1a0000" }], { duration: 700 });
      if (e.from - e.to >= 6) go(document.querySelector("#board"), [0, -9, 8, -6, 4, -2, 0].map((x) => ({ translate: `${x}px ${-x / 2}px` })), { duration: 420, delay: 260 });
    }
  }
  count();
  if (still()) { running = []; return; }
  for (const fx of running) apply(fx);
  const entered = new Map(events.filter((e) => e.type === "enter").map((e) => [String(e.id), e]));
  let dealt = 0;
  for (const node of document.querySelectorAll(CARDS)) {
    const id = node.dataset.id, was = old.get(id), zone = zoneOf(node), mine = Boolean(node.closest("#mePanel"));
    if (!was) {
      if (zone === "hand") {
        /* drawn: off the top of the deck, turning face up */
        const holder = document.querySelector("#mePanel .slot.library .holder"), back = holder?.querySelector(".back");
        if (holder) fly(node, { at: centre(holder.getBoundingClientRect()), width: holder.offsetWidth }, { delay: dealt++ * 110, duration: 600, back });
      } else if (entered.has(id)) {
        /* from the owner's side of the table */
        const name = node.closest("[data-player]")?.querySelector(".life");
        if (name) fly(node, { at: centre(name.getBoundingClientRect()), width: node.offsetWidth * (mine ? 1.4 : 1.9) }, { land: true, duration: 620 });
      }
      continue;
    }
    if (was.zone !== zone) {
      fly(node, { at: centre(was.rect), width: was.width }, { land: zone === "field" });
      continue;
    }
    const [x, y] = centre(node.getBoundingClientRect()), [wx, wy] = centre(was.rect), dx = wx - x, dy = wy - y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) go(node, [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: 340, easing: EASE });
    const tapped = node.classList.contains("tapped");
    if (tapped !== was.tapped) effect(card(id), [{ rotate: tapped ? "-90deg" : "90deg" }, { rotate: "0deg" }], { duration: 260, easing: EASE });
  }
  let blows = 0;
  for (const e of events) {
    if (e.type === "cast") showcase(e.id);
    if (e.type === "strike") strike(e.id, e.player, old, blows++);
    if (e.type === "attack") effect(card(e.id), [{ translate: "0 0", scale: 1 }, { translate: `0 ${e.mine ? -34 : 34}px`, scale: 1.18, offset: 0.4 }, { translate: "0 0", scale: 1 }], { duration: 520, easing: "ease-in-out" });
    if (e.type === "wound") {
      const node = document.querySelector(card(e.id));
      if (node) sparks(centre(node.getBoundingClientRect()), 10);
      effect(card(e.id), [{ filter: "none", translate: "0 0" }, { filter: "brightness(1.8) sepia(1) saturate(6) hue-rotate(-40deg)", translate: "-5px 0", offset: 0.2 }, { translate: "5px 0", offset: 0.45 }, { translate: "-3px 0", offset: 0.7 }, { filter: "none", translate: "0 0" }], { duration: 480 });
    }
  }
}

export function reset() {
  news = [];
  running = [];
  counting.clear();
  document.querySelectorAll(".ghost,.float,.spark,.ring,.showcase,.flying").forEach((n) => n.remove());
}

addEventListener("pointerdown", unlockSound, true);
addEventListener("keydown", unlockSound, true);
