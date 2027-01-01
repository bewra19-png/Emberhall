import { readFileSync } from "node:fs";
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
      return `export default ${JSON.stringify([...names].join("\n"))};`;
    },
  };
}

export default defineConfig({
  root: "forge",
  plugins: [forgeWasm(), forgeCards()],
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  worker: { format: "es" },
  server: { headers },
  preview: { headers },
});
