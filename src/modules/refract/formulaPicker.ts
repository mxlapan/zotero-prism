import { bi } from "../../utils/locale";

/**
 * A temporary sheet in the PDF frame captures one gesture. Use viewport
 * coordinates only to pick existing blocks. The caller stores their PDF boxes.
 */
export function pickFormulaBlocks(
  doc: Document,
  commit: (page: number, indices: number[]) => void,
) {
  const win = doc.defaultView;
  if (!win || !doc.body || doc.getElementById("prism-formula-pick")) return;
  const pane = doc.createElement("div");
  pane.id = "prism-formula-pick";
  pane.tabIndex = 0;
  const tip = doc.createElement("div");
  const rect = doc.createElement("div");
  rect.hidden = true;
  tip.textContent = bi(
    "Click a formula block or drag across block centres · Esc cancels",
    "单击公式块或拖框选中多个块的中心 · Esc 取消",
  );
  pane.append(tip, rect);
  doc.body.append(pane);

  let start: { x: number; y: number } | undefined;
  let targets: { node: HTMLElement; box: DOMRect }[] = [];
  const picked: HTMLElement[] = [];
  const clear = () => {
    for (const node of picked) node.classList.remove("prism-formula-selected");
    picked.length = 0;
  };
  const close = () => {
    clear();
    pane.remove();
    win.removeEventListener("blur", close);
    win.removeEventListener("keydown", onKey, true);
  };
  const cancel = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") cancel(event);
  };
  win.addEventListener("keydown", onKey, true);
  win.addEventListener("blur", close);
  pane.addEventListener("contextmenu", cancel);
  pane.addEventListener("pointercancel", close);
  pane.addEventListener("wheel", cancel, { passive: false });
  pane.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return cancel(event);
    event.preventDefault();
    event.stopImmediatePropagation();
    start = { x: event.clientX, y: event.clientY };
    try {
      pane.setPointerCapture(event.pointerId);
    } catch {
      // The sheet already covers the visible part of the page.
    }
    targets = (Array.from(doc.querySelectorAll(".prism-tr-block")) as HTMLElement[])
      .map((node) => ({ node, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom >= 0 && box.top <= win.innerHeight &&
        box.right >= 0 && box.left <= win.innerWidth);
  });
  const draw = (event: PointerEvent) => {
    if (!start) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const x = Math.min(start.x, event.clientX);
    const y = Math.min(start.y, event.clientY);
    const w = Math.abs(start.x - event.clientX);
    const h = Math.abs(start.y - event.clientY);
    const click = w < 4 && h < 4;
    rect.hidden = click;
    rect.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
    clear();
    for (const { node, box } of targets) {
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      if (click) {
        if (event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom) continue;
      } else if (cx < x || cx > x + w || cy < y || cy > y + h) continue;
      if (picked.length && picked[0].dataset.page !== node.dataset.page) continue;
      node.classList.add("prism-formula-selected");
      picked.push(node);
      if (click) break;
    }
    tip.textContent = bi(
      `${picked.length} selected · Release to confirm · Esc cancels`,
      `选中 ${picked.length} 个译文块 · 松开确认 · Esc 取消`,
    );
  };
  pane.addEventListener("pointermove", draw);
  pane.addEventListener("pointerup", (event) => {
    if (!start) return;
    draw(event);
    const page = Number(picked[0]?.dataset.page);
    const indices = picked.map((node) => Number(node.dataset.index));
    close();
    commit(page, indices);
  });
  pane.focus({ preventScroll: true });
}
