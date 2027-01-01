/* Collects the card scripts that Forge has and the packaged engine does not.
   Usage: node tools/build-extra-cards.mjs <path to a Forge checkout>/forge-gui/res
   Writes forge/data/extra-cards.json (scripts, tokens and set lists) and extra-names.json. */
import fs from "node:fs";
import path from "node:path";
import init, { forge_asset_bundle } from "../node_modules/@manabrew/forge-wasm/forge-assets.js";

const res = process.argv[2], pkg = new URL("../node_modules/@manabrew/forge-wasm/", import.meta.url);
const out = (name) => new URL("../forge/data/" + name, import.meta.url);
await init({ module_or_path: fs.readFileSync(new URL("forge-assets_bg.wasm", pkg)) });
const cardset = fs.readFileSync(new URL("cardset.rkyv", pkg));
const parts = forge_asset_bundle(cardset, []).split("\0"), base = new Map();
for (let i = 0; i + 1 < parts.length; i += 2) base.set(parts[i], parts[i + 1]);

const text = cardset.toString("utf8");
const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const have = new Set([...text.matchAll(/Name:([^\n\r\0$|]{1,150})\r?\n/g)].map((m) => plain(m[1])));
/* abilities, events and keywords a script uses; anything the packaged cards never use is taken to be unknown to the engine */
const uses = (s) => [
  ...[...s.matchAll(/(?:SP|AB|DB)\$ (\w+)/g)].map((m) => "api " + m[1]),
  ...[...s.matchAll(/^(?:T|S|R):(?:Mode|Event)\$ (\w+)/gm)].map((m) => "mode " + m[1]),
  ...[...s.matchAll(/^K:([^:\r\n]+)/gm)].map((m) => "kw " + m[1].trim()),
];
const known = new Set([...uses(text), ...[...base.values()].flatMap(uses)]);
const works = (s) => uses(s).every((u) => known.has(u));

let excluded = [];
try { excluded = fs.readFileSync(new URL("extra-cards-exclude.txt", import.meta.url), "utf8").split("\n").map(plain).filter((l) => l && !l.startsWith("#")); } catch { /* none */ }
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".txt") ? [path.join(dir, e.name)] : []));
const read = (f) => fs.readFileSync(f, "utf8");

const tokens = {}, haveTokens = new Set([...base.keys()].filter((k) => k.startsWith("res/tokenscripts/")).map((k) => path.basename(k, ".txt")));
for (const f of walk(path.join(res, "tokenscripts"))) {
  const id = path.basename(f, ".txt"), body = read(f);
  if (!haveTokens.has(id) && works(body)) { tokens[id] = body; haveTokens.add(id); }
}

const cards = {}, alias = {}, skipped = [];
for (const f of walk(path.join(res, "cardsfolder")).sort()) {
  const body = read(f), name = body.match(/^Name:(.+)$/m)?.[1].trim();
  if (!name || have.has(plain(name))) continue;
  const wanted = [...body.matchAll(/TokenScript\$ ([\w,+-]+)/g)].flatMap((m) => m[1].split(","));
  if (!works(body) || excluded.includes(plain(name)) || wanted.some((t) => !haveTokens.has(t))) skipped.push(name);
  else {
    const key = name.toLowerCase();
    cards[key] = [path.basename(f), body];
    /* the other faces and halves have names of their own */
    for (const [, other] of body.matchAll(/^Name:(.+)$/gm)) if (!have.has(plain(other))) alias[other.trim().toLowerCase()] ??= key;
  }
}

/* Forge only knows a card if a set lists it, so take every set list that names one of these */
const names = Object.keys(cards), wanted = new Set(names.map(plain)), editions = {};
for (const f of fs.readdirSync(path.join(res, "editions"))) {
  const body = read(path.join(res, "editions", f));
  const listed = body.split("\n").some((l) => { const m = l.match(/^\S+ (?:[CURMSLPTB] )?([^@$\r]+)/); return m && wanted.has(plain(m[1])); });
  if (listed || !base.has("res/editions/" + f)) editions[f] = body;
}
fs.writeFileSync(out("extra-cards.json"), JSON.stringify({ cards, alias, tokens, editions, types: read(path.join(res, "lists/TypeLists.txt")) }));
fs.writeFileSync(out("extra-names.json"), JSON.stringify(Object.keys(alias)));
console.log(names.length, "cards,", Object.keys(tokens).length, "tokens,", Object.keys(editions).length, "set lists,", skipped.length, "cards left out");
