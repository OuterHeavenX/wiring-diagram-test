// Wire routing: finds a tidy path for each wire that steers around devices
// and keeps wires from piling on top of each other.
//
// How it works: for each wire we build a sparse grid from "interesting"
// x and y lines (device edges, the wire's ends, lines next to wires already
// placed) and run a shortest-path search over it. Cost = length + a small
// penalty per bend + penalties for running alongside or crossing earlier
// wires. If no clean path exists we retry with smaller clearances, and as a
// last resort draw a simple elbow.
//
// Wires that are electrically one connection (they share a terminal, or one
// is tied onto another) form a "net". Wires of the same net and the same
// color may run on top of each other and split where they need to, like a
// real bundle, instead of being pushed apart. Different colors never share a
// path, even on one net, because the top wire would hide the other.

import { DEVICE_BY_TYPE } from "../devices/library.jsx";
import {
  aimTie,
  curveControls,
  exitPoint,
  insideBox,
  midpointAlong,
  obstacleBoxes,
  resolveEnd,
  roundedPath,
  sampleCurve,
  segmentHitsBox,
  simplePath,
  simplifyPoints,
  stubPoint,
} from "./geometry.js";

/** Preferred spacing between parallel wires. */
const LANE = 16;
const BEND_COST = 16;

/** Record of wire segments already placed, so later wires can avoid them. */
export function createUsage() {
  return { segs: [] };
}

export function addToUsage(usage, points, net) {
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    if (Math.hypot(q.x - p.x, q.y - p.y) < 0.5) continue;
    usage.segs.push({ p, q, net });
  }
}

const endKey = (end) => ("deviceUid" in end ? `t:${end.deviceUid}:${end.terminalId}` : "wireUid" in end ? `w:${end.wireUid}` : null);

/** Map of wire uid -> net id. Wires of one net are electrically connected. */
export function wireNets(wires) {
  const parent = new Map();
  const find = (k) => {
    let r = k;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r);
    parent.set(k, r);
    return r;
  };
  const join = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const w of wires) {
    find(`w:${w.uid}`);
    for (const e of [w.from, w.to]) {
      const k = endKey(e);
      if (k) join(`w:${w.uid}`, k);
    }
  }
  return new Map(wires.map((w) => [w.uid, find(`w:${w.uid}`)]));
}

/** Map of wire uid -> bundle id: wires that may share a path (same net and color). */
export function wireBundles(wires) {
  const nets = wireNets(wires);
  return new Map(wires.map((w) => [w.uid, `${nets.get(w.uid)}|${w.color}`]));
}

/**
 * Wires in an order where a wire comes after any wire it is tied onto, so the
 * host's route is known first. Ties that loop back are routed as free ends.
 */
export function wireOrder(wires) {
  const byUid = new Map(wires.map((w) => [w.uid, w]));
  const out = [];
  const state = new Map(); // 1 visiting, 2 done
  const visit = (w) => {
    if (state.get(w.uid)) return;
    state.set(w.uid, 1);
    for (const e of [w.from, w.to]) {
      const host = "wireUid" in e ? byUid.get(e.wireUid) : undefined;
      if (host && !state.get(host.uid)) visit(host);
    }
    state.set(w.uid, 2);
    out.push(w);
  };
  for (const w of wires) visit(w);
  return out;
}

/** Penalty for a new segment a-b given the wires already placed. */
function crowdingCost(usage, a, b, net) {
  let cost = 0;
  const horiz = Math.abs(a.y - b.y) < 0.001;
  const vert = Math.abs(a.x - b.x) < 0.001;
  if (!horiz && !vert) return 0;
  const lo = horiz ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
  const hi = horiz ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
  const at = horiz ? a.y : a.x;
  for (const s of usage.segs) {
    if (net !== undefined && s.net === net) continue; // same connection: may share
    const sHoriz = Math.abs(s.p.y - s.q.y) < 0.001;
    const sVert = Math.abs(s.p.x - s.q.x) < 0.001;
    if ((horiz && sHoriz) || (vert && sVert)) {
      // Parallel: penalize overlap, more the closer they run.
      const sAt = horiz ? s.p.y : s.p.x;
      const gap = Math.abs(at - sAt);
      if (gap >= LANE - 3) continue;
      const sLo = horiz ? Math.min(s.p.x, s.q.x) : Math.min(s.p.y, s.q.y);
      const sHi = horiz ? Math.max(s.p.x, s.q.x) : Math.max(s.p.y, s.q.y);
      const overlap = Math.min(hi, sHi) - Math.max(lo, sLo);
      if (overlap <= 0.5) continue;
      cost += gap < 0.5 ? overlap * 14 + 500 : overlap * 4 * (1 - gap / (LANE - 3)) + 60;
    } else if ((horiz && sVert) || (vert && sHoriz)) {
      // Perpendicular: penalize a crossing.
      const sAt = horiz ? s.p.x : s.p.y;
      const sLo = horiz ? Math.min(s.p.y, s.q.y) : Math.min(s.p.x, s.q.x);
      const sHi = horiz ? Math.max(s.p.y, s.q.y) : Math.max(s.p.x, s.q.x);
      if (sAt > lo + 0.5 && sAt < hi - 0.5 && at > sLo + 0.5 && at < sHi - 0.5) cost += 160;
    } else {
      const side = (o, d, p) => (d.x - o.x) * (p.y - o.y) - (d.y - o.y) * (p.x - o.x);
      if (side(a, b, s.p) * side(a, b, s.q) < -0.01 && side(s.p, s.q, a) * side(s.p, s.q, b) < -0.01) cost += 160;
    }
  }
  return cost;
}

/** Binary min-heap of node ids keyed by cost. */
function createHeap() {
  const keys = [];
  const vals = [];
  return {
    get size() {
      return keys.length;
    },
    push(key, val) {
      keys.push(key);
      vals.push(val);
      let i = keys.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (keys[p] <= keys[i]) break;
        [keys[p], keys[i]] = [keys[i], keys[p]];
        [vals[p], vals[i]] = [vals[i], vals[p]];
        i = p;
      }
    },
    pop() {
      const top = vals[0];
      const k = keys.pop();
      const v = vals.pop();
      if (keys.length > 0) {
        keys[0] = k;
        vals[0] = v;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < keys.length && keys[l] < keys[m]) m = l;
          if (r < keys.length && keys[r] < keys[m]) m = r;
          if (m === i) break;
          [keys[m], keys[i]] = [keys[i], keys[m]];
          [vals[m], vals[i]] = [vals[i], vals[m]];
          i = m;
        }
      }
      return top;
    },
  };
}

/**
 * Shortest orthogonal path from `start` to `goal` avoiding `boxes`.
 * Returns the list of corner points, or null if there is none.
 */
function gridRoute(start, goal, boxes, usage, net) {
  const xs = new Set([start.x, goal.x, (start.x + goal.x) / 2]);
  const ys = new Set([start.y, goal.y, (start.y + goal.y) / 2]);
  for (const b of boxes) {
    xs.add(b.left).add(b.right).add(b.left - LANE).add(b.right + LANE);
    ys.add(b.top).add(b.bottom).add(b.top - LANE).add(b.bottom + LANE);
  }
  const area = {
    left: Math.min(start.x, goal.x, ...boxes.map((b) => b.left)) - 140,
    right: Math.max(start.x, goal.x, ...boxes.map((b) => b.right)) + 140,
    top: Math.min(start.y, goal.y, ...boxes.map((b) => b.top)) - 140,
    bottom: Math.max(start.y, goal.y, ...boxes.map((b) => b.bottom)) + 140,
  };
  const nearby = {
    segs: usage.segs.filter(
      (s) =>
        Math.max(s.p.x, s.q.x) > area.left &&
        Math.min(s.p.x, s.q.x) < area.right &&
        Math.max(s.p.y, s.q.y) > area.top &&
        Math.min(s.p.y, s.q.y) < area.bottom,
    ),
  };
  // Lanes next to existing wires, so new wires can run beside them.
  for (const s of nearby.segs) {
    if (Math.abs(s.p.y - s.q.y) < 0.001) for (const k of [1, 2, 3]) ys.add(s.p.y - LANE * k).add(s.p.y + LANE * k);
    else if (Math.abs(s.p.x - s.q.x) < 0.001) for (const k of [1, 2, 3]) xs.add(s.p.x - LANE * k).add(s.p.x + LANE * k);
  }
  // Sort, and add midlines in big gaps (unless the grid is already dense).
  const lines = (set) => {
    const sorted = [...set].sort((a, b) => a - b);
    if (sorted.length > 70) return sorted;
    const out = [...sorted];
    for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] > 64) out.push((sorted[i - 1] + sorted[i]) / 2);
    return out.sort((a, b) => a - b);
  };
  const X = lines(xs);
  const Y = lines(ys);
  const W = X.length;
  const H = Y.length;
  const sx = X.indexOf(start.x);
  const sy = Y.indexOf(start.y);
  const gx = X.indexOf(goal.x);
  const gy = Y.indexOf(goal.y);
  if (sx < 0 || sy < 0 || gx < 0 || gy < 0) return null;

  // Cache which grid points are free (0 = unknown, 1 = free, 2 = inside a box).
  const freeCache = new Uint8Array(W * H);
  const open = (ix, iy) => {
    const k = iy * W + ix;
    if (!freeCache[k]) freeCache[k] = boxes.some((b) => insideBox({ x: X[ix], y: Y[iy] }, b, 0.5)) ? 2 : 1;
    return freeCache[k] === 1;
  };
  if (!open(sx, sy) || !open(gx, gy)) return null;

  // Node = (grid x, grid y, arrival direction: 0 none, 1 horizontal, 2 vertical).
  const N = W * H * 3;
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const id = (ix, iy, dir) => (iy * W + ix) * 3 + dir;
  const heap = createHeap();
  const startId = id(sx, sy, 0);
  dist[startId] = 0;
  heap.push(0, startId);

  let found = -1;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (done[cur]) continue;
    done[cur] = 1;
    const dir = cur % 3;
    const cell = Math.floor(cur / 3);
    const ix = cell % W;
    const iy = Math.floor(cell / W);
    if (ix === gx && iy === gy) {
      found = cur;
      break;
    }
    const here = { x: X[ix], y: Y[iy] };
    for (const [nx, ny, ndir] of [
      [ix - 1, iy, 1],
      [ix + 1, iy, 1],
      [ix, iy - 1, 2],
      [ix, iy + 1, 2],
    ]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || !open(nx, ny)) continue;
      const there = { x: X[nx], y: Y[ny] };
      const step = Math.hypot(there.x - here.x, there.y - here.y);
      let blocked = false;
      let hug = 0;
      for (const b of boxes) {
        if (segmentHitsBox(here, there, b)) {
          blocked = true;
          break;
        }
        // Slight penalty for running right along a box edge.
        if (ndir === 1 && (Math.abs(here.y - b.top) < 0.01 || Math.abs(here.y - b.bottom) < 0.01)) {
          if (Math.max(Math.min(here.x, there.x), b.left) < Math.min(Math.max(here.x, there.x), b.right)) hug += step * 0.1;
        } else if (ndir === 2 && (Math.abs(here.x - b.left) < 0.01 || Math.abs(here.x - b.right) < 0.01)) {
          if (Math.max(Math.min(here.y, there.y), b.top) < Math.min(Math.max(here.y, there.y), b.bottom)) hug += step * 0.1;
        }
      }
      if (blocked) continue;
      const bend = dir !== 0 && dir !== ndir ? BEND_COST : 0;
      const cost = dist[cur] + step + bend + hug + crowdingCost(nearby, here, there, net);
      const next = id(nx, ny, ndir);
      if (cost < dist[next]) {
        dist[next] = cost;
        prev[next] = cur;
        heap.push(cost, next);
      }
    }
  }
  if (found < 0) return null;
  const path = [];
  for (let n = found; n >= 0; n = prev[n]) {
    const cell = Math.floor(n / 3);
    path.push({ x: X[cell % W], y: Y[Math.floor(cell / W)] });
  }
  return path.reverse();
}

/** Corner radius for each route style. */
function pathFor(points, route, clearance) {
  if (route === "straight") return roundedPath(points, 0);
  return roundedPath(points, Math.min(route === "curve" ? 40 : 30, clearance + 6));
}

/**
 * Routes one wire. Returns
 *   { d, points, labelPoint, a, b, stubA, stubB }
 * where a/b are the terminal points and stubA/stubB where the wire meets the
 * device edge. Returns null if an end can't be found (device deleted).
 */
export function routeWire(from, to, devices, route, usage, net, routes) {
  const A0 = resolveEnd(from, devices, routes);
  const B0 = resolveEnd(to, devices, routes);
  if (!A0 || !B0) return null;
  const A = aimTie(A0, B0);
  const B = aimTie(B0, A0);
  const result = (d, points, stubA, stubB) => ({ d, points, labelPoint: midpointAlong(points), a: A.point, b: B.point, stubA, stubB });

  if (route === "curve") {
    // Use a smooth curve if it doesn't run through any device.
    const [c1, c2] = curveControls(A.point, A.dir, B.point, B.dir);
    const pts = sampleCurve(A.point, c1, c2, B.point);
    const boxes = obstacleBoxes(devices, 0);
    const clear = pts.every(
      (p) => !boxes.some((b) => insideBox(p, b, b.uid === A.deviceUid || b.uid === B.deviceUid ? 0 : -12)),
    );
    if (clear) return result(simplePath(A.point, B.point, "curve", A.dir, B.dir).d, pts, A.point, B.point);
  }

  for (const clearance of [36, 24, 14, 7, 3]) {
    const boxes = obstacleBoxes(devices, clearance);
    const start = exitPoint(A, devices, clearance);
    const goal = exitPoint(B, devices, clearance);
    const window = {
      left: Math.min(start.x, goal.x) - 180,
      right: Math.max(start.x, goal.x) + 180,
      top: Math.min(start.y, goal.y) - 180,
      bottom: Math.max(start.y, goal.y) + 180,
    };
    // Try with only nearby devices first (faster), then with all of them.
    const near = boxes.filter(
      (b) =>
        b.uid === A.deviceUid ||
        b.uid === B.deviceUid ||
        (b.left < window.right && b.right > window.left && b.top < window.bottom && b.bottom > window.top),
    );
    for (const set of near.length === boxes.length ? [boxes] : [near, boxes]) {
      const corners = gridRoute(start, goal, set, usage, net);
      if (!corners) continue;
      const points = simplifyPoints([A.point, ...corners, B.point]);
      // Final check against every device; the first/last leg may cross its own device.
      let hits = false;
      for (let i = 1; i < points.length && !hits; i++) {
        for (const b of boxes) {
          if (i === 1 && (b.uid === A.deviceUid || b.passThrough)) continue;
          if (i === points.length - 1 && (b.uid === B.deviceUid || b.passThrough)) continue;
          if (segmentHitsBox(points[i - 1], points[i], b)) {
            hits = true;
            break;
          }
        }
      }
      if (hits) continue;
      return result(pathFor(points, route, clearance), points, stubPoint(A, devices), stubPoint(B, devices));
    }
  }

  const fallback = simplePath(A.point, B.point, route, A.dir, B.dir);
  return result(fallback.d, fallback.points, A.point, B.point);
}

/** Quick route with no avoidance, used for wires on a device being dragged. */
export function quickRoute(from, to, devices, route, routes) {
  const A0 = resolveEnd(from, devices, routes);
  const B0 = resolveEnd(to, devices, routes);
  if (!A0 || !B0) return null;
  const A = aimTie(A0, B0);
  const B = aimTie(B0, A0);
  const stubA = stubPoint(A, devices);
  const stubB = stubPoint(B, devices);
  if (route !== "elbow") {
    const s = simplePath(A.point, B.point, route, A.dir, B.dir);
    return { d: s.d, points: s.points, labelPoint: midpointAlong(s.points), a: A.point, b: B.point, stubA, stubB };
  }
  // Leave each terminal the way it faces, out past the device edge, so the
  // wire never runs hidden behind the device it starts from.
  const ea = exitPoint(A, devices, 4);
  const eb = exitPoint(B, devices, 4);
  const vertical = (end) => !!end.dir && end.dir.y !== 0;
  const mid = [];
  if (vertical(A) && vertical(B)) {
    const my = (ea.y + eb.y) / 2;
    mid.push({ x: ea.x, y: my }, { x: eb.x, y: my });
  } else if (!vertical(A) && !vertical(B) && A.dir && B.dir) {
    const mx = (ea.x + eb.x) / 2;
    mid.push({ x: mx, y: ea.y }, { x: mx, y: eb.y });
  } else if (vertical(A) || (!A.dir && B.dir && !vertical(B))) {
    mid.push({ x: ea.x, y: eb.y });
  } else {
    mid.push({ x: eb.x, y: ea.y });
  }
  const points = simplifyPoints([A.point, ea, ...mid, eb, B.point]);
  return { d: roundedPath(points, 16), points, labelPoint: midpointAlong(points), a: A.point, b: B.point, stubA, stubB };
}

/** Routes every wire in order. Returns { routes: Map(uid -> route), usage }. */
export function routeAll(doc) {
  const usage = createUsage();
  const routes = new Map();
  const bundles = wireBundles(doc.wires);
  for (const w of wireOrder(doc.wires)) {
    const net = bundles.get(w.uid);
    const r = routeWire(w.from, w.to, doc.devices, w.route, usage, net, routes);
    if (r) {
      routes.set(w.uid, r);
      addToUsage(usage, r.points, net);
    }
  }
  return { routes, usage };
}

/**
 * A string that changes only when something that affects routing changes
 * (not labels), so routes are recomputed only when needed. Color counts:
 * only same-colored wires may share a path.
 */
export function layoutKey(doc) {
  let k = "";
  for (const d of doc.devices) {
    if (!DEVICE_BY_TYPE.has(d.type)) continue;
    k += `${d.uid},${d.type},${d.x},${d.y},${d.rotation},${d.scale};`;
  }
  k += "|";
  for (const w of doc.wires) {
    const e = (end) => ("deviceUid" in end ? `${end.deviceUid}:${end.terminalId}` : "wireUid" in end ? `${end.wireUid}@${end.x}:${end.y}` : `${end.x}:${end.y}`);
    k += `${w.uid},${e(w.from)},${e(w.to)},${w.route},${w.color};`;
  }
  return k;
}

/**
 * Junction dots: points where wires of one net branch (three or more
 * directions of wire meet), plus every point where a wire is tied onto
 * another. Terminals already show a dot, so they're left out.
 * Returns [{ x, y, color }].
 */
export function junctionPoints(wires, routes) {
  const nets = wireBundles(wires);
  const byNet = new Map();
  const terminals = new Set();
  const key = (p) => `${Math.round(p.x * 2)}:${Math.round(p.y * 2)}`;
  for (const w of wires) {
    const r = routes.get(w.uid);
    if (!r) continue;
    const net = nets.get(w.uid);
    if (!byNet.has(net)) byNet.set(net, { segs: [], color: w.color, ties: [] });
    const entry = byNet.get(net);
    for (let i = 1; i < r.points.length; i++) {
      const p = r.points[i - 1];
      const q = r.points[i];
      if (Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01) entry.segs.push({ p, q, color: w.color });
    }
    if ("deviceUid" in w.from) terminals.add(key(r.a));
    if ("deviceUid" in w.to) terminals.add(key(r.b));
    if ("wireUid" in w.from) entry.ties.push({ ...r.a, color: w.color });
    if ("wireUid" in w.to) entry.ties.push({ ...r.b, color: w.color });
  }
  const out = [];
  const seen = new Set();
  const add = (p, color) => {
    const k = key(p);
    if (seen.has(k) || terminals.has(k)) return;
    seen.add(k);
    out.push({ x: p.x, y: p.y, color });
  };
  for (const { segs, color, ties } of byNet.values()) {
    for (const t of ties) add(t, t.color);
    if (segs.length < 3) continue;
    const near = (a, b) => Math.abs(a - b) < 0.5;
    for (const s of segs) {
      for (const v of [s.p, s.q]) {
        // Directions of this net's wire leaving v: 1 left, 2 right, 4 up, 8 down.
        let dirs = 0;
        for (const o of segs) {
          if (near(o.p.y, o.q.y) && near(o.p.y, v.y)) {
            const lo = Math.min(o.p.x, o.q.x);
            const hi = Math.max(o.p.x, o.q.x);
            if (lo < v.x - 0.5 && hi > v.x - 0.5) dirs |= 1;
            if (hi > v.x + 0.5 && lo < v.x + 0.5) dirs |= 2;
          } else if (near(o.p.x, o.q.x) && near(o.p.x, v.x)) {
            const lo = Math.min(o.p.y, o.q.y);
            const hi = Math.max(o.p.y, o.q.y);
            if (lo < v.y - 0.5 && hi > v.y - 0.5) dirs |= 4;
            if (hi > v.y + 0.5 && lo < v.y + 0.5) dirs |= 8;
          }
        }
        const count = (dirs & 1) + ((dirs >> 1) & 1) + ((dirs >> 2) & 1) + ((dirs >> 3) & 1);
        if (count >= 3) add(v, s.color);
      }
    }
  }
  return out;
}
