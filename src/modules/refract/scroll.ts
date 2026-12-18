import { getPref } from "../../utils/prefs";

export function scrollSyncEnabled() {
  return getPref<boolean>("refract.syncScroll", true);
}

interface ScrollView {
  container: HTMLElement;
  _pages?: { div: HTMLElement }[];
}

/** Preserve the position within the page even when the zoom levels differ. */
function targetTop(src: ScrollView, dst: ScrollView): number | null {
  const a = src.container, b = dst.container;
  const top = a.scrollTop;
  if (a.scrollHeight === b.scrollHeight || top <= 0) return top;
  if (top >= a.scrollHeight - a.clientHeight - 1) return b.scrollHeight - b.clientHeight;
  const pages = src._pages;
  if (!pages?.length || pages.length !== dst._pages?.length) return null;
  // The visible page number can lag behind a jump. Locate the top edge directly.
  let lo = 0, hi = pages.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pages[mid].div.offsetTop <= top) lo = mid;
    else hi = mid;
  }
  const p = pages[lo].div, q = dst._pages[lo].div;
  if (!p.offsetHeight || !q.offsetHeight) return null;
  const dy = top - p.offsetTop;
  if (dy < 0) return top;
  if (dy >= p.offsetHeight) return q.offsetTop + q.offsetHeight + dy - p.offsetHeight;
  return q.offsetTop + dy * q.offsetHeight / p.offsetHeight;
}

/** Follow native scrolling without intercepting wheel events or delaying a change of sides. */
export function linkScroll(left: ScrollView, right: ScrollView) {
  const views = [left, right];
  const last: (number | null)[] = [null, null];
  let leader = 0;
  function follow(i: number, force = false) {
    const src = views[i], dst = views[1 - i];
    const top = src.container.scrollTop;
    if (!force && last[i] === top) return;
    last[i] = top;
    leader = i;
    if (!scrollSyncEnabled() || !src.container.clientHeight || !dst.container.clientHeight) return;
    const y = targetTop(src, dst);
    if (y === null || Math.abs(dst.container.scrollTop - y) < 0.5) return;
    dst.container.scrollTop = y;
    // Read back the browser's clamped / rounded value to suppress only our own echo.
    last[1 - i] = dst.container.scrollTop;
  }
  const handlers = [() => follow(0), () => follow(1)];
  views.forEach((v, i) => v.container.addEventListener("scroll", handlers[i], { passive: true }));
  follow(0, true);
  return {
    align: () => follow(leader, true),
    detach() {
      views.forEach((v, i) => {
        try {
          v.container.removeEventListener("scroll", handlers[i]);
        } catch {
          /* The frame may already have been destroyed when its divider closed. */
        }
      });
    },
  };
}
