/* Pick which printing of a card you see. */
import { el, modal, picture, closeModal } from "./util.js";
import { toast } from "./table.js";
import { api, slim, commit } from "./decks.js";

export async function chooseArt(entry) {
  const card = entry.card;
  modal(`Art for ${card.name}`, [], [el("p", { textContent: "Looking for printings..." })]);
  try {
    const r = await api("/cards/search?unique=prints&order=released&q=" + encodeURIComponent(`!"${card.name.replace(/"/g, "")}" game:paper`));
    const prints = r.data.map((c) => ({ ...slim(c), set: `${c.set_name} (${(c.released_at ?? "").slice(0, 4)})` })).filter((c) => c.img);
    if (!prints.length) throw new Error("no pictures found");
    modal(`Art for ${card.name}`, [], prints.map((p) => {
      const b = el("button", { className: "card" + (p.img === card.img ? " sel" : ""), type: "button", title: p.set }, el("b", { textContent: p.set }), picture(p.img, `${card.name}, ${p.set}`));
      b.setAttribute("aria-label", p.set);
      b.onclick = () => {
        entry.card = { ...card, img: p.img, img2: p.img2 };
        commit();
        closeModal();
      };
      return b;
    }));
  } catch (e) {
    closeModal();
    toast("Could not load other printings: " + e.message);
  }
}
