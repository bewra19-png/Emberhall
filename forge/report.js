/* "Report a problem": puts what is needed to track a fault down into one piece of text to paste. Nothing is sent anywhere. */
import { el, button, modal } from "./util.js";

const errors = [], answers = [];
const keep = (list, line, max) => { list.push(line); if (list.length > max) list.shift(); };
export const noteError = (text) => keep(errors, String(text).slice(0, 400), 30);
export const noteAnswer = (line) => keep(answers, line, 60);
export const clearReport = () => { errors.length = answers.length = 0; };
/* what the engine prints about itself; most of it is routine, so only the troubles are kept */
export const engineLog = (event, payload) => {
  if (event === "forge:log" && /Exception|Error in|game error|unsupported card|not found in/i.test(payload?.text ?? "")) noteError(payload.text);
};
addEventListener("error", (e) => noteError("page: " + e.message));
addEventListener("unhandledrejection", (e) => noteError("page: " + (e.reason?.message ?? e.reason)));

const deckText = (d) => [`--- Deck: ${d.name}`, ...d.cards.map((e) => `${e.qty} ${e.card.name}${e.cmd ? " (commander)" : ""}`)].join("\n");

/* state is gathered by the table when the button is pressed, so later moves do not change the report */
export function openReport(state, toast) {
  const head = [
    "EMBERHALL PROBLEM REPORT",
    `Version ${__BUILD__} · ${new Date().toISOString()}`,
    `${navigator.userAgent} · ${innerWidth}×${innerHeight}`,
  ];
  const body = [
    ...state.lines,
    "--- Engine errors", ...(errors.length ? errors : ["none noted"]),
    "--- Last answers (oldest first)", ...(answers.length ? answers : ["none"]),
    "--- Game log (oldest first)", ...state.log,
    ...state.decks.map(deckText),
  ];
  const note = el("textarea", { placeholder: "What went wrong? Which card, and what did you expect to happen?", rows: 4 });
  note.setAttribute("aria-label", "What went wrong");
  note.style.minHeight = "90px";
  const text = () => [...head, "--- What happened", note.value.trim() || "(not described)", ...body].join("\n");
  const out = el("textarea", { readOnly: true, hidden: true });
  out.setAttribute("aria-label", "Report text");
  const copy = button("Copy report", async () => {
    try {
      await navigator.clipboard.writeText(text());
      toast("Report copied. Paste it into your chat with Claude.");
    } catch {
      out.value = text();
      out.hidden = false;
      out.select();
      toast("Your browser did not allow copying. Copy the text in the box.");
    }
  }, "go");
  const save = button("Download as a file", () => {
    const url = URL.createObjectURL(new Blob([text()], { type: "text/plain" }));
    el("a", { href: url, download: "emberhall-report.txt" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  modal("Report a problem", [], [el("div", { className: "stops" }, note, el("div", { className: "row" }, copy, save), out,
    el("p", { className: "dim", textContent: "The report holds the game log, the table as it is now, the deck lists and your browser's name. Nothing is sent until you paste it somewhere." }))]);
}
