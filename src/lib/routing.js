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
  const job = useRef({ worker: null, busy: false, id: 0, waiters: [] });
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
    if (routed.key === key) {
      // These routes already match the drawing (the move was undone, or the
      // device went back where it was). Anything still in flight is for a
      // layout we no longer want: drop it, or its late answer would replace
      // these good routes and nothing would ever ask for them again.
      if (j.busy) {
        j.id++;
        j.busy = false;
        j.worker?.terminate();
        j.worker = null;
      }
      return;
    }
    // Been here before? An undo, a redo, or a device put back where it was.
    // The answer is the same as last time, so don't work it out again.
    const already = done.current.get(key);
    if (already) {
      if (j.busy) {
        j.id++;
        j.busy = false;
        j.worker?.terminate();
        j.worker = null;
      }
      remember(key, already);
      setRouted({ key, ...already });
      return;
    }
    const id = ++j.id;
    const source = doc;
    // What we have on screen, as a starting point: wires whose turn comes
    // before the first change keep the route they already have, so adding a
    // wire costs one wire rather than the whole drawing.
    const prior = routed.prior;
    const finish = (routes, usage) => {
      if (id !== j.id) return; // a newer request replaced this one
      j.busy = false;
      const next = { routes, usage, prior: layoutFrom(source, routes) };
      remember(key, next);
      setRouted({ key, ...next });
    };
    // Small diagrams are worked out right here, before the screen paints, so
    // they never flicker; anything heavier goes to the worker.
    if (doc.wires.length <= 6) {
      const r = routeAll(doc, prior);
      finish(r.routes, r.usage);
      return;
    }
    if (j.busy && j.worker) {
      j.worker.terminate(); // drop stale work instead of queueing it
      j.worker = null;
    }
    j.worker ??= startWorker();
    if (!j.worker) {
      const r = routeAll(doc, prior);
      finish(r.routes, r.usage);
      return;
    }
    j.busy = true;
    j.worker.onmessage = (e) => e.data.id === id && finish(e.data.routes, e.data.usage);
    j.worker.onerror = () => {
      const r = routeAll(source, prior);
      finish(r.routes, r.usage);
    };
    j.worker.postMessage({ id, doc, prior });
  }, [key, paused, routed.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Going away: stop the worker and let go of anyone still waiting.
  useEffect(
    () => () => {
      const j = job.current;
      j.worker?.terminate();
      j.worker = null;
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
        if (job.current.busy) {
          timer = setTimeout(giveUpUnlessBusy, ms); // still routing: keep waiting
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
