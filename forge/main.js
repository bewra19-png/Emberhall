import { $ } from "./util.js";
import { initDecks } from "./decks.js";
import { initTable } from "./table.js";

addEventListener("error", (e) => { $("#startMsg").textContent = `Something went wrong: ${e.message}. Please send this message to Claude.`; });
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav button,.view").forEach((x) => x.classList.remove("on"));
  b.classList.add("on");
  $("#v-" + b.dataset.v).classList.add("on");
}));
initDecks();
initTable();
