/* On a touch screen, pressing and holding a card does what a right-click does with a mouse. */
export function initTouch() {
  let timer = 0, start = null, held = false;
  const stop = () => clearTimeout(timer);
  addEventListener("pointerdown", (e) => {
    stop();
    held = false;
    const card = e.pointerType !== "mouse" && e.target.closest?.(".card, .art");
    if (!card) return;
    start = e;
    timer = setTimeout(() => {
      held = true;
      card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    }, 450);
  }, true);
  addEventListener("pointermove", (e) => { if (start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 10) stop(); }, true);
  addEventListener("pointerup", stop, true);
  addEventListener("pointercancel", stop, true);
  addEventListener("scroll", stop, true);
  /* some phones send their own right-click too */
  addEventListener("contextmenu", (e) => { if (e.isTrusted && start?.pointerType === "touch") { stop(); if (held) { e.preventDefault(); e.stopPropagation(); } else held = true; } }, true);
  /* lifting the finger must not also click whatever is now under it */
  addEventListener("click", (e) => { if (held) { held = false; e.preventDefault(); e.stopPropagation(); } }, true);
}
