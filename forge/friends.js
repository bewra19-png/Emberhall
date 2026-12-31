/* Playing with friends. The host's browser runs Forge for everyone; each guest is sent only what their own
   seat may see and sends back their answers. PeerJS finds the browsers and they then talk directly. */
import { Peer } from "peerjs";
import { createForgeEngine } from "@manabrew/forge-wasm";
import { $, el, button } from "./util.js";
import { decks, upgradeDeck, toEngineDeck } from "./decks.js";
import { openTable, toast, say as log } from "./table.js";

const MAX_GUESTS = 3;
const say = (text) => ($("#friendMsg").textContent = text);
let room = null; // host: {peer, guests: [{conn, name, deck}], started}; guest: {peer, conn}

/* for testing against a private PeerServer */
function peerOptions() {
  try { return JSON.parse(localStorage.getItem("emberhall.peer")) || {}; } catch { return {}; }
}
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => "abcdefghjkmnpqrstuvwxyz23456789"[n % 31]).join("");

/* Forge's messages are read on animation frames, which stop while a tab is hidden. The host must keep
   answering guests while looking at another window, so give every frame a timer to fall back on. */
let framesPatched = false;
function keepRunningWhenHidden() {
  if (framesPatched) return;
  framesPatched = true;
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => {
    let done = false, timer = 0;
    const run = (time) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      callback(time ?? performance.now());
    };
    timer = setTimeout(run, 100);
    return frame(run);
  };
}

/* ---------- what arrives from another browser is not trusted ---------- */
const text = (v, max) => String(v ?? "").slice(0, max);
const scryfall = (url) => (typeof url === "string" && url.startsWith("https://cards.scryfall.io/") ? url : "");
function cleanCard(c) {
  return {
    name: text(c?.name, 150), layout: text(c?.layout, 30), cost: text(c?.cost, 80), mv: Number(c?.mv) || 0, type: text(c?.type, 200), text: text(c?.text, 3000),
    ci: Array.isArray(c?.ci) ? c.ci.filter((x) => "WUBRG".includes(x)).slice(0, 5) : [], img: scryfall(c?.img), img2: scryfall(c?.img2), legal: true,
  };
}
function cleanDeck(d) {
  if (!Array.isArray(d?.cards) || !d.cards.length || d.cards.length > 260) return null;
  return { name: text(d.name, 60), cards: d.cards.map((e) => ({ card: cleanCard(e?.card), qty: Math.min(Math.max(1, Number(e?.qty) | 0), 99), cmd: Boolean(e?.cmd) })) };
}

async function myDeck() {
  const deck = decks[$("#friendDeck").value];
  if (!deck?.cards.length) throw new Error("Make or import a deck on the Decks tab first.");
  await upgradeDeck(deck, say);
  if (!deck.cards.some((e) => e.cmd)) throw new Error("Choose a commander for your deck first.");
  return deck;
}
const myName = () => $("#myName").value.trim().slice(0, 20);

/* A closed tab or a dropped connection is not always reported, so each side also says goodbye
   and sends a sign of life every few seconds. */
const BEAT = 5000, SILENCE = 45000;
const links = (r) => (r.conn ? [r.conn] : (r.guests ?? []).map((g) => g.conn));
const tell = (r, message) => links(r).forEach((c) => c.open && c.send(message));

function closeRoom() {
  const old = room;
  room = null;
  if (old) {
    clearInterval(old.beat);
    tell(old, { t: "bye" });
    setTimeout(() => old.peer.destroy(), 300); // give the goodbye time to leave
  }
  $("#lobby").replaceChildren();
  $("#hostBtn").disabled = $("#joinBtn").disabled = false;
}

/* ---------- hosting ---------- */
function lobby() {
  const names = [myName() || "Host", ...room.guests.map((g) => g.name)];
  for (const g of room.guests) if (g.conn.open) g.conn.send({ t: "lobby", players: names });
  const link = `${location.origin}${location.pathname}?join=${room.code}`;
  const box = el("input", { value: link, readOnly: true, size: 46, onclick: (e) => e.target.select() });
  box.setAttribute("aria-label", "Invite link");
  const start = button(`Start with ${names.length} players`, startHosted, "go");
  start.disabled = room.guests.length === 0;
  $("#lobby").replaceChildren(
    el("div", { className: "row" }, el("span", { textContent: "Send this link:" }), box,
      button("Copy", () => navigator.clipboard?.writeText(link).then(() => say("Link copied."), () => say("Select the link and copy it.")))),
    el("p", { textContent: "At the table: " + names.join(", ") + (room.guests.length ? "" : " (waiting for friends)") }),
    el("div", { className: "row" }, start, button("Close the room", () => { closeRoom(); say(""); })));
}

function onGuest(conn) {
  const current = room;
  let guest = null;
  conn.on("data", (msg) => {
    if (room !== current) return;
    if (guest) guest.heard = Date.now();
    if (msg?.t === "bye") gone();
    else if (msg?.t === "join" && !guest) {
      const deck = cleanDeck(msg.deck);
      const refused = current.started ? "That game has already started." : current.guests.length >= MAX_GUESTS ? "That table is full." : deck ? "" : "That deck could not be read.";
      if (refused) return conn.send({ t: "refused", why: refused });
      const taken = [myName() || "Host", ...current.guests.map((g) => g.name)];
      let name = text(msg.name, 20).trim() || "Friend";
      for (let i = 2, base = name; taken.includes(name); i++) name = `${base} ${i}`;
      guest = { conn, name, deck, heard: Date.now(), gone: () => gone() };
      current.guests.push(guest);
      lobby();
    } else if (msg?.t === "respond" && guest?.seat) {
      try { current.engine.respond(msg.promptId, msg.action, guest.seat); }
      catch (error) { conn.send({ t: "error", error: { message: error.message } }); }
    }
  });
  const gone = () => {
    if (room !== current || !guest) return;
    const i = current.guests.indexOf(guest);
    if (i < 0) return;
    if (!current.started) { current.guests.splice(i, 1); return lobby(); }
    if (guest.left) return;
    guest.left = true;
    toast(`${guest.name} left the game.`);
    log(`${guest.name} left the game.`);
    try { current.engine.directive({ type: "concede" }, guest.seat); } catch { /* the game is already over */ }
  };
  conn.on("close", gone);
  conn.on("iceStateChanged", (state) => { if (state === "failed" || state === "closed") gone(); });
}

async function host() {
  if (!crossOriginIsolated) return say("The game engine cannot start on this address: the server is missing two security headers.");
  try { await myDeck(); } catch (error) { return say(error.message); }
  $("#hostBtn").disabled = true;
  say("Opening a room...");
  const code = newCode();
  const peer = new Peer("emberhall-" + code, peerOptions());
  const current = (room = { peer, code, guests: [], started: false });
  peer.on("open", () => { if (room === current) { say(""); lobby(); } });
  current.beat = setInterval(() => {
    tell(current, { t: "ping" });
    for (const g of [...current.guests]) if (Date.now() - g.heard > SILENCE) g.gone();
  }, BEAT);
  peer.on("connection", onGuest);
  peer.on("error", (error) => {
    if (room !== current || current.started) return;
    closeRoom();
    say(`Could not open a room (${error.type}). Please try again.`);
  });
  peer.on("disconnected", () => { if (room === current && !peer.destroyed) peer.reconnect(); });
}

async function startHosted() {
  const current = room;
  if (!current?.guests.length || current.started) return;
  let mine;
  try { mine = await myDeck(); } catch (error) { return say(error.message); }
  current.started = true;
  $("#lobby").replaceChildren();
  say("Loading the game engine. The first time can take half a minute...");
  const all = [mine, ...current.guests.map((g) => g.deck)];
  const names = [myName() || "Host", ...current.guests.map((g) => g.name)];
  const cards = all.flatMap((d) => d.cards.map((e) => e.card));
  const intro = "Playing with " + names.join(", ") + ".";
  try {
    const table = await openTable(cards, intro);
    keepRunningWhenHidden();
    current.guests.forEach((g, i) => {
      g.seat = "player-" + (i + 1);
      g.conn.send({ t: "start", cards, intro });
    });
    const engine = await createForgeEngine({
      onMessage: (message, seat) => {
        if (room !== current) return;
        if (!seat) return table.receive(message);
        const guest = current.guests.find((g) => g.seat === seat);
        if (guest?.conn.open) guest.conn.send({ t: "engine", message });
      },
      onError: (error, seat) => { if (!seat && !error.code) table.receive({ kind: "error", error }); },
    });
    current.engine = engine;
    table.connect({
      respond: (promptId, action) => engine.respond(promptId, action),
      dispose: () => { engine.dispose(); closeRoom(); },
      leaveWarning: "Leaving ends the game for everyone.",
    });
    await engine.startMultiplayerGame({ decks: all.map(toEngineDeck), playerNames: names, enginePlayerIndex: 0, startingLife: 40 });
    say("");
  } catch (error) {
    closeRoom();
    say("Could not start the game: " + error.message);
  }
}

/* ---------- joining ---------- */
async function join(code) {
  let deck;
  try { deck = await myDeck(); } catch (error) { return say(error.message); }
  $("#joinBtn").disabled = true;
  say("Connecting...");
  const peer = new Peer(peerOptions());
  const current = (room = { peer });
  let table = null, opened = false, heard = Date.now();
  const fail = (why) => {
    if (room !== current) return;
    clearTimeout(slow);
    closeRoom();
    if (table) table.then((t) => t.ended(why));
    say(why);
  };
  const slow = setTimeout(() => { if (!opened) fail("Could not reach the host. Check that they still have the room open. Some mobile, VPN and work networks block this kind of connection."); }, 20000);
  peer.on("error", (error) => fail(error.type === "peer-unavailable" ? "That room is not open any more. Ask the host for a new link." : `Connection problem (${error.type}). Please try again.`));
  peer.on("open", () => {
    const conn = peer.connect("emberhall-" + code, { reliable: true });
    current.conn = conn;
    conn.on("open", () => {
      opened = true;
      clearTimeout(slow);
      conn.send({ t: "join", name: myName(), deck });
      heard = Date.now();
      current.beat = setInterval(() => {
        tell(current, { t: "ping" });
        if (Date.now() - heard > SILENCE) fail("Lost the connection to the host, so the game is over.");
      }, BEAT);
      say("Connected. Waiting for the host to start...");
    });
    conn.on("close", () => fail("The host left, so the game is over."));
    conn.on("data", async (msg) => {
      if (room !== current) return;
      heard = Date.now();
      if (msg.t === "bye") fail("The host left, so the game is over.");
      else if (msg.t === "lobby") $("#lobby").replaceChildren(el("p", { textContent: "At the table: " + msg.players.map((p) => text(p, 24)).join(", ") }));
      else if (msg.t === "refused") fail(msg.why);
      else if (msg.t === "start") {
        say("");
        $("#lobby").replaceChildren();
        table = openTable(msg.cards.map(cleanCard), text(msg.intro, 200));
        (await table).connect({
          respond: (promptId, action) => conn.send({ t: "respond", promptId, action }),
          dispose: closeRoom,
        });
      } else if (msg.t === "engine" || msg.t === "error") (await table)?.receive(msg.t === "error" ? { kind: "error", error: msg.error } : msg.message);
    });
  });
}

export function initFriends() {
  addEventListener("pagehide", () => room && tell(room, { t: "bye" }));
  /* closing the host's tab ends the game for everyone, so the browser should ask first */
  addEventListener("beforeunload", (e) => { if (room?.started) e.preventDefault(); });
  try { $("#myName").value = localStorage.getItem("emberhall.name") || ""; } catch { /* no saved name */ }
  $("#myName").onchange = () => { try { localStorage.setItem("emberhall.name", myName()); } catch { /* not saved */ } };
  $("#hostBtn").onclick = host;
  const code = new URLSearchParams(location.search).get("join");
  if (!code || !/^[a-z0-9]{6,20}$/.test(code)) return;
  $("#hostBtn").hidden = true;
  $("#joinBtn").hidden = false;
  $("#joinBtn").onclick = () => join(code);
  $("#friends h2").textContent = "You are invited to a game";
  $("#setup").prepend($("#friends"));
  $('nav [data-v="play"]').click();
  if (!decks.length) say("First make or import a deck on the Decks tab, then come back here.");
}
