import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import { forgeWasm } from "@manabrew/forge-wasm/vite";

const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

/* The names of every card Forge has a script for, read from the engine's card file at build time,
   so the deck builder can warn about cards the game would leave out. */
function forgeCards() {
  const id = "virtual:forge-cards";
  return {
    name: "forge-cards",
    resolveId: (source) => (source === id ? "\0" + id : null),
    load(source) {
      if (source !== "\0" + id) return null;
      const data = readFileSync("node_modules/@manabrew/forge-wasm/cardset.rkyv", "utf8");
      const names = new Set([...data.matchAll(/Name:([^\n\r\x00$|]{1,150})\r?\n/g)].map((m) => m[1].trim().toLowerCase()));
      if (names.size < 20000) this.error("Could not read the card names from the Forge card file");
      /* and the newer ones Emberhall adds itself, see forge/extra.js */
      for (const name of JSON.parse(readFileSync("forge/data/extra-names.json", "utf8"))) names.add(name);
      /* cards whose scripts say Forge's AI cannot use them, see forge/standins.js */
      const extra = Object.values(JSON.parse(readFileSync("forge/data/extra-cards.json", "utf8")).cards).map(([, body]) => body);
      const hard = new Set();
      for (const block of [...data.split(/(?=Name:[^\n]{1,150}\r?\n(?:ManaCost|Types))/), ...extra]) {
        const name = block.startsWith("Name:") && block.slice(5, block.indexOf("\n")).trim().toLowerCase();
        if (name && block.slice(0, 6000).includes("AI:RemoveDeck:All")) hard.add(name);
      }
      return `export default ${JSON.stringify([...names].join("\n"))};\nexport const hard = ${JSON.stringify([...hard].join("\n"))};`;
    },
  };
}

/* the commit the site was built from, shown in problem reports */
const build = (() => {
  try { return (process.env.COMMIT_REF || execSync("git rev-parse HEAD").toString()).trim().slice(0, 7); } catch { return "unknown"; }
})();

const relay = {
  "/api/archidekt": { target: process.env.ARCHIDEKT || "https://archidekt.com", changeOrigin: true, rewrite: (p) => p.replace(/^\/api\/archidekt\/(\d+).*$/, "/api/decks/$1/") },
};

export default defineConfig({
  root: "forge",
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [forgeWasm(), forgeCards()],
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  worker: { format: "es" },
  /* the same relay netlify.toml sets up, for running the site here */
  server: { headers, proxy: relay },
  preview: { headers, proxy: relay },
});
