/* The turn bar, where the game pauses for you, and keyboard shortcuts. */
import { $, el, button, modal } from "./util.js";

const PHASES = [
  { key: "upkeep", label: "Upkeep", steps: ["untap", "upkeep"], stop: ["upkeep"] },
  { key: "draw", label: "Draw", steps: ["draw"], stop: ["draw"] },
  { key: "main1", label: "Main 1", steps: ["main1"], stop: ["main1"] },
  { key: "combat", label: "Combat", steps: ["combatBegin", "combatDeclareAttackers", "combatDeclareBlockers", "combatFirstStrikeDamage", "combatDamage", "combatEnd"], stop: ["combatDeclareAttackers", "combatDeclareBlockers"] },
  { key: "main2", label: "Main 2", steps: ["main2"], stop: ["main2"] },
  { key: "end", label: "End", steps: ["endOfTurn", "cleanup"], stop: ["endOfTurn"] },
];
const KEY = "emberhall.stops", DEFAULT = { mine: ["main1", "main2"], theirs: ["combat", "end"] };

function stops() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(s?.mine) && Array.isArray(s?.theirs)) return s;
  } catch { /* use the usual ones */ }
  return structuredClone(DEFAULT);
}
export const stopsAt = (step, mine) => {
  const chosen = stops()[mine ? "mine" : "theirs"];
  return PHASES.some((p) => chosen.includes(p.key) && p.stop.includes(step));
};

function settings(done) {
  const now = stops();
  const row = (side, title) => el("div", { className: "stoprow" }, el("strong", { textContent: title }), ...PHASES.map((p) => {
    const box = el("input", { type: "checkbox", checked: now[side].includes(p.key) });
    box.onchange = () => {
      now[side] = box.checked ? [...now[side], p.key] : now[side].filter((k) => k !== p.key);
      try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* not remembered */ }
      done();
    };
    return el("label", { className: "check" }, box, " " + p.label);
  }));
  modal("Where should the game pause for you?", [], [el("div", { className: "stops" },
    row("mine", "On your turn"), row("theirs", "On opponents' turns"),
    el("p", { className: "dim", textContent: "It pauses only when you have something you can play. You can always respond to spells. Keys: Space or Enter presses the orange button, E ends your turn." }))]);
}

export function turnBar(view, meId, redraw) {
  const bar = $("#turnBar");
  if (!view) return bar.replaceChildren();
  const mine = view.activePlayerId === meId, chosen = stops()[mine ? "mine" : "theirs"];
  bar.replaceChildren(el("span", { className: "dim", textContent: `Turn ${view.turn} · ${mine ? "yours" : "opponent"}` }),
    ...PHASES.map((p) => el("span", { className: "phase" + (p.steps.includes(view.step) ? " now" : "") + (chosen.includes(p.key) ? " stop" : ""), textContent: p.label })),
    button("Stops", () => settings(redraw), "small"));
}

export function initKeys() {
  addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !document.body.classList.contains("playing") || !$("#v-play").classList.contains("on")) return;
    if (e.target.closest?.("input, select, textarea, button") || $("#modal").classList.contains("on")) return;
    let target = null;
    if (e.code === "Space" || e.key === "Enter") target = $("#promptButtons button.go");
    else if (e.key.toLowerCase() === "e") target = [...document.querySelectorAll("#promptButtons button")].find((b) => b.textContent === "End turn" || b.textContent === "Skip to next turn");
    else return;
    e.preventDefault();
    if (target && !target.disabled) target.click();
  });
}
