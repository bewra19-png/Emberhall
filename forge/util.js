export const $ = (s) => document.querySelector(s);
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return node;
}
export const button = (label, onclick, cls = "") => el("button", { textContent: label, onclick, className: cls, type: "button" });

/* a picture that falls back to the text underneath it if it cannot load */
export function picture(src, alt) {
  const img = el("img", { alt, loading: "lazy" });
  img.crossOrigin = "anonymous"; // the page is cross-origin isolated, so images must be fetched with CORS
  img.onerror = () => img.remove();
  img.src = src;
  return img;
}

export function preview(src, text) {
  const box = $("#preview");
  if (!matchMedia("(hover:hover)").matches || (!src && !text)) return;
  box.replaceChildren(...[src ? picture(src, "") : null, text ? el("div", { textContent: text }) : null].filter(Boolean));
  box.style.display = "block";
}
export const hidePreview = () => ($("#preview").style.display = "none");

let dismiss = null;
export function closeModal() {
  $("#modal").classList.remove("on");
  const fn = dismiss;
  dismiss = null;
  fn?.();
}
export function modal(title, actions, cards, onClose) {
  dismiss = onClose ?? null;
  hidePreview();
  const row = el("div", { className: "row" });
  for (const [label, fn] of actions) row.append(button(label, () => { dismiss = null; $("#modal").classList.remove("on"); fn(); }));
  row.append(button("Close", closeModal));
  const grid = cards ? el("div", { className: "grid" }, ...cards) : null;
  if (grid) grid.style.marginTop = "10px";
  $("#modalBody").replaceChildren(el("h3", { textContent: title }), row, ...(grid ? [grid] : []));
  $("#modal").classList.add("on");
}
document.querySelector("#modal").onclick = (e) => { if (e.target.id === "modal") closeModal(); };
