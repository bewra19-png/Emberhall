/* Rules of thumb for a Commander deck, with card suggestions for whatever is thin. */
import { $, el, button, modal, picture } from "./util.js";
import { currentDeck, commit, api, slim, missingNames, engineName } from "./decks.js";

const land = (c) => c.type.split("—")[0].includes("Land");
const AREAS = [
  { name: "Lands", want: [35, 40], is: land, find: "t:land -t:basic" },
  { name: "Ramp (extra mana)", want: [10], is: (c) => !land(c) && /add \{|adds? (one|two|three) mana|search your library for (a|up to \w+) [^.]*(land|forest|plains|island|swamp|mountain)|treasure token/i.test(c.text), find: '(o:"add {" or o:"search your library for a basic land" or o:"treasure token") -t:land mv<=3' },
  { name: "Card draw", want: [9], is: (c) => /\bdraws? (a|an|one|two|three|four|five|x|that many)\b[^.]*cards?/i.test(c.text), find: 'o:/draws? (a|two|three|x|that many) (additional )?cards?/ -t:land' },
  { name: "Removal", want: [8], is: (c) => /(destroy|exile) (up to \w+ )?(other )?target|deals? (\d+|x) damage to (any target|target)|counter target/i.test(c.text), find: '(o:"destroy target" or o:"exile target") (t:instant or t:sorcery or t:creature)' },
  { name: "Board wipes", want: [2], is: (c) => /(destroy|exile) (all|each)[^.]*(creature|permanent)|damage to each creature|all creatures get -/i.test(c.text), find: '(o:"destroy all creatures" or o:"exile all creatures" or o:"destroy all nonland permanents" or o:"damage to each creature")' },
];

async function suggest(area, d) {
  const commanders = d.cards.filter((e) => e.cmd);
  const colors = [...new Set(commanders.flatMap((e) => e.card.ci))].join("").toLowerCase() || "c";
  const say = (t) => ($("#adviceMsg").textContent = t);
  say("Looking for cards...");
  try {
    const r = await api("/cards/search?order=edhrec&q=" + encodeURIComponent(`f:commander game:paper id<=${colors} ${area.find}`));
    const have = new Set(d.cards.map((e) => e.card.name));
    const picks = r.data.map(slim).filter((c) => !have.has(c.name) && !missingNames(engineName(c).split(" // ")).length).slice(0, 12);
    say(picks.length ? "" : "No more suggestions.");
    if (!picks.length) return;
    modal(`${area.name}: popular cards in your colors`, [], picks.map((c) => {
      const art = el("div", { className: "card" }, el("b", { textContent: c.name }), c.img ? picture(c.img, c.name) : "");
      const add = button("Add", () => {
        d.cards.push({ card: c, qty: 1, cmd: false });
        commit();
        add.textContent = "Added";
        add.disabled = true;
      });
      return el("div", { className: "pick" }, art, add);
    }));
  } catch (e) { say("Could not get suggestions: " + e.message); }
}

function render() {
  const d = currentDeck(), box = $("#advice");
  if (!d?.cards.length) return (box.style.display = "none");
  box.style.display = "";
  const count = (f) => d.cards.reduce((a, e) => a + (f(e.card) ? e.qty : 0), 0);
  const commander = d.cards.some((e) => e.cmd), total = count(() => true);
  const rows = AREAS.map((area) => {
    const n = count(area.is), [min, max] = area.want, low = n < min, high = max && n > max;
    const b = button("Suggest cards", () => suggest(area, d));
    b.disabled = !commander;
    return el("tr", { className: low || high ? "thin" : "" }, el("td", { textContent: area.name }), el("td", { textContent: n }),
      el("td", { textContent: low ? `Low: aim for ${max ? min + " to " + max : "about " + min}` : high ? `High: aim for ${min} to ${max}` : "Good" }), el("td", {}, b));
  });
  const spells = d.cards.filter((e) => !land(e.card)), ns = spells.reduce((a, e) => a + e.qty, 0);
  const average = spells.reduce((a, e) => a + e.card.mv * e.qty, 0) / (ns || 1);
  box.replaceChildren(el("h3", { textContent: "Deck advisor" }),
    el("table", { className: "mana" }, ...rows),
    average > 3.8 ? el("p", { className: "warn", textContent: `Your cards average ${average.toFixed(1)} mana, which is slow. Consider some cheaper ones.` }) : "",
    !commander ? el("p", { className: "warn", textContent: "Choose a commander to get suggestions." }) : "",
    total > 100 ? el("p", { className: "warn", textContent: `The deck has ${total} cards: remove ${total - 100}.` }) : "",
    el("p", { className: "dim", textContent: "These are rules of thumb, counted from the words on each card, so treat the numbers as a guide." }),
    el("p", { id: "adviceMsg", className: "warn" }));
}

export function initAdvisor() {
  addEventListener("emberhall:decks", render);
  render();
}
