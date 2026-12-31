/* The fiery look: a random table background and embers drifting up the page. */
const backgrounds = Object.values(import.meta.glob("./backgrounds/*.{svg,jpg,jpeg,png,webp}", { eager: true, query: "?url", import: "default" }));
let last = null;

export function newBackground() {
  const choices = backgrounds.length > 1 ? backgrounds.filter((b) => b !== last) : backgrounds;
  last = choices[(Math.random() * choices.length) | 0];
  if (last) document.documentElement.style.setProperty("--table-bg", `url("${last}")`);
}

export function initTheme() {
  const layer = document.querySelector("#embers");
  for (let i = 0; i < 28; i++) {
    const ember = document.createElement("i");
    ember.style.cssText = `left:${Math.random() * 100}%;--size:${2 + Math.random() * 4}px;--drift:${Math.random() * 120 - 60}px;animation-duration:${9 + Math.random() * 14}s;animation-delay:${-Math.random() * 23}s`;
    layer.append(ember);
  }
  newBackground();
}
