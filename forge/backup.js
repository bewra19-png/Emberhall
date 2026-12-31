import { $ } from "./util.js";
import { decks, show, cleanDeck } from "./decks.js";
import { games, merge } from "./history.js";

const say = (m) => ($("#backupStatus").textContent = m);
const count = (n) => `${n} deck${n === 1 ? "" : "s"}`;
const contents = (d) => d.cards.map((e) => `${e.qty} ${e.cmd ? "*" : ""}${e.card.name}`).sort().join("\n");

function saveBackup() {
  const full = decks.filter((d) => d.cards.length);
  if (!full.length) return say("There are no decks to save yet.");
  const file = new Blob([JSON.stringify({ app: "emberhall", version: 1, decks: full, history: games() })], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `emberhall-decks-${new Date().toLocaleDateString("sv")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  say(`Saved ${count(full.length)} to your downloads.`);
}

/* adds the decks in the file; nothing already here is replaced or removed */
async function loadBackup(file) {
  let found, past = [];
  try {
    if (file.size > 10e6) throw new Error();
    const data = JSON.parse(await file.text());
    if (data.app !== "emberhall" || !Array.isArray(data.decks)) throw new Error();
    found = data.decks.map(cleanDeck).filter(Boolean);
    if (Array.isArray(data.history)) past = data.history.slice(0, 500);
  } catch { return say("That is not an Emberhall backup file."); }
  let added = 0, had = 0, first = -1;
  for (const d of found) {
    if (decks.some((x) => x.cards.length && contents(x) === contents(d))) { had++; continue; }
    const base = d.name;
    for (let i = 2; decks.some((x) => x.name === d.name); i++) d.name = `${base} (${i})`;
    decks.push(d);
    if (first < 0) first = decks.length - 1;
    added++;
  }
  merge(past);
  if (added) show(first);
  say(!found.length ? "The file has no decks in it." : `Added ${count(added)}.` + (had ? ` ${count(had)} ${had === 1 ? "was" : "were"} already here.` : ""));
}

export function initBackup() {
  $("#saveBackup").onclick = saveBackup;
  $("#loadBackup").onclick = () => $("#backupFile").click();
  $("#backupFile").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) await loadBackup(file);
  };
}
