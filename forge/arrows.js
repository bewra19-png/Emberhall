/* Arrows showing who is attacking, blocking or targeting what, drawn over the table. */
const NS = "http://www.w3.org/2000/svg";
let links = [], frame = 0, settle = 0, layer = null;

const esc = (v) => CSS.escape(String(v));
const cardAt = (id) => document.querySelector(`#opps .card[data-id="${esc(id)}"], #mePanel .card[data-id="${esc(id)}"]`);
/* an end of an arrow is a card, a player or a spell on the stack */
function find(end) {
  if (end.kind === "player") return document.querySelector(`[data-player="${esc(end.id)}"] .life`);
  if (end.kind === "spell") return document.querySelector(`[data-stack="${esc(end.id)}"]`);
  return cardAt(end.id);
}

function draw() {
  layer.replaceChildren();
  for (const { from, to, kind } of links) {
    const a = find(from)?.getBoundingClientRect(), b = find(to)?.getBoundingClientRect();
    if (!a || !b) continue;
    const x1 = a.left + a.width / 2, y1 = a.top + a.height / 2, x2 = b.left + b.width / 2, y2 = b.top + b.height / 2;
    const bend = Math.min(90, Math.hypot(x2 - x1, y2 - y1) * 0.22), side = x2 >= x1 ? -1 : 1;
    const cx = (x1 + x2) / 2 + side * bend, cy = (y1 + y2) / 2, angle = Math.atan2(y2 - cy, x2 - cx);
    const path = document.createElementNS(NS, "path"), head = document.createElementNS(NS, "path");
    path.setAttribute("d", `M${x1} ${y1} Q${cx} ${cy} ${x2 - Math.cos(angle) * 12} ${y2 - Math.sin(angle) * 12}`);
    path.setAttribute("class", "line " + kind);
    const wing = (turn) => `${x2 - Math.cos(angle + turn) * 18} ${y2 - Math.sin(angle + turn) * 18}`;
    head.setAttribute("d", `M${x2} ${y2} L${wing(0.5)} L${wing(-0.5)}Z`);
    head.setAttribute("class", "head " + kind);
    layer.append(path, head);
  }
}
const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };

export function arrows(list) {
  if (!layer) {
    layer = document.createElementNS(NS, "svg");
    layer.id = "arrows";
    layer.setAttribute("aria-hidden", "true");
    document.body.append(layer);
    addEventListener("resize", later);
    addEventListener("scroll", later, true);
  }
  links = list;
  draw();
  /* cards may still be sliding into place */
  clearTimeout(settle);
  settle = setTimeout(draw, 420);
}

export function banner(text, mine) {
  document.querySelector(".banner")?.remove();
  const node = Object.assign(document.createElement("div"), { className: "banner" + (mine ? " mine" : ""), textContent: text });
  node.setAttribute("role", "status");
  document.body.append(node);
  setTimeout(() => node.remove(), 1600);
}
