/* Every official Commander precon. The lists are loaded only when the page is up; the cards themselves are
   looked up on Scryfall when a deck is first used. */
import { $, el, button, shuffle, modal, picture } from "./util.js";
import { decks, show, render, fetchCards, missingNames } from "./decks.js";
import { go } from "./home.js";

let list = [];
const loaded = new Map();
export const precons = () => list;
const playable = (p) => !missingNames(p.commander).length;
const gone = (p) => missingNames([...p.commander, ...p.cards.map((c) => c[1])]);

/* the lists for the deck pickers */
export function preconOptions(random = false) {
  if (!list.length) return "";
  const years = new Map();
  list.forEach((p, i) => {
    const year = p.date.slice(0, 4);
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(`<option value="pre:${i}">${escape(p.name)}${playable(p) ? "" : " (commander not in Forge)"}</option>`);
  });
  return (random ? '<option value="pre:random">Random precon</option>' : "") + [...years].map(([y, o]) => `<optgroup label="Precons ${y}">${o.join("")}</optgroup>`).join("");
}
const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function loadPrecon(index, progress = () => {}) {
  const p = list[index];
  if (!p) throw new Error("that precon is not available");
  if (!loaded.has(index)) {
    const entries = [...p.commander.map((n) => [1, n, true]), ...p.cards.map(([q, n]) => [q, n, false])];
    const found = await fetchCards(entries.map((e) => e[1]), progress);
    const cards = entries.map(([qty, name, cmd]) => ({ card: found.get(name.toLowerCase()), qty, cmd })).filter((e) => e.card);
    if (cards.filter((e) => e.cmd).length < p.commander.length) throw new Error(`the commander of ${p.name} could not be found`);
    loaded.set(index, { name: p.name, cards });
  }
  return loaded.get(index);
}

/* the deck behind a picker's value: your own, a precon, or a random precon not yet at the table */
export async function pickDeck(value, progress, taken = []) {
  if (!value?.startsWith("pre:")) return decks[value];
  if (value !== "pre:random") return loadPrecon(Number(value.slice(4)), progress);
  const free = list.map((p, i) => i).filter((i) => playable(list[i]) && !taken.includes(list[i].name));
  if (!free.length) throw new Error("the precon list has not loaded yet");
  return loadPrecon(shuffle(free)[0], progress);
}

async function add(index, say) {
  try {
    const d = structuredClone(await loadPrecon(index, say));
    const base = d.name;
    for (let i = 2; decks.some((x) => x.name === d.name); i++) d.name = `${base} (${i})`;
    decks.push(d);
    show(decks.length - 1);
    say("");
    go("decks");
  } catch (e) { say("Could not add the deck: " + e.message); }
}

function contents(p) {
  const missing = new Set(gone(p));
  modal(p.name, [], [el("div", { className: "listing" }, ...[...p.commander.map((n) => [1, n, true]), ...p.cards].map(([q, n, cmd]) =>
    el("div", { textContent: `${q} ${n}${cmd ? " (commander)" : ""}${missing.has(n) ? " - not in Forge" : ""}` })))]);
}

function renderList() {
  const words = $("#preFind").value.trim().toLowerCase().split(/\s+/), year = $("#preYear").value;
  const rows = list.map((p, i) => {
    const hay = `${p.name} ${p.set} ${p.commander.join(" ")}`.toLowerCase();
    if ((year && !p.date.startsWith(year)) || !words.every((w) => hay.includes(w))) return null;
    const missing = gone(p), say = (t) => ($("#preMsg").textContent = t);
    const playBtn = button("Play", () => { $("#myDeck").value = "pre:" + i; go("play"); }, "go");
    playBtn.disabled = !playable(p);
    /* the whole card is shown, never cropped, so the artist's name stays on it */
    const art = el("div", { className: "arts" + (p.commander.length > 1 ? " two" : "") }, ...p.commander.map((name, n) => {
      const card = el("button", { className: "art", type: "button" }, el("span", { textContent: name }));
      card.setAttribute("aria-label", `Look at ${name}`);
      if (p.art[n]) card.append(picture(p.art[n], name));
      card.onclick = () => modal(name, [], [el("div", { className: "large" }, p.art[n] ? picture(p.art[n], name) : null)]);
      return card;
    }));
    return el("div", { className: "panel precon" },
      art,
      el("strong", { textContent: p.name }),
      el("div", { textContent: p.commander.join(" + ") }),
      el("div", { className: "dim", textContent: `${p.set} · ${p.date.slice(0, 4)}` }),
      missing.length ? el("div", { className: "warn", textContent: playable(p) ? `${missing.length} card(s) not in Forge` : "Commander not in Forge" }) : "",
      el("div", { className: "row" }, playBtn, button("Add to my decks", () => add(i, say)), button("Cards", () => contents(p))));
  }).filter(Boolean);
  $("#preCount").textContent = `${rows.length} of ${list.length} decks`;
  $("#preList").replaceChildren(...rows);
}

export async function initPrecons() {
  $("#preFind").oninput = $("#preYear").onchange = renderList;
  addEventListener("emberhall:forge", () => { render(); renderList(); });
  list = (await import("./data/precons.json")).default;
  const years = [...new Set(list.map((p) => p.date.slice(0, 4)))];
  $("#preYear").append(...years.map((y) => el("option", { value: y, textContent: y })));
  render();
  renderList();
}
