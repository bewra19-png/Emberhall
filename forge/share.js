/* A deck packed into a link. Only card names travel; the cards are looked up again at the other end. */
import { $, modal } from "./util.js";
import { toast } from "./table.js";
import { decks, currentDeck, fetchCards, show } from "./decks.js";
import { go } from "./home.js";

const toText = (d) => [d.name.replace(/\n/g, " "), ...d.cards.map((e) => `${e.qty} ${e.cmd ? "*" : ""}${e.card.name}`)].join("\n");

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function share() {
  const d = currentDeck(), say = (t) => ($("#status").textContent = t);
  if (!d?.cards.length) return say("This deck is empty.");
  const packed = encode(await pipe(new TextEncoder().encode(toText(d)), new CompressionStream("gzip")));
  const link = `${location.origin}/#deck=${packed}`;
  $("#list").value = link;
  navigator.clipboard?.writeText(link).then(() => say("Link copied. Send it to a friend."), () => say("Copy the link from the box above."));
}

async function receive() {
  const packed = location.hash.match(/^#deck=([\w-]+)$/)?.[1];
  if (!packed) return;
  history.replaceState(null, "", location.pathname + location.search);
  let lines;
  try {
    if (packed.length > 20000) throw new Error();
    const text = new TextDecoder().decode(await pipe(decode(packed), new DecompressionStream("gzip")));
    if (text.length > 20000) throw new Error();
    lines = text.split("\n");
  } catch { return toast("That deck link is damaged. Ask for it again."); }
  const name = lines[0].trim().slice(0, 60) || "Shared deck";
  const rows = lines.slice(1, 261).map((l) => l.match(/^(\d{1,2}) (\*?)(.{1,150})$/)).filter(Boolean).map((m) => ({ qty: Number(m[1]) || 1, cmd: m[2] === "*", name: m[3] }));
  if (!rows.length) return toast("That deck link has no cards in it.");
  const total = rows.reduce((a, r) => a + r.qty, 0);
  modal(`Add the shared deck "${name}" (${total} cards)?`, [["Add deck", async () => {
    try {
      const found = await fetchCards(rows.map((r) => r.name), (t) => ($("#status").textContent = t));
      const cards = rows.map((r) => ({ card: found.get(r.name.split(" // ")[0].toLowerCase()), qty: r.qty, cmd: r.cmd })).filter((e) => e.card);
      if (!cards.length) throw new Error("none of the cards were found");
      let unique = name;
      for (let i = 2; decks.some((x) => x.name === unique); i++) unique = `${name} (${i})`;
      decks.push({ name: unique, cards });
      show(decks.length - 1);
      go("decks");
      $("#status").textContent = cards.length < rows.length ? `Added, but ${rows.length - cards.length} card(s) were not found.` : "Added.";
    } catch (e) { toast("Could not add the deck: " + e.message); }
  }]]);
}

export function initShare() {
  $("#shareBtn").onclick = share;
  addEventListener("hashchange", receive);
  receive();
}
