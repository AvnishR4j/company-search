// The arrows in the corner that go straight to the top or bottom of the page.

const NEAR = 120; // close enough to an end that its arrow would do nothing useful

export function setUpJumps(toTop: HTMLElement, toBottom: HTMLElement): void {
  const page = document.documentElement;

  function refresh(): void {
    const below = page.scrollHeight - innerHeight - scrollY;
    const focused = document.activeElement;
    toTop.hidden = scrollY < NEAR;
    toBottom.hidden = below < NEAR;
    // The arrow just used disappears on arrival, so hand the keyboard to the other one.
    if (focused === toTop && toTop.hidden) toBottom.focus({ preventScroll: true });
    if (focused === toBottom && toBottom.hidden) toTop.focus({ preventScroll: true });
  }

  function go(top: number): void {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollTo({ top, behavior: calm ? "auto" : "smooth" });
  }

  toTop.addEventListener("click", () => go(0));
  toBottom.addEventListener("click", () => go(page.scrollHeight));
  addEventListener("scroll", refresh, { passive: true });
  addEventListener("resize", refresh);
  new ResizeObserver(refresh).observe(document.body); // more or fewer results
  refresh();
}
