// Keeps wire routes up to date without blocking the screen.
//
// Full routing runs in a background worker. Until its answer arrives, wires
// whose devices haven't moved keep their previous route and the rest get a
// quick simple path, so the canvas always shows something sensible.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import WORKER_CODE from "virtual:route-worker";
import { createUsage, interimRoutes, layoutFrom, layoutKey, routeAll } from "./router.js";

/** How many routed layouts to keep, so an undo or a device put back is instant. */
const KEEP_LAYOUTS = 8;

/**
 * How long the worker may go without a word before the page takes the work
 * back. A worker can die without saying so - killed for memory, or the page put
 * to sleep by the phone - and it cannot be asked whether it is alive, because
 * while it routes it answers nothing. So it reports after every wire, and this
 * is the longest a single wire may take before we presume it is gone.
 */
export const QUIET = 60000;
/** And this is how long it has to say the job arrived at all. */
export const FIRST_WORD = 4000;

/** Stops the worker and the watch kept on it, leaving whose answer is wanted alone. */
function dropWorker(j) {
  clearTimeout(j.timer);
  j.timer = null;
  j.worker?.terminate();
  j.worker = null;
}

/** Stops work in flight and makes its answer unwanted, late or not. */
function stopWork(j) {
  j.id++;
  j.busy = false;
  dropWorker(j);
}

/** Starts a worker from the bundled code; null if the browser won't allow it. */
function startWorker() {
  try {
    const url = URL.createObjectURL(new Blob([WORKER_CODE], { type: "text/javascript" }));
    return new Worker(url);
  } catch {
    return null;
  }
}

/**
 * @param doc    the diagram
 * @param paused true while a device is being dragged (don't start routing yet)
 * @returns { routes, usage, ready, whenReady }
 */
export function useWireRoutes(doc, paused) {
  const key = layoutKey(doc);
  // What is held between renders: the routes, the usage they imply, and the
  // starting point the next route works from - which is those routes together
  // with the drawing they were worked out from, built when they arrived. The
  // drawing being edited is deliberately not kept here, so there is nothing to
  // pair the old routes with by mistake.
  const [routed, setRouted] = useState(() => ({ key: null, routes: new Map(), usage: createUsage(), prior: null }));
  // ready: these routes match the drawing. paused: a device is being held.
  // Both are kept here as well as in the render, because a timer that fires
  // between two renders has nothing else to read them from.
  const job = useRef({ worker: null, busy: false, id: 0, waiters: [], timer: null, ready: false, paused: false });
  job.current.paused = paused;
  // Layouts already worked out, oldest first. Undo, redo and putting a device
  // back where it was all return to a layout we have routed before.
  const done = useRef(new Map());
  const remember = (k, v) => {
    const m = done.current;
    m.delete(k);
    m.set(k, v);
    while (m.size > KEEP_LAYOUTS) m.delete(m.keys().next().value);
  };

  // Layout effect: small diagrams finish before the screen paints (no flicker).
  useLayoutEffect(() => {
    const j = job.current;
    if (paused) return;
    // An answer is in. Anyone waiting for it is let go a frame from now, once
    // the drawing has been painted, so say so here too: a wait that looked in
    // the gap between the two found nothing being worked out, and refused an
    // export whose routes were already right there.
    const land = (next) => {
      j.ready = true;
      remember(key, next);
      setRouted({ key, ...next });
    };
    if (routed.key === key) {
      // These routes already match the drawing (the move was undone, or the
      // device went back where it was). Anything still in flight is for a
      // layout we no longer want: drop it, or its late answer would replace
      // these good routes and nothing would ever ask for them again.
      if (j.busy) stopWork(j);
      return;
    }
    // Been here before? An undo, a redo, or a device put back where it was.
    // The answer is the same as last time, so don't work it out again.
    const already = done.current.get(key);
    if (already) {
      if (j.busy) stopWork(j);
      land(already);
      return;
    }
    // Whatever is in flight is for a drawing we have moved on from. Stop it
    // before this job takes its number, including when this one is small
    // enough to work out here: left alone, the worker kept a core busy for an
    // answer nobody would use, and the page went on counting it as working.
    if (j.busy) stopWork(j);
    const id = ++j.id;
    const source = doc;
    // What we have on screen, as a starting point: wires whose turn comes
    // before the first change keep the route they already have, so adding a
    // wire costs one wire rather than the whole drawing.
    const prior = routed.prior;
    const finish = (routes, usage) => {
      if (id !== j.id) return; // a newer request replaced this one
      j.busy = false;
      clearTimeout(j.timer);
      j.timer = null;
      land({ routes, usage, prior: layoutFrom(source, routes) });
    };
    // Small diagrams are worked out right here, before the screen paints, so
    // they never flicker; anything heavier goes to the worker.
    if (doc.wires.length <= 6) {
      const r = routeAll(doc, prior);
      finish(r.routes, r.usage);
      return;
    }
    j.worker ??= startWorker();
    if (!j.worker) {
      const r = routeAll(doc, prior);
      finish(r.routes, r.usage);
      return;
    }
    j.busy = true;
    // Gone quiet: take the work back and do it here. The drawing that gives is
    // right, where the rough paths on screen are not, and a wait with nothing
    // on screen to explain it - an export that never arrives, a drawing that
    // never settles - is worse than the pause this costs.
    const rescue = () => {
      // Not while a device is held: routing the whole drawing here would stop
      // the symbol following the finger, which on a phone reads as the app
      // having frozen. Look again shortly instead - and letting go starts a
      // fresh job anyway, which clears this watch.
      if (j.paused) {
        watch(FIRST_WORD);
        return;
      }
      dropWorker(j);
      const r = routeAll(source, prior);
      finish(r.routes, r.usage);
    };
    const watch = (ms) => {
      clearTimeout(j.timer);
      j.timer = setTimeout(rescue, ms);
    };
    j.worker.onmessage = (e) => {
      if (e.data.id !== id) return;
      if (e.data.routes) finish(e.data.routes, e.data.usage);
      else watch(QUIET); // still going: it has just finished a wire
    };
    j.worker.onerror = rescue;
    j.worker.onmessageerror = rescue;
    j.worker.postMessage({ id, doc, prior });
    watch(FIRST_WORD);
  }, [key, paused, routed.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Going away: stop the worker and let go of anyone still waiting.
  useEffect(
    () => () => {
      const j = job.current;
      dropWorker(j);
      j.waiters.splice(0).forEach((fn) => fn());
    },
    [],
  );

  // Resolve anyone waiting for up-to-date routes (exports).
  useEffect(() => {
    if (routed.key !== key) return;
    const w = job.current.waiters.splice(0);
    if (w.length) requestAnimationFrame(() => w.forEach((fn) => fn()));
  }, [routed, key]);

  // Same starting point as the router gets - the one held above, so neither can
  // be handed the wrong drawing. Worked out here rather than in the worker: it
  // has to be on screen this frame.
  const routes = useMemo(() => (routed.key === key ? routed.routes : interimRoutes(doc, routed.prior)), [routed, doc, key]);

  const ready = routed.key === key;
  job.current.ready = ready;
  /** Resolves true once the routes match the drawing. Gives up after `ms` only
   *  if nothing is being worked out: a big panel can route for minutes, and
   *  refusing it would be worse than the wait. */
  const whenReady = (ms = 20000) => {
    if (ready) return Promise.resolve(true);
    return new Promise((resolve) => {
      let timer = null;
      const waiter = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const giveUpUnlessBusy = () => {
        // Still routing, or an answer already in and not yet handed on: keep
        // waiting. Without the second, an export asked for in that gap was
        // refused with "still working out the wire routes" while the drawing on
        // screen was finished, and no file was written.
        if (job.current.busy || job.current.ready) {
          timer = setTimeout(giveUpUnlessBusy, ms);
          return;
        }
        const list = job.current.waiters;
        const i = list.indexOf(waiter);
        if (i >= 0) list.splice(i, 1);
        resolve(false);
      };
      timer = setTimeout(giveUpUnlessBusy, ms);
      job.current.waiters.push(waiter);
    });
  };
  return { routes, usage: routed.usage, ready, whenReady };
}
