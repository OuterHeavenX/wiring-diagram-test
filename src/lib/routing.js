// Keeps wire routes up to date without blocking the screen.
//
// Full routing runs in a background worker. Until its answer arrives, wires
// whose devices haven't moved keep their previous route and the rest get a
// quick simple path, so the canvas always shows something sensible.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import WORKER_CODE from "virtual:route-worker";
import { createUsage, layoutKey, quickRoute, routeAll, routeWork, wireOrder } from "./router.js";

/** How many routed layouts to keep, so an undo or a device put back is instant. */
const KEEP_LAYOUTS = 8;

const sameEnd = (a, b) =>
  "deviceUid" in a
    ? "deviceUid" in b && a.deviceUid === b.deviceUid && a.terminalId === b.terminalId
    : !("deviceUid" in b) && a.wireUid === b.wireUid && a.x === b.x && a.y === b.y;

const sameSpot = (a, b) => a && b && a.type === b.type && a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.scale === b.scale;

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
  const [routed, setRouted] = useState(() => ({ key: null, routes: new Map(), usage: createUsage(), source: { devices: [], wires: [] } }));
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
    const prior = routed.key ? { devices: routed.source.devices, wires: routed.source.wires, routes: routed.routes } : null;
    const finish = (routes, usage) => {
      if (id !== j.id) return; // a newer request replaced this one
      j.busy = false;
      remember(key, { routes, usage, source });
      setRouted({ key, routes, usage, source });
    };
    // Small diagrams, and small changes to big ones, are worked out right here
    // to avoid flicker; anything heavier goes to the worker.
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

  const routes = useMemo(() => {
    if (routed.key === key) return routed.routes;
    const before = new Map(routed.source.devices.map((d) => [d.uid, d]));
    const now = new Map(doc.devices.map((d) => [d.uid, d]));
    const oldWires = new Map(routed.source.wires.map((w) => [w.uid, w]));
    const map = new Map();
    const redrawn = new Set();
    // A tied end moves with its host wire; a terminal end with its device.
    const still = (end) =>
      "wireUid" in end ? !redrawn.has(end.wireUid) : !("deviceUid" in end) || sameSpot(before.get(end.deviceUid), now.get(end.deviceUid));
    for (const w of wireOrder(doc.wires)) {
      const prev = routed.routes.get(w.uid);
      const old = oldWires.get(w.uid);
      if (prev && old && old.route === w.route && sameEnd(old.from, w.from) && sameEnd(old.to, w.to) && still(w.from) && still(w.to)) {
        map.set(w.uid, prev);
      } else {
        redrawn.add(w.uid);
        const q = quickRoute(w.from, w.to, doc.devices, w.route, map);
        if (q) map.set(w.uid, q);
      }
    }
    return map;
  }, [routed, doc, key]);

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
