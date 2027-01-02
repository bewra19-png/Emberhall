/* The official rules for building a Commander deck. No page code here, so it can be run on its own. */
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const frontType = (c) => c.type.split(" // ")[0];

export function copyLimit(c) {
  if (frontType(c).includes("Basic") || /a deck can have any number of cards named/i.test(c.text)) return Infinity;
  const some = c.text.match(/a deck can have up to (\w+) cards named/i);
  return some ? (NUMBERS[some[1].toLowerCase()] ?? Number(some[1])) || 1 : 1;
}

const isBackground = (c) => /\bBackground\b/.test(frontType(c));
export function canLead(c) {
  const type = frontType(c);
  /* Grist is a creature card everywhere but on the battlefield */
  return /can be your commander/i.test(c.text) || c.name === "Grist, the Hunger Tide" || (/Legendary/.test(type) && /Creature|Vehicle|Spacecraft/.test(type)) || isBackground(c);
}

const partnerKind = (c) => c.text.match(/^Partner\s*—\s*([^(\n]+)/m)?.[1].trim();
export function canPair(a, b) {
  const has = (c, re) => re.test(c.text);
  if ([[a, b], [b, a]].some(([x, y]) => x.text.includes("Partner with " + y.name.split(" // ")[0]))) return true;
  if ([a, b].every((c) => has(c, /^Partner\s*($|\()/m))) return true;
  if ([a, b].every((c) => has(c, /^Friends forever/m))) return true;
  if (partnerKind(a) && partnerKind(a) === partnerKind(b)) return true;
  return [[a, b], [b, a]].some(([x, y]) => (has(x, /choose a background/i) && isBackground(y)) || (has(x, /^Doctor's companion/m) && /Time Lord Doctor/.test(frontType(y))));
}

/* Every way the deck breaks the rules. "entry" and "extra" say which cards could be taken out to put it right;
   "missing" tells whether the engine lacks a card. */
export function problems(d, missing = () => false) {
  const out = [], add = (text, entry, extra) => out.push({ text, entry, extra });
  const total = d.cards.reduce((a, e) => a + e.qty, 0), leaders = d.cards.filter((e) => e.cmd), cards = leaders.map((e) => e.card);
  if (total !== 100) add(`${total} cards (Commander needs exactly 100)`);
  if (!leaders.length) add("No commander chosen");
  for (const c of cards) if (!canLead(c)) add(`${c.name} cannot be a commander`);
  if (leaders.length > 2 || leaders.some((e) => e.qty > 1)) add("More than two commanders");
  else if (leaders.length === 2 && !canPair(...cards)) add(`${cards[0].name} and ${cards[1].name} cannot lead a deck together`);
  else if (leaders.length === 1 && isBackground(cards[0])) add(`${cards[0].name} needs a commander that can choose a Background`);
  const colors = new Set(cards.flatMap((c) => c.ci));
  for (const e of d.cards) {
    const c = e.card, take = e.cmd ? undefined : e;
    if (!c.legal) add(`${c.name} is banned or not legal in Commander`, take, e.qty);
    else if (leaders.length && c.ci.some((x) => !colors.has(x))) add(`${c.name} is outside your commander's colors`, take, e.qty);
    else if (missing(c)) add(`${c.name} is not in the game engine yet`, take, e.qty);
    else if (e.qty > copyLimit(c)) add(`${c.name}: only ${copyLimit(c) === 1 ? "one copy is" : copyLimit(c) + " copies are"} allowed`, take, e.qty - copyLimit(c));
  }
  return out;
}
