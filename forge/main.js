import "@fontsource/cinzel/latin-600.css";
import "@fontsource/cinzel/latin-800.css";
import { $ } from "./util.js";
import { initHome } from "./home.js";
import { initPractice } from "./practice.js";
import { initFriends } from "./friends.js";
import { initTheme } from "./theme.js";
import { initDecks } from "./decks.js";
import { initBackup } from "./backup.js";
import { initTable } from "./table.js";

addEventListener("error", (e) => { $("#startMsg").textContent = `Something went wrong: ${e.message}. Please send this message to Claude.`; });
initDecks();
initBackup();
initTable();
initTheme();
initFriends();
initPractice();
initHome();
