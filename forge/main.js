import "@fontsource/cinzel/latin-600.css";
import "@fontsource/cinzel/latin-800.css";
import { $ } from "./util.js";
import { initFriends } from "./friends.js";
import { initTheme } from "./theme.js";
import { initDecks } from "./decks.js";
import { initBackup } from "./backup.js";
import { initTable } from "./table.js";

addEventListener("error", (e) => { $("#startMsg").textContent = `Something went wrong: ${e.message}. Please send this message to Claude.`; });
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav button,.view").forEach((x) => x.classList.remove("on"));
  b.classList.add("on");
  $("#v-" + b.dataset.v).classList.add("on");
}));
initDecks();
initBackup();
initTable();
initTheme();
initFriends();
