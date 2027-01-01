/* Cards newer than the packaged engine. Their Forge scripts are added to what the engine is given,
   but only for games that use one of them; every other game starts exactly as before. */
import list from "./data/extra-names.json";
import dataUrl from "./data/extra-cards.json?url";
import cardsetUrl from "@manabrew/forge-wasm/cardset.rkyv?url";
import assetsUrl from "../node_modules/@manabrew/forge-wasm/forge-assets_bg.wasm?url";
import initAssets, { forge_asset_bundle } from "../node_modules/@manabrew/forge-wasm/forge-assets.js";
import { deckCardNames } from "@manabrew/forge-wasm/deckCards";

const extra = new Set(list);
let loading = null;

const bytes = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error("Could not download the newer cards (" + r.status + ")");
  return new Uint8Array(await r.arrayBuffer());
};
function load() {
  loading ??= Promise.all([
    fetch(dataUrl).then((r) => r.json()),
    bytes(cardsetUrl),
    initAssets({ module_or_path: assetsUrl }),
  ]).catch((e) => { loading = null; throw e; });
  return loading;
}

/* what to hand the engine for these decks, or undefined to let it work that out itself */
export async function extraAssets(decks) {
  const wanted = deckCardNames(decks).map((n) => n.toLowerCase()).filter((n) => extra.has(n));
  if (!wanted.length) return undefined;
  const [data, cardset] = await load();
  const parts = forge_asset_bundle(cardset, deckCardNames(decks)).split("\0"), files = new Map();
  for (let i = 0; i + 1 < parts.length; i += 2) files.set(parts[i], parts[i + 1]);
  for (const [file, body] of Object.entries(data.editions)) files.set("res/editions/" + file, body);
  for (const [id, body] of Object.entries(data.tokens)) files.set(`res/tokenscripts/${id}.txt`, body);
  files.set("res/lists/TypeLists.txt", data.types);
  for (const name of new Set(wanted.map((n) => data.alias[n]))) {
    const [file, body] = data.cards[name];
    files.set(`res/cardsfolder/${file[0]}/${file}`, body);
  }
  return [...files].map(([path, body]) => `${path}\0${body}\0`).join("");
}
