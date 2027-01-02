/* Forge marks some cards as ones its AI cannot use: it holds them all game or misplays them. In the AI's
   decks those are traded for cards of a similar job that it does play. The player's own deck is never changed. */
import { $ } from "./util.js";
import { fetchCards, cleanCard } from "./decks.js";

const KEY = "emberhall.aiswap";
export function initStandIns() {
  const box = $("#aiSwap");
  try { box.checked = localStorage.getItem(KEY) !== "off"; } catch { /* on */ }
  box.onchange = () => { try { localStorage.setItem(KEY, box.checked ? "on" : "off"); } catch { /* not remembered */ } };
}

/* by job, then by colour ("C" has none); every one is a card the AI plays */
const POOL = {
  rock: { C: ["Arcane Signet", "Mind Stone", "Fellwar Stone", "Commander's Sphere", "Thought Vessel", "Sol Ring"] },
  wipe: { W: ["Wrath of God", "Day of Judgment"], B: ["Damnation"], R: ["Blasphemous Act"] },
  removal: { W: ["Swords to Plowshares", "Path to Exile", "Generous Gift"], U: ["Pongify", "Rapid Hybridization"], B: ["Go for the Throat", "Infernal Grasp", "Hero's Downfall"], R: ["Chaos Warp", "Lightning Bolt"], G: ["Ram Through", "Bite Down"] },
  ramp: { G: ["Rampant Growth", "Cultivate", "Kodama's Reach"], C: ["Burnished Hart"] },
  creature: { W: ["Wall of Omens", "Serra Angel", "Baneslayer Angel", "Sun Titan"], U: ["Mulldrifter", "Air Elemental"], B: ["Vampire Nighthawk", "Gray Merchant of Asphodel"], R: ["Siege-Gang Commander", "Inferno Titan"], G: ["Thragtusk", "Rampaging Baloths"], C: ["Solemn Simulacrum", "Meteor Golem", "Steel Hellkite"] },
  draw: { U: ["Divination", "Concentrate"], B: ["Night's Whisper", "Sign in Blood", "Read the Bones"], G: ["Harmonize"], R: ["Light Up the Stage"], W: ["Esper Sentinel"] },
};
const BASIC = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest", C: "Wastes" };

const front = (c) => c.name.split(" // ")[0].toLowerCase();
function job(c) {
  const type = c.type.split("—")[0], text = c.text;
  if (type.includes("Land")) return ["land"];
  if (/(destroy|exile) all|damage to each creature|sacrifices? the rest/i.test(text)) return ["wipe", "removal", "creature"];
  if (type.includes("Creature")) return ["creature"];
  if (type.includes("Artifact") && c.mv <= 3 && /add (\{|one mana|two mana)/i.test(text)) return ["rock", "draw"];
  if (/(destroy|exile) (up to one )?(target|that creature)|damage to (any target|target creature)/i.test(text)) return ["removal", "creature"];
  if (/search your library for [^.]*land/i.test(text)) return ["ramp", "draw", "creature"];
  return ["draw", "creature"];
}

/* a card doing much the same job that is not in the deck yet, or null if a basic land is the best stand-in */
export function replacement(card, colors, taken, avoid = new Set()) {
  for (const kind of job(card)) {
    if (kind === "land") break;
    const names = [...colors, "C"].flatMap((c) => POOL[kind][c] ?? []).filter((n) => !taken.has(n) && !avoid.has(n.toLowerCase()));
    if (names.length) return names[0];
  }
  return null;
}
export const basicFor = (colors, i) => BASIC[colors.length ? colors[i % colors.length] : "C"];

export async function standIns(deck, progress) {
  let hard;
  try { hard = new Set((await import("virtual:forge-cards")).hard.split("\n")); } catch { return { deck, swaps: [] }; }
  /* a commander cannot be traded without changing the whole deck */
  const out = deck.cards.filter((e) => !e.cmd && hard.has(front(e.card)));
  if (!out.length) return { deck, swaps: [] };
  const colors = [...new Set(deck.cards.filter((e) => e.cmd).flatMap((e) => e.card.ci))].filter((c) => BASIC[c]);
  const taken = new Set(deck.cards.map((e) => e.card.name));
  let lands = 0;
  const picks = out.map((e) => {
    const name = replacement(e.card, colors, taken, hard);
    if (name) taken.add(name);
    return [e, name ?? basicFor(colors, lands++)];
  });
  let found = new Map();
  try { found = await fetchCards(picks.map(([, name]) => name), progress); } catch { /* played without pictures */ }
  const card = (name) => found.get(name.toLowerCase()) ?? cleanCard({ name, layout: "normal", type: Object.values(BASIC).includes(name) ? "Basic Land" : "" });
  const swapped = new Map(picks.map(([e, name]) => [e, { qty: e.qty, card: card(name), cmd: false }]));
  return { deck: { ...deck, cards: deck.cards.map((e) => swapped.get(e) ?? e) }, swaps: picks.map(([e, name]) => [e.card.name, name]) };
}
