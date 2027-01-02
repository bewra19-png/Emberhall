import { chooseArt } from "./art.js";
import { preconOptions } from "./precons.js";
import { problems } from "./rules.js";
import { odds } from "./odds.js";
import { isLink, readLink } from "./links.js";
import { $, esc, shuffle, el, picture, preview, hidePreview, modal } from "./util.js";

const API = "https://api.scryfall.com", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let queue = Promise.resolve();
/* one request at a time, spaced out, as Scryfall asks */
export function api(path, opts) {
  const run = queue.then(async () => {
    const r = await fetch(API + path, opts);
    await sleep(550);
    if (!r.ok) throw new Error(r.status === 404 ? "No match found" : "Scryfall error " + r.status);
    return r.json();
  });
  queue = run.catch(() => {});
  return run;
}

export function slim(c) {
  const f = c.card_faces ? c.card_faces[0] : c, back = c.card_faces?.[1];
  return {
    name: c.name, layout: c.layout || "normal", cost: f.mana_cost || c.mana_cost || "", mv: c.cmc || 0,
    type: f.type_line || c.type_line || "", text: f.oracle_text || c.oracle_text || "", ci: c.color_identity || [],
    img: (f.image_uris || c.image_uris || {}).normal || "", img2: back?.image_uris?.normal || "",
    legal: !c.legalities || c.legalities.commander === "legal",
    makes: c.produced_mana || [],
  };
}

/* decks arriving from outside (a friend, a backup file) keep only known fields and Scryfall pictures */
const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const picUrl = (url) => (typeof url === "string" && url.startsWith("https://cards.scryfall.io/") ? url : "");
const colorList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.length === 1 && "WUBRGC".includes(x)).slice(0, 6) : []);
export function cleanCard(c) {
  return {
    name: text(c?.name, 150), layout: text(c?.layout, 30), cost: text(c?.cost, 80), mv: Number(c?.mv) || 0, type: text(c?.type, 200), text: text(c?.text, 3000),
    ci: colorList(c?.ci), img: picUrl(c?.img), img2: picUrl(c?.img2), legal: c?.legal !== false,
    ...(Array.isArray(c?.makes) ? { makes: colorList(c.makes) } : {}),
  };
}
export function cleanDeck(d) {
  if (!Array.isArray(d?.cards) || !d.cards.length || d.cards.length > 260) return null;
  const cards = d.cards.map((e) => ({ card: cleanCard(e?.card), qty: Math.min(Math.max(1, Number(e?.qty) | 0), 99), cmd: Boolean(e?.cmd) }));
  return cards.every((e) => e.card.name) ? { name: text(d.name, 60) || "Deck", cards } : null;
}
const is = (c, t) => c.type.split("—")[0].includes(t);
/* split cards and rooms are known by both names, every other two-faced card by its front */
export const engineName = (c) => (c.layout === "split" ? c.name : c.name.split(" // ")[0]);
const key = (n) => n.split(" // ")[0].toLowerCase();

export function parseList(text) {
  const out = [];
  let cmd = false;
  for (let line of text.split("\n")) {
    line = line.trim();
    if (!line) continue;
    const head = line.replace(/^\/\/\s*/, "").replace(/[:(].*$/, "").trim().toLowerCase();
    if (head === "commander") { cmd = true; continue; }
    if (["deck", "mainboard", "main", "creatures", "lands"].includes(head)) { cmd = false; continue; }
    if (["sideboard", "maybeboard", "considering", "tokens"].includes(head)) break;
    if (line.startsWith("//") || /^SB:/i.test(line)) continue;
    const m = line.match(/^(?:(\d+)\s*[xX]?\s+)?(.+)$/);
    let name = m[2];
    const isCmd = cmd || /\*CMDR\*|\[Commander/i.test(name);
    name = name.replace(/\s*[[*^#].*$/, "").replace(/\s+\([A-Za-z0-9]{2,6}\)(\s+\S+)?.*$/, "").trim();
    if (name) out.push({ name, qty: Math.min(+(m[1] || 1), 99), cmd: isCmd });
  }
  return out;
}

export let decks = [];
try { decks = JSON.parse(localStorage.getItem("emberhall.decks")) || []; } catch { /* start empty */ }
let cur = 0;
const say = (m) => ($("#status").textContent = m);
export function save() {
  try { localStorage.setItem("emberhall.decks", JSON.stringify(decks)); } catch { say("Could not save in this browser. Use Copy list to keep your deck."); }
}
const deck = () => decks[cur];
export const currentDeck = () => decks[cur];
export const commit = () => { save(); render(); };
export function show(index) { cur = index; save(); render(); }

/* Which cards Forge knows. The list is large, so it is loaded only once the page is up. */
let forge = null;
function loadForgeCards() {
  import("virtual:forge-cards").then((m) => { forge = new Set(m.default.split("\n")); dispatchEvent(new Event("emberhall:forge")); }).catch(() => {});
}
const inForge = (c) => !forge || engineName(c).split(" // ").every((n) => forge.has(n.toLowerCase()));

export const missing = (c) => !inForge(c);
export const missingNames = (names) => (forge ? names.filter((n) => !forge.has(n.toLowerCase())) : []);

/* decks saved by an earlier version do not record which mana a card makes */
const asked = new Set();
async function addManaInfo(d) {
  const old = d.cards.filter((e) => !e.card.makes && !asked.has(e.card.name));
  if (!old.length) return;
  old.forEach((e) => asked.add(e.card.name));
  try {
    const found = await fetchCards(old.map((e) => e.card.name), () => {});
    for (const e of d.cards) if (!e.card.makes) e.card = found.get(key(e.card.name)) ?? { ...e.card, makes: [] };
    save(); render();
  } catch { old.forEach((e) => asked.delete(e.card.name)); }
}

function ensureDeck() {
  if (!deck()) { decks.push({ name: "New deck", cards: [] }); cur = decks.length - 1; }
  return deck();
}

export async function fetchCards(names, progress = say) {
  const found = new Map(), list = [...new Set(names.map((n) => n.split(" // ")[0]))];
  for (let i = 0; i < list.length; i += 75) {
    progress(`Loading cards ${i + 1}-${Math.min(i + 75, list.length)} of ${list.length}...`);
    const r = await api("/cards/collection", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifiers: list.slice(i, i + 75).map((name) => ({ name })) }),
    });
    for (const c of r.data) found.set(key(c.name), slim(c));
  }
  return found;
}

async function importList() {
  const text = $("#list").value, btn = $("#importBtn");
  let rows = parseList(text), title = "";
  if (!rows.length) return say("Paste a list or a deck link first.");
  btn.disabled = true;
  try {
    if (isLink(text)) {
      say("Reading the deck...");
      try { ({ rows, name: title } = await readLink(text)); } catch (e) { return say(e.message); }
    }
    const found = await fetchCards(rows.map((r) => r.name)), missing = [], by = new Map();
    for (const r of rows) {
      const card = found.get(key(r.name));
      if (!card) { missing.push(r.name); continue; }
      const e = by.get(card.name);
      if (e) { e.qty += r.qty; e.cmd = e.cmd || r.cmd; } else by.set(card.name, { card, qty: r.qty, cmd: r.cmd });
    }
    if (!by.size) return say("None of those cards were found.");
    decks.push({ name: $("#deckName").value.trim() || title || "Imported deck", cards: [...by.values()] });
    cur = decks.length - 1;
    save(); render();
    say(missing.length ? "Imported. Not found: " + missing.join(", ") : "Imported.");
  } catch (e) { say(e.message + ". Check your connection and try again."); }
  finally { btn.disabled = false; }
}

async function search(q) {
  return (await api("/cards/search?order=edhrec&q=" + encodeURIComponent(q))).data.map(slim);
}
export async function generate(color, progress = say) {
  const basic = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" }[color];
  const base = `f:commander game:paper id<=${color}`;
  progress("Building a deck: choosing a commander...");
  const cmds = await search(`f:commander game:paper is:commander t:legendary t:creature id=${color} mv<=5`);
  const commander = cmds[(Math.random() * cmds.length) | 0];
  const picked = [], names = new Set([commander.name]);
  const add = async (label, query, count) => {
    progress(`Building a deck: ${label}...`);
    for (const c of shuffle(await search(query).catch(() => []))) {
      if (!count || picked.length >= 62) break;
      if (names.has(c.name) || is(c, "Land")) continue;
      names.add(c.name); picked.push(c); count--;
    }
  };
  await add("ramp", `${base} mv<=3 (o:"basic land card" or o:"{T}: Add")`, 10);
  await add("card draw", `${base} mv<=5 o:"draw"`, 8);
  await add("removal", `${base} mv<=5 (o:"destroy target" or o:"exile target" or o:"damage to target")`, 9);
  await add("board wipes", `${base} (o:"destroy all" or o:"damage to each creature")`, 2);
  await add("cheap creatures", `${base} t:creature mv<=3`, 16);
  await add("big creatures", `${base} t:creature mv>=4 mv<=7`, 62);
  const land = (await fetchCards([basic], progress)).get(basic.toLowerCase());
  return { name: `Quick ${basic}: ${commander.name}`, cards: [{ card: commander, qty: 1, cmd: true }, ...picked.map((card) => ({ card, qty: 1 })), { card: land, qty: 99 - picked.length }] };
}

/* Forge crashes at the start of a game unless it also has the other half of every meld pair. Listing the
   partner in the sideboard loads its script without putting the card in the game. */
const MELD = [
  ["Bruna, the Fading Light", "Gisela, the Broken Blade"], ["Graf Rats", "Midnight Scavengers"],
  ["Hanweir Battlements", "Hanweir Garrison"], ["Argoth, Sanctum of Nature", "Titania, Voice of Gaea"],
  ["Mishra, Claimed by Gix", "Phyrexian Dragon Engine"], ["Urza, Lord Protector", "The Mightstone and Weakstone"],
  ["Vanille, Cheerful l'Cie", "Fang, Fearless l'Cie"],
];
export function toEngineDeck(d) {
  const entry = (e) => ({ identity: { name: engineName(e.card) }, count: e.qty });
  const names = new Set(d.cards.map((e) => engineName(e.card)));
  const sideboard = MELD.flatMap(([a, b]) => [names.has(a) && b, names.has(b) && a])
    .filter(Boolean).map((name) => ({ identity: { name }, count: 1 }));
  return { name: d.name, format: "commander", commanders: d.cards.filter((e) => e.cmd).map(entry), cards: d.cards.filter((e) => !e.cmd).map(entry), sideboard };
}
/* decks saved by the earlier version do not record the card layout, which two-faced names depend on */
export async function upgradeDeck(d, progress) {
  const old = d.cards.filter((e) => !e.card.layout && e.card.name.includes(" // "));
  if (!old.length) return;
  const found = await fetchCards(old.map((e) => e.card.name), progress);
  for (const e of old) e.card = found.get(key(e.card.name)) ?? e.card;
  save();
}

function deckCard(e) {
  const c = e.card, node = el("button", { className: "card" + (e.cmd ? " sel" : "") + (inForge(c) ? "" : " missing"), type: "button" });
  node.setAttribute("aria-label", c.name + (inForge(c) ? "" : " (not in Forge)"));
  node.append(el("b", { textContent: c.name }), el("br"), c.type);
  if (c.img) node.append(picture(c.img, c.name));
  const mark = (e.cmd ? "★ " : "") + (e.qty > 1 ? "×" + e.qty : "");
  if (mark) node.append(el("span", { className: "badge", textContent: mark }));
  if (!inForge(c)) node.append(el("span", { className: "flag", textContent: "Not in Forge" }));
  node.onmouseenter = () => preview(c.img, c.img ? "" : c.text);
  node.onmouseleave = hidePreview;
  node.onclick = () => modal(c.name, [
    [e.cmd ? "Unset commander" : "Make commander", () => { e.cmd = !e.cmd; save(); render(); }],
    ["Change art", () => chooseArt(e)], ["Remove one", () => { if (--e.qty < 1) deck().cards.splice(deck().cards.indexOf(e), 1); save(); render(); }],
    ["Add one", () => { e.qty++; save(); render(); }],
  ]);
  return node;
}

const TYPES = [["Creature", "Creatures"], ["Planeswalker", "Planeswalkers"], ["Instant", "Instants"], ["Sorcery", "Sorceries"], ["Artifact", "Artifacts"], ["Enchantment", "Enchantments"], ["Battle", "Battles"], ["Land", "Lands"]];
/* a land counts as a land even when it is also a creature or an artifact */
const group = (c) => (is(c, "Land") ? "Lands" : TYPES.find(([t]) => is(c, t))?.[1] ?? "Other");
const total = (list) => list.reduce((a, e) => a + e.qty, 0);

function matches(e) {
  const c = e.card, words = $("#find").value.trim().toLowerCase().split(/\s+/), type = $("#findType").value, color = $("#findColor").value;
  const hay = `${c.name} ${c.type} ${c.text} ${c.cost}`.toLowerCase();
  return words.every((w) => hay.includes(w)) && (!type || group(c) === type) && (!color || (color === "C" ? !c.ci.length : c.ci.includes(color)));
}
function renderGrid() {
  const d = deck(), grid = $("#deckGrid"), count = $("#findCount");
  grid.replaceChildren();
  count.textContent = "";
  if (!d?.cards.length) return;
  const shown = d.cards.filter(matches).sort((a, b) => a.card.mv - b.card.mv || a.card.name.localeCompare(b.card.name));
  if (shown.length !== d.cards.length) count.textContent = shown.length ? `Showing ${total(shown)} of ${total(d.cards)} cards.` : "No cards match.";
  const groups = [["Commander", shown.filter((e) => e.cmd)], ...[...TYPES.map((t) => t[1]), "Other"].map((g) => [g, shown.filter((e) => !e.cmd && group(e.card) === g)])];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    grid.append(el("h4", { textContent: `${title} (${total(list)})` }), el("div", { className: "grid" }, ...list.map(deckCard)));
  }
}

const COLORS = [["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"], ["C", "Colorless"]];
/* the colored symbols the deck asks for, against the cards that can make each color */
function manaBalance(d) {
  if (d.cards.some((e) => !e.card.makes)) return '<p class="dim">Loading mana information...</p>';
  const pips = Object.fromEntries(COLORS.map(([k]) => [k, 0]));
  for (const { card: c, qty } of d.cards)
    for (const [symbol] of c.cost.matchAll(/\{[^}]+\}/g))
      for (const [k] of COLORS) if (symbol.includes(k)) pips[k] += qty;
  const all = Object.values(pips).reduce((a, b) => a + b, 0);
  const own = new Set(d.cards.filter((e) => e.cmd).flatMap((e) => e.card.ci));
  const makers = (k, land) => total(d.cards.filter((e) => e.card.makes.includes(k) && is(e.card, "Land") === land));
  const rows = COLORS.filter(([k]) => pips[k] || own.has(k)).map(([k, name]) => {
    const share = all ? Math.round((pips[k] / all) * 100) : 0;
    return `<tr><th><i class="pip ${k}"></i>${name}</th><td>${pips[k]} <span class="dim">(${share}%)</span><div class="meter"><div class="${k}" style="width:${share}%"></div></div></td><td>${makers(k, true)}</td><td>${makers(k, false)}</td></tr>`;
  });
  if (!rows.length) return "";
  return `<h4>Color and mana balance</h4><table class="mana"><tr><th>Color</th><th>Symbols in costs</th><th>Lands making it</th><th>Other sources</th></tr>${rows.join("")}</table>
  <p class="dim">Fetch lands and other cards that search for a land are not counted as sources.</p>`;
}

function openings(d) {
  const o = odds(d);
  if (!o) return "";
  const pc = (v) => (v === null ? "..." : v > 0.995 ? "over 99%" : Math.round(v * 100) + "%");
  const rows = [
    ["Opening hand with 2 to 4 lands", pc(o.hand)],
    ["The same, allowing one mulligan", pc(o.withMulligan)],
    ...o.drops.map(([turn, v]) => [`A land every turn up to turn ${turn}`, pc(v)]),
    ...o.commanders.map((c) => [`${esc(c.name.split(" // ")[0])} on turn ${c.turn}`, pc(c.chance)]),
  ];
  return `<h4>Opening hand odds</h4><table class="mana odds">${rows.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join("")}</table>
  <p class="dim">${o.lands} lands in the ${o.size} cards you draw from. Counted for going first, drawing one card a turn from turn 2, with no mulligan unless said. Commander odds count lands and their colors only, so mana rocks and creatures would raise them; lands that enter tapped are not allowed for.</p>`;
}

export function render() {
  const opts = decks.map((d, i) => `<option value="${i}">${esc(d.name)}</option>`).join("");
  $("#deckSel").innerHTML = opts || "<option>No decks yet</option>";
  $("#deckSel").value = cur;
  /* the other pickers offer the precons too, and keep what was chosen */
  const mine = opts ? `<optgroup label="Your decks">${opts}</optgroup>` : "";
  const fill = (id, html, fallback) => {
    const node = $(id);
    /* a precon that was only selected for want of anything else gives way to the first deck of your own */
    const was = opts && id !== "#aiDeck" && !node.querySelector('optgroup[label="Your decks"]') ? "" : node.value;
    node.innerHTML = html;
    node.value = was;
    if (!was || node.selectedIndex < 0) node.value = fallback;
    if (node.selectedIndex < 0) node.selectedIndex = Math.max(0, [...node.options].findIndex((o) => !o.text.includes("not in Forge")));
  };
  const own = decks.length ? String(cur) : "";
  for (const id of ["#myDeck", "#friendDeck", "#practiceDeck"]) fill(id, mine + preconOptions() || '<option value="">Make a deck first</option>', own);
  fill("#aiDeck", '<option value="gen">Random quick deck</option>' + preconOptions(true) + mine, "gen");
  dispatchEvent(new Event("emberhall:decks"));
  const d = deck();
  renderGrid();
  if (!d || !d.cards.length) {
    $("#stats").innerHTML = '<h3>Stats</h3><p class="dim">Import a list, generate a quick deck, or add cards one by one.</p>';
    return;
  }
  const n = total(d.cards), spells = d.cards.filter((e) => !is(e.card, "Land")), curve = Array(8).fill(0);
  spells.forEach((e) => (curve[Math.min(7, Math.floor(e.card.mv))] += e.qty));
  const count = (f) => total(d.cards.filter((e) => f(e.card))), max = Math.max(1, ...curve), ns = total(spells);
  const probs = problems(d).map((p) => p.text), gone = d.cards.filter((e) => !inForge(e.card));
  $("#stats").innerHTML = `<h3>${esc(d.name)}</h3><p>${n} cards · ${count((c) => is(c, "Land"))} lands · ${count((c) => is(c, "Creature"))} creatures · average mana value ${(spells.reduce((a, e) => a + e.card.mv * e.qty, 0) / (ns || 1)).toFixed(2)}</p>
  ${gone.length ? `<div class="warn notice"><b>Forge does not have ${gone.length === 1 ? "this card" : "these cards"} yet, so the game will leave ${gone.length === 1 ? "it" : "them"} out:</b><br>${gone.map((e) => esc(e.card.name)).join("<br>")}</div>` : ""}
  <div class="bar" style="margin-bottom:26px">${curve.map((v, i) => `<div style="height:${(v / max) * 100}%" title="${v} cards"><span>${i === 7 ? "7+" : i}: ${v}</span></div>`).join("")}</div>
  ${probs.length ? `<div class="warn">${probs.slice(0, 8).map(esc).join("<br>")}${probs.length > 8 ? "<br>and more" : ""}</div>` : "<div>✓ Legal Commander deck</div>"}
  ${openings(d)}
  ${manaBalance(d)}`;
  addManaInfo(d);
}

export function initDecks() {
  $("#deckSel").onchange = (e) => { cur = +e.target.value; $("#find").value = $("#findType").value = $("#findColor").value = ""; render(); };
  $("#newDeck").onclick = () => { decks.push({ name: $("#deckName").value.trim() || "New deck", cards: [] }); cur = decks.length - 1; save(); render(); };
  $("#delDeck").onclick = () => deck() && modal(`Delete "${deck().name}"?`, [["Delete", () => { decks.splice(cur, 1); cur = 0; save(); render(); }]]);
  $("#importBtn").onclick = importList;
  $("#copyBtn").onclick = () => {
    const d = deck();
    if (!d) return;
    const line = (e) => `${e.qty} ${e.card.name}`;
    const t = `Commander\n${d.cards.filter((e) => e.cmd).map(line).join("\n")}\n\nDeck\n${d.cards.filter((e) => !e.cmd).map(line).join("\n")}`;
    $("#list").value = t;
    navigator.clipboard?.writeText(t).then(() => say("Copied."), () => say("The list is in the box above."));
  };
  $("#genBtn").onclick = async (e) => {
    e.target.disabled = true;
    try { decks.push(await generate($("#genColor").value)); cur = decks.length - 1; save(); render(); say("Deck ready."); } catch (x) { say(x.message); }
    e.target.disabled = false;
  };
  let timer;
  $("#addName").oninput = (e) => {
    clearTimeout(timer);
    const q = e.target.value;
    if (q.length < 3) return;
    timer = setTimeout(async () => {
      try { const r = await api("/cards/autocomplete?q=" + encodeURIComponent(q)); $("#ac").innerHTML = r.data.map((n) => `<option value="${esc(n)}">`).join(""); } catch { /* no suggestions */ }
    }, 300);
  };
  $("#addBtn").onclick = async () => {
    const name = $("#addName").value.trim();
    if (!name) return;
    try {
      const card = slim(await api("/cards/named?fuzzy=" + encodeURIComponent(name)));
      const d = ensureDeck(), e = d.cards.find((x) => x.card.name === card.name);
      if (e) e.qty++; else d.cards.push({ card, qty: 1, cmd: false });
      $("#addName").value = ""; save(); render(); say("Added " + card.name);
    } catch (x) { say(x.message); }
  };
  for (const id of ["#find", "#findType", "#findColor"]) $(id).oninput = renderGrid;
  render();
  loadForgeCards();
}
