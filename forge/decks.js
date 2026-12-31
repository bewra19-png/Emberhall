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
    legal: !c.legalities || c.legalities.commander !== "banned",
  };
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

function validate(d) {
  const probs = [], total = d.cards.reduce((a, e) => a + e.qty, 0), cmds = d.cards.filter((e) => e.cmd);
  if (total !== 100) probs.push(`${total} cards (Commander needs exactly 100)`);
  if (!cmds.length) probs.push("No commander chosen");
  if (cmds.length > 2) probs.push("More than two commanders");
  const colors = new Set(cmds.flatMap((e) => e.card.ci));
  for (const { card: c, qty } of d.cards) {
    if (cmds.length && c.ci.some((x) => !colors.has(x))) probs.push(`${c.name} is outside the commander's colors`);
    if (qty > 1 && !c.type.startsWith("Basic") && !/any number of cards named|up to \w+ cards named/i.test(c.text)) probs.push(`${c.name}: only one copy allowed`);
    if (!c.legal) probs.push(`${c.name} is banned in Commander`);
  }
  return probs;
}

export let decks = [];
try { decks = JSON.parse(localStorage.getItem("emberhall.decks")) || []; } catch { /* start empty */ }
let cur = 0;
const say = (m) => ($("#status").textContent = m);
export function save() {
  try { localStorage.setItem("emberhall.decks", JSON.stringify(decks)); } catch { say("Could not save in this browser. Use Copy list to keep your deck."); }
}
const deck = () => decks[cur];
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
  const rows = parseList($("#list").value);
  if (!rows.length) return say("Paste a list first.");
  try {
    const found = await fetchCards(rows.map((r) => r.name)), missing = [], by = new Map();
    for (const r of rows) {
      const card = found.get(key(r.name));
      if (!card) { missing.push(r.name); continue; }
      const e = by.get(card.name);
      if (e) { e.qty += r.qty; e.cmd = e.cmd || r.cmd; } else by.set(card.name, { card, qty: r.qty, cmd: r.cmd });
    }
    if (!by.size) return say("None of those cards were found.");
    decks.push({ name: $("#deckName").value.trim() || "Imported deck", cards: [...by.values()] });
    cur = decks.length - 1;
    save(); render();
    say(missing.length ? "Imported. Not found: " + missing.join(", ") : "Imported.");
  } catch (e) { say(e.message + ". Check your connection and try again."); }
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
  const c = e.card, node = el("button", { className: "card" + (e.cmd ? " sel" : ""), type: "button" });
  node.setAttribute("aria-label", c.name);
  node.append(el("b", { textContent: c.name }), el("br"), c.type);
  if (c.img) node.append(picture(c.img, c.name));
  const mark = (e.cmd ? "★ " : "") + (e.qty > 1 ? "×" + e.qty : "");
  if (mark) node.append(el("span", { className: "badge", textContent: mark }));
  node.onmouseenter = () => preview(c.img, c.img ? "" : c.text);
  node.onmouseleave = hidePreview;
  node.onclick = () => modal(c.name, [
    [e.cmd ? "Unset commander" : "Make commander", () => { e.cmd = !e.cmd; save(); render(); }],
    ["Remove one", () => { if (--e.qty < 1) deck().cards.splice(deck().cards.indexOf(e), 1); save(); render(); }],
    ["Add one", () => { e.qty++; save(); render(); }],
  ]);
  return node;
}

export function render() {
  const opts = decks.map((d, i) => `<option value="${i}">${esc(d.name)}</option>`).join("");
  $("#deckSel").innerHTML = opts || "<option>No decks yet</option>";
  $("#deckSel").value = cur;
  const friend = $("#friendDeck").value;
  $("#friendDeck").innerHTML = opts || '<option value="">Make a deck first</option>';
  $("#friendDeck").value = friend && decks[friend] ? friend : cur;
  const mine = $("#myDeck").value, theirs = $("#aiDeck").value;
  $("#myDeck").innerHTML = opts || '<option value="">Make a deck first</option>';
  $("#myDeck").value = mine && decks[mine] ? mine : cur;
  $("#aiDeck").innerHTML = '<option value="gen">Random deck</option>' + opts;
  if (theirs === "gen" || decks[theirs]) $("#aiDeck").value = theirs;
  const d = deck(), grid = $("#deckGrid");
  grid.replaceChildren();
  if (!d || !d.cards.length) {
    $("#stats").innerHTML = '<h3>Stats</h3><p class="dim">Import a list, generate a quick deck, or add cards one by one.</p>';
    return;
  }
  for (const e of [...d.cards].sort((a, b) => b.cmd - a.cmd || a.card.mv - b.card.mv)) grid.append(deckCard(e));
  const n = d.cards.reduce((a, e) => a + e.qty, 0), spells = d.cards.filter((e) => !is(e.card, "Land")), curve = Array(8).fill(0);
  spells.forEach((e) => (curve[Math.min(7, Math.floor(e.card.mv))] += e.qty));
  const count = (f) => d.cards.filter((e) => f(e.card)).reduce((a, e) => a + e.qty, 0), max = Math.max(1, ...curve), ns = spells.reduce((a, e) => a + e.qty, 0);
  const probs = validate(d);
  $("#stats").innerHTML = `<h3>${esc(d.name)}</h3><p>${n} cards · ${count((c) => is(c, "Land"))} lands · ${count((c) => is(c, "Creature"))} creatures · average mana value ${(spells.reduce((a, e) => a + e.card.mv * e.qty, 0) / (ns || 1)).toFixed(2)}</p>
  <div class="bar" style="margin-bottom:26px">${curve.map((v, i) => `<div style="height:${(v / max) * 100}%" title="${v} cards"><span>${i === 7 ? "7+" : i}: ${v}</span></div>`).join("")}</div>
  ${probs.length ? `<div class="warn">${probs.slice(0, 8).map(esc).join("<br>")}${probs.length > 8 ? "<br>and more" : ""}</div>` : "<div>✓ Legal Commander deck</div>"}`;
}

export function initDecks() {
  $("#deckSel").onchange = (e) => { cur = +e.target.value; render(); };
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
  render();
}
