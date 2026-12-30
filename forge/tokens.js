/* Pictures for tokens. Forge names a token ("Soldier Token") and often the printing it has in mind, but
   sends no picture, so it is looked up on Scryfall and checked against what is on the table. */
import { api } from "./decks.js";

const found = new Map(); // token -> picture address, "" when there is none
const colors = (list) => [...(list ?? "")].filter((x) => "WUBRG".includes(x)).sort().join("");
const stat = (v) => (v === null || v === undefined ? "" : String(v));
const faces = (c) => (c.card_faces?.length ? c.card_faces : [c]).map((f) => ({
  name: f.name, power: stat(f.power), toughness: stat(f.toughness), colors: colors((f.colors ?? c.colors ?? []).join("")),
  text: (f.oracle_text ?? "").toLowerCase(), img: (f.image_uris ?? c.image_uris)?.normal ?? "",
}));

/* how well a Scryfall token fits; 0 means it is not this token at all */
function score(face, want) {
  if (!face.img || face.name.toLowerCase() !== want.name.toLowerCase()) return 0;
  let n = 1;
  if (face.power === want.power && face.toughness === want.toughness) n += 8;
  if (face.colors === want.colors) n += 4;
  /* the script name carries the abilities, as in r_1_1_elemental_haste */
  const words = face.text.match(/flying|haste|vigilance|trample|lifelink|deathtouch|reach|menace|defender|first strike|infect/g) ?? [];
  for (const w of words) n += want.script.includes(w.replace(" ", "_")) ? 2 : -1;
  if (!face.text === !words.length && !want.script.match(/flying|haste|vigilance|trample|lifelink|deathtouch|reach|menace/) && !face.text) n += 1;
  return n;
}
const best = (cards, want) => cards.flatMap(faces).map((f) => [score(f, want), f.img]).filter(([n]) => n).sort((a, b) => b[0] - a[0])[0];

async function lookUp(card, want) {
  const { setCode, cardNumber } = card.identity;
  if (setCode && cardNumber) {
    /* Scryfall files a set's tokens under the set code with a t in front */
    const exact = await api(`/cards/t${setCode.toLowerCase()}/${encodeURIComponent(cardNumber)}`).catch(() => null);
    const hit = exact && best([exact], want);
    if (hit && hit[0] >= 13) return hit[1]; // same name, size and colors
  }
  const all = await api("/cards/search?include_extras=true&order=released&q=" + encodeURIComponent(`t:token !"${want.name}"`));
  return best(all.data, want)?.[1] ?? "";
}

/* the picture if it is already known; otherwise "" now, and onFound once it arrives */
export function tokenImage(card, onFound) {
  const want = {
    name: card.identity.name.replace(/ Token$/, ""), script: card.identity.tokenScript ?? "", colors: colors(card.color),
    power: stat(card.basePower ?? card.power), toughness: stat(card.baseToughness ?? card.toughness),
  };
  const key = [want.name, want.script, want.power, want.toughness, want.colors].join("|");
  if (found.has(key)) return found.get(key);
  found.set(key, "");
  lookUp(card, want)
    .then((img) => { if (img) { found.set(key, img); onFound(); } })
    .catch(() => setTimeout(() => found.delete(key), 30000)); // try again later
  return "";
}
