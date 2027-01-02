/* Reads a deck straight from its link, where the deck site allows it. Archidekt can be read through a small
   relay on this site (netlify.toml, vite.config.js); Moxfield does not let other websites read its decks. */
const site = (text, name) => new RegExp(`^(?:https?://)?(?:www\\.)?${name}/`, "i").test(text.trim());

export const isLink = (text) => /^\s*(https?:\/\/|(www\.)?(archidekt|moxfield)\.com\/)\S*\s*$/i.test(text);

export function fromArchidekt(data) {
  const kind = new Map((data?.categories ?? []).map((c) => [c.name, c]));
  const rows = [];
  for (const e of data?.cards ?? []) {
    const name = e?.card?.oracleCard?.name, tags = e?.categories ?? [];
    /* a card counts by its first category: maybeboards and sideboards are marked as outside the deck */
    if (typeof name !== "string" || kind.get(tags[0])?.includedInDeck === false) continue;
    const cmd = tags.some((t) => t === "Commander" || kind.get(t)?.isPremier);
    rows.push({ name: name.slice(0, 150), qty: Math.min(Math.max(1, Number(e.quantity) | 0), 99), cmd });
  }
  return rows;
}

export async function readLink(text) {
  if (site(text, "moxfield\\.com")) throw new Error("Moxfield does not let other websites read its decks. Open the deck there, choose Export, copy the plain text and paste it here.");
  const id = site(text, "archidekt\\.com") && text.match(/\/decks\/(\d{1,12})(?!\d)/)?.[1];
  if (!id) throw new Error("Only Archidekt deck links can be read, like https://archidekt.com/decks/123456. For other sites, paste the deck list itself.");
  let data;
  try {
    const r = await fetch("/api/archidekt/" + id);
    if (r.status === 400 || r.status === 404) throw new Error("gone");
    if (!r.ok) throw new Error("down");
    data = await r.json();
  } catch (e) {
    throw new Error(e.message === "gone" ? "Archidekt has no public deck at that link. Check that the deck is not private." : "Archidekt could not be reached. Try again in a minute, or paste the list instead.");
  }
  const rows = fromArchidekt(data);
  if (!rows.length) throw new Error("No cards were found in that deck.");
  return { name: String(data.name ?? "").slice(0, 60), rows };
}
