// A stand-in for React: just enough of the hooks src/lib/routing.js uses to run
// that hook here, where there is no browser and no screen. One component,
// rendered by hand over and over until it settles, which is what React does
// before it paints.
//
// It exists so the checks can watch what the routing hook decides - which
// layout it serves from the store, what starting point it hands the router,
// whether it stays put while a device is held, whether it throws away an answer
// for a drawing we have moved on from. Reading the file as text can see none of
// that: every one of those is a line that can be changed without a wire moving
// in any check, while on the phone the drawing goes stale or blank.
//
// Used only by scripts/test.mjs, which builds the hook against this instead of
// React. Nothing in src/ imports it.

/** Each hook call in order gets a slot here, and keeps it between renders. */
let cells = [];
let at = 0;
let dirty = false;
const pending = { layout: [], effect: [] };

const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

export function useState(init) {
  const i = at++;
  const c = (cells[i] ??= { v: typeof init === "function" ? init() : init });
  return [
    c.v,
    (next) => {
      c.v = typeof next === "function" ? next(c.v) : next;
      dirty = true;
    },
  ];
}

export function useRef(init) {
  const i = at++;
  return (cells[i] ??= { current: init });
}

export function useMemo(fn, deps) {
  const i = at++;
  const c = cells[i];
  if (c && same(c.deps, deps)) return c.v;
  cells[i] = { deps, v: fn() };
  return cells[i].v;
}

export const useCallback = (fn, deps) => useMemo(() => fn, deps);

/** Effects run after the render that queued them, and only when their deps change. */
const schedule = (which) => (fn, deps) => {
  const i = at++;
  const c = cells[i];
  if (c && same(c.deps, deps)) return;
  cells[i] = { deps, off: c?.off };
  pending[which].push({ i, fn });
};
export const useLayoutEffect = schedule("layout");
export const useEffect = schedule("effect");

const flush = (which) => {
  for (const { i, fn } of pending[which].splice(0)) {
    cells[i].off?.();
    cells[i].off = fn() || null;
  }
};

/**
 * Render until nothing changes any more. A layout effect that sets state makes
 * React render again before the screen is painted, which is exactly how the
 * routing hook hands over a small drawing's routes without a flicker, so the
 * loop has to do the same.
 */
export function render(component) {
  for (let pass = 0; ; pass++) {
    if (pass > 50) throw new Error("the component never settled");
    dirty = false;
    at = 0;
    const out = component();
    flush("layout");
    flush("effect");
    if (!dirty) return out;
  }
}

/** Throw the component away, cleanups and all, as closing the page would. */
export function unmount() {
  for (const c of cells) c?.off?.();
  cells = [];
  at = 0;
  dirty = false;
  pending.layout.length = 0;
  pending.effect.length = 0;
}
