/* The fiery look: the table background (yours to choose) and embers drifting up the page. */
import { $, el, button } from "./util.js";

const files = import.meta.glob("./backgrounds/*.{svg,jpg,jpeg,png,webp}", { eager: true, query: "?url", import: "default" });
const builtin = Object.entries(files).map(([path, url]) => ({ id: path.split("/").pop(), url }));
const KEY = "emberhall.mat", MAX_OWN = 6;
let own = [], last = null;

const choice = () => { try { return localStorage.getItem(KEY) || "random"; } catch { return "random"; } };
const all = () => [...builtin, ...own];

/* your own pictures can be large, so they are kept in the browser's database rather than with the decks */
function store(mode, work) {
  return new Promise((done, fail) => {
    const open = indexedDB.open("emberhall", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("mats", { keyPath: "id" });
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("mats", mode), request = work(tx.objectStore("mats"));
      tx.oncomplete = () => { open.result.close(); done(request.result); };
      tx.onerror = tx.onabort = () => { open.result.close(); fail(tx.error); };
    };
  });
}

function apply(url) {
  if (url) document.documentElement.style.setProperty("--table-bg", `url("${url}")`);
}
export function newBackground() {
  const list = all(), picked = list.find((b) => b.id === choice());
  if (picked) return apply(picked.url);
  const choices = list.length > 1 ? list.filter((b) => b.id !== last) : list;
  const next = choices[(Math.random() * choices.length) | 0];
  last = next?.id;
  apply(next?.url);
}

function pick(id) {
  try { localStorage.setItem(KEY, id); } catch { /* not remembered */ }
  newBackground();
  renderMats();
}

/* shrinks the picture and dims it a little, so that cards stay readable on top of it */
async function prepare(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 2200 / Math.max(image.width, image.height));
  const canvas = el("canvas", { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  const g = canvas.getContext("2d");
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  g.fillStyle = "#0000004d";
  g.fillRect(0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.82));
}

async function add(file, say) {
  if (own.length >= MAX_OWN) return say(`You can keep up to ${MAX_OWN} pictures of your own. Remove one first.`);
  try {
    const blob = await prepare(file), id = "own-" + Date.now();
    await store("readwrite", (s) => s.put({ id, blob }));
    own.push({ id, url: URL.createObjectURL(blob), mine: true });
    say("");
    pick(id);
  } catch { say("That picture could not be added. Try a JPG or PNG file."); }
}
async function remove(mat) {
  await store("readwrite", (s) => s.delete(mat.id)).catch(() => {});
  own = own.filter((b) => b !== mat);
  if (choice() === mat.id) pick("random");
  else renderMats();
}

/* the picker, used on the Play page and from the table */
export function matPicker() {
  const box = el("div", { className: "mats" });
  fill(box);
  return box;
}
function fill(box) {
  const now = choice(), message = el("div", { className: "warn" });
  const input = el("input", { type: "file", accept: "image/*", hidden: true });
  input.onchange = () => input.files[0] && add(input.files[0], (t) => (message.textContent = t));
  const tile = (id, label, url) => {
    const b = button("", () => pick(id), "mat" + (now === id ? " on" : ""));
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-pressed", String(now === id));
    if (url) b.style.backgroundImage = `url("${url}")`;
    else b.textContent = label;
    return b;
  };
  box.replaceChildren(
    el("div", { className: "row" }, tile("random", "Random"),
      ...all().map((b, i) => el("span", { className: "matwrap" }, tile(b.id, b.mine ? "Your picture" : "Background " + (i + 1), b.url), b.mine ? button("Remove", () => remove(b), "small") : "")),
      button("Add your own", () => input.click()), input),
    message);
}
function renderMats() {
  document.querySelectorAll(".mats").forEach(fill);
}

export function initTheme() {
  const layer = document.querySelector("#embers");
  for (let i = 0; i < 28; i++) {
    const ember = document.createElement("i");
    ember.style.cssText = `left:${Math.random() * 100}%;--size:${2 + Math.random() * 4}px;--drift:${Math.random() * 120 - 60}px;animation-duration:${9 + Math.random() * 14}s;animation-delay:${-Math.random() * 23}s`;
    layer.append(ember);
  }
  $("#matBox").replaceChildren(matPicker());
  newBackground();
  store("readonly", (s) => s.getAll()).then((rows) => {
    own = rows.map((r) => ({ id: r.id, url: URL.createObjectURL(r.blob), mine: true }));
    if (own.length) { newBackground(); renderMats(); }
  }).catch(() => {});
}
