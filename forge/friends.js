/* Playing with friends. The host's browser runs Forge for everyone; each guest is sent only what their own
   seat may see and sends back their answers. PeerJS finds the browsers and they then talk directly. */
import { Peer } from "peerjs";
import { createForgeEngine } from "@manabrew/forge-wasm";
import { extraAssets } from "./extra.js";
import { deckProblems, explain, refreshLegality } from "./legal.js";
import { engineLog } from "./report.js";
import { $, el, button, modal } from "./util.js";
import { decks, upgradeDeck, toEngineDeck, cleanDeck, cleanCard } from "./decks.js";
import { pickDeck } from "./precons.js";
import { openTable, toast, say as log, deckMeta } from "./table.js";

const MAX_GUESTS = 3;
const say = (text) => ($("#friendMsg").textContent = text);
let room = null; // host: {peer, guests: [{conn, token, name, deck, seat, away, left}], started}; guest: {peer, conn}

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
async function myDeck() {
  const deck = await pickDeck($("#friendDeck").value, say);
  if (!deck?.cards.length) throw new Error("Make or import a deck on the Decks tab first.");
  await upgradeDeck(deck, say);
  await refreshLegality(deck, say);
  if (deckProblems(deck).length) {
    explain(deck, toast);
    throw new Error("Your deck breaks the Commander rules, so it cannot sit down yet.");
  }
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
    setTimeout(() => old.peer?.destroy(), 300); // give the goodbye time to leave
  }
  $("#lobby").replaceChildren();
  $("#seats").replaceChildren();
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

/* seats of players who dropped out are held until they return or the host gives them up */
function awayList() {
  $("#seats").replaceChildren(...room.guests.filter((g) => g.away && !g.left).map((g) =>
    el("div", { className: "panel" },
      el("div", { textContent: `${g.name} lost the connection. Their seat is held: they can open your link again.` }),
      button(`Remove ${g.name}`, () => modal(`Remove ${g.name} from the game?`, [["Remove", () => remove(g)]])))));
}

function announce(message, except) {
  toast(message);
  log(message);
  for (const g of room.guests) if (g !== except && !g.away && !g.left && g.conn.open) g.conn.send({ t: "notice", text: message });
}

/* gone for good: the player leaves the game */
function remove(guest) {
  if (!room || guest.left) return;
  if (!room.started) {
    room.guests.splice(room.guests.indexOf(guest), 1);
    return lobby();
  }
  guest.left = true;
  announce(`${guest.name} left the game.`, guest);
  awayList();
  try { room.engine.directive({ type: "concede" }, guest.seat); } catch { /* the game is already over */ }
}

/* the connection dropped: in the lobby that frees the place, during a game it does not */
function lost(guest) {
  if (!room || guest.left || guest.away) return;
  if (!room.started) return remove(guest);
  guest.away = true;
  announce(`${guest.name} lost the connection.`, guest);
  awayList();
}

/* everything a returning player needs: the table, the latest view and any question still open */
function catchUp(guest) {
  if (!room.intro) return; // still loading: they will get messages as they come
  guest.conn.send({ t: "start", ...room.intro });
  if (guest.state) guest.conn.send({ t: "engine", message: guest.state });
  if (guest.prompt) guest.conn.send({ t: "engine", message: guest.prompt });
}

function onGuest(conn) {
  const current = room;
  let guest = null;
  const mine = () => room === current && guest && guest.conn === conn; // false once they reconnect elsewhere

  const onJoin = (msg) => {
    const token = text(msg.token, 40);
    const known = token && current.guests.find((g) => g.token === token);
    if (current.started) {
      if (!known || known.left) return conn.send({ t: "refused", why: known ? "You are no longer in that game." : "That game has already started." });
      if (known.conn !== conn && known.conn.open) known.conn.send({ t: "replaced" });
      guest = known;
      const wasAway = guest.away;
      Object.assign(guest, { conn, away: false, heard: Date.now() });
      if (wasAway) announce(`${guest.name} is back.`, guest);
      awayList();
      return catchUp(guest);
    }
    if (known) current.guests.splice(current.guests.indexOf(known), 1);
    const deck = cleanDeck(msg.deck);
    const broken = deck ? deckProblems(deck) : [];
    const refused = current.guests.length >= MAX_GUESTS ? "That table is full." : !deck ? "Make or import a deck with a commander first." : broken.length ? "Your deck is not legal: " + broken[0].text : "";
    if (refused) return conn.send({ t: "refused", why: refused });
    const taken = [myName() || "Host", ...current.guests.map((g) => g.name)];
    let name = text(msg.name, 20).trim() || "Friend";
    for (let i = 2, base = name; taken.includes(name); i++) name = `${base} ${i}`;
    guest = { conn, token, name, deck, heard: Date.now() };
    current.guests.push(guest);
    lobby();
  };

  conn.on("data", (msg) => {
    if (room !== current) return;
    if (msg?.t === "join") return onJoin(msg);
    if (!mine()) return;
    guest.heard = Date.now();
    if (msg.t === "bye") lost(guest);
    else if (msg.t === "leave") remove(guest);
    else if (msg.t === "respond" && guest.seat && !guest.away && !guest.left) {
      try {
        current.engine.respond(msg.promptId, msg.action, guest.seat);
        guest.prompt = null;
      } catch (error) { conn.send({ t: "error", error: { message: error.message } }); }
    }
  });
  const dropped = () => mine() && lost(guest);
  conn.on("close", dropped);
  conn.on("iceStateChanged", (state) => { if (state === "failed" || state === "closed") dropped(); });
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
    for (const g of [...current.guests]) if (Date.now() - g.heard > SILENCE) lost(g);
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
    const table = await openTable(cards, intro, undefined, deckMeta(mine, true));
    keepRunningWhenHidden();
    current.intro = { cards, intro };
    current.guests.forEach((g, i) => {
      g.seat = "player-" + (i + 1);
      g.conn.send({ t: "start", ...current.intro });
    });
    table.decks([mine]);
    const engine = await createForgeEngine({
      onEvent: engineLog,
      onMessage: (message, seat) => {
        if (room !== current) return;
        if (!seat) return table.receive(message);
        const guest = current.guests.find((g) => g.seat === seat);
        if (!guest) return;
        /* remembered so that a player who reconnects can be caught up */
        if (message.kind === "state") guest.state = message;
        else if (message.kind === "prompt") guest.prompt = guest.asked = message;
        else if (message.kind === "error") guest.prompt = guest.asked;
        if (!guest.away && guest.conn.open) guest.conn.send({ t: "engine", message });
      },
      onError: (error, seat) => { if (!seat && !error.code) table.receive({ kind: "error", error }); },
    });
    current.engine = engine;
    table.connect({
      respond: (promptId, action) => engine.respond(promptId, action),
      dispose: () => { engine.dispose(); closeRoom(); },
      leaveWarning: "Leaving ends the game for everyone.",
    });
    const decks = all.map(toEngineDeck);
    await engine.startMultiplayerGame({ decks, forgeAssets: await extraAssets(decks), playerNames: names, enginePlayerIndex: 0, startingLife: 40 });
    say("");
  } catch (error) {
    closeRoom();
    say("Could not start the game: " + error.message);
  }
}

/* ---------- joining ---------- */
/* The token is what lets this browser, and only this one, take its seat back. */
const RETRIES = 30;
function savedSeat(code) {
  try {
    const seat = JSON.parse(localStorage.getItem("emberhall.seat"));
    return seat?.code === code ? seat.token : "";
  } catch { return ""; }
}
function keepSeat(code, token) {
  try {
    if (token) localStorage.setItem("emberhall.seat", JSON.stringify({ code, token }));
    else localStorage.removeItem("emberhall.seat");
  } catch { /* rejoining after a reload will not work in this browser */ }
  $("#joinBtn").textContent = token ? "Rejoin game" : "Join game";
}

async function join(code) {
  const returning = savedSeat(code);
  let deck = null;
  try { deck = await myDeck(); } catch (error) { if (!returning) return say(error.message); }
  const token = returning || newCode();
  $("#joinBtn").disabled = true;
  say("Connecting...");

  const current = (room = { peer: null, conn: null });
  let table = null, seated = false, heard = Date.now(), tries = 0, timer = 0;

  /* finished with this room; forget says whether the seat is gone for good */
  const fail = (why, forget = false) => {
    if (room !== current) return;
    clearTimeout(timer);
    closeRoom();
    if (forget) keepSeat(code, "");
    if (table) table.then((t) => t.ended(why));
    say(why);
  };

  /* a lost connection is retried once the player has a seat to come back to */
  const dropped = (why) => {
    if (room !== current) return;
    clearTimeout(timer);
    const peer = current.peer;
    current.peer = current.conn = null;
    peer?.destroy();
    if (!seated) return fail(why);
    if (++tries > RETRIES) return fail("Could not get back to the host. Open the link again to retry.");
    if (tries === 1 && table) {
      toast("Connection lost. Trying to get back...");
      log("Connection lost. Trying to get back...");
    }
    timer = setTimeout(connect, 3000);
  };

  function connect() {
    if (room !== current) return;
    const peer = new Peer(peerOptions());
    current.peer = peer;
    const live = () => room === current && current.peer === peer;
    timer = setTimeout(() => dropped("Could not reach the host. Check that they still have the room open. Some mobile, VPN and work networks block this kind of connection."), 15000);
    peer.on("error", (error) => live() && dropped(error.type === "peer-unavailable" ? "That room is not open any more. Ask the host for a new link." : `Connection problem (${error.type}). Please try again.`));
    peer.on("open", () => {
      if (!live()) return;
      const conn = peer.connect("emberhall-" + code, { reliable: true });
      current.conn = conn;
      conn.on("open", () => {
        if (!live()) return;
        clearTimeout(timer);
        heard = Date.now();
        conn.send({ t: "join", token, name: myName(), deck });
        if (!seated) say("Connected. Waiting for the host to start...");
      });
      conn.on("close", () => live() && dropped("The connection to the host closed."));
      conn.on("data", async (msg) => {
        if (!live()) return;
        heard = Date.now();
        if (msg.t === "bye") fail("The host left, so the game is over.", true);
        else if (msg.t === "refused") fail(msg.why, true);
        else if (msg.t === "replaced") fail("This game was opened in another tab.");
        else if (msg.t === "lobby") {
          seated = true;
          tries = 0;
          keepSeat(code, token);
          $("#lobby").replaceChildren(el("p", { textContent: "At the table: " + msg.players.map((p) => text(p, 24)).join(", ") }));
        } else if (msg.t === "start") {
          seated = true;
          keepSeat(code, token);
          say("");
          $("#lobby").replaceChildren();
          if (table) {
            if (tries) { toast("You are back."); log("You are back."); }
            tries = 0;
            return;
          }
          tries = 0;
          const own = await pickDeck($("#friendDeck").value, () => {}).catch(() => null);
          table = openTable(msg.cards.map(cleanCard), text(msg.intro, 200), undefined, own ? deckMeta(own, true) : {});
          (await table).decks(own ? [own] : []);
          (await table).connect({
            respond: (promptId, action) => current.conn?.open && current.conn.send({ t: "respond", promptId, action }),
            /* leaving on purpose gives up the seat */
            dispose: () => {
              clearTimeout(timer);
              if (current.conn?.open) current.conn.send({ t: "leave" });
              keepSeat(code, "");
              closeRoom();
            },
          });
        } else if (msg.t === "notice") { toast(text(msg.text, 200)); (await table) && log(text(msg.text, 200)); }
        else if (msg.t === "engine") (await table)?.receive(msg.message);
        else if (msg.t === "error") (await table)?.receive({ kind: "error", error: msg.error });
      });
    });
  }

  current.beat = setInterval(() => {
    tell(current, { t: "ping" });
    if (current.conn?.open && Date.now() - heard > SILENCE) dropped("Lost the connection to the host.");
  }, BEAT);
  connect();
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
  if (savedSeat(code)) $("#joinBtn").textContent = "Rejoin game";
  $("#joinBtn").onclick = () => join(code);
  $("#friends h2").textContent = "You are invited to a game";
  $("#setup").prepend($("#friends"));
  $('nav [data-v="play"]').click();
  if (!decks.length) say("First make or import a deck on the Decks tab, then come back here.");
}
