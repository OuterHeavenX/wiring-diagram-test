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
/**
 * Closest two lines of the search grid may be. Anything finer is a step no
 * printed drawing can show, so the two lines are treated as one.
 */
const MIN_GRID_GAP = 1;
const BEND_COST = 16;
/**
 * What one crossing costs. Charged where a wire runs straight through a point
 * another connection's wire runs straight through the other way: see
 * `nodeCrossing` below for the crossings that land on a grid line, and
 * `crowdingCost` for the ones that land between two of them.
 */
const CROSS_COST = 160;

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
  // Name each connection after the first wire on it. The union-find's own root
  // moves about as wires come and go; this name changes only when the
  // connection really does, which is what lets routes be reused.
  const name = new Map();
  for (const w of wires) {
    const root = nets.get(w.uid);
    if (!name.has(root)) name.set(root, w.uid);
  }
  return new Map(wires.map((w) => [w.uid, `${name.get(nets.get(w.uid))}|${w.color}`]));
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

/**
 * How much room a wire tries to leave around a device, widest first: each rung
 * is tried in turn until one gets the wire through. Exported so that a check
 * can ask what the first rung is instead of repeating the number.
 */
export const CLEARANCES = [36, 24, 14, 7, 3];

/** How wide a bucket is, before a spread-out drawing stretches it. */
const BUCKET = 64;
/** Most buckets along one side, so a sprawling drawing can't blow up memory. */
const BUCKETS_MAX = 128;

/**
 * A coarse bucket grid over things that have an extent (wire segments, device
 * boxes), so the search can ask "what is near here?" instead of walking the
 * whole drawing for every step it considers.
 *
 * Anything outside a query's reach adds nothing to the cost and cannot block a
 * step, so the answers are the same as looking at everything -- and because
 * hits come back in the order the items were placed, the arithmetic is too.
 * Exported so the checks can hold it to the whole-list scan it replaced.
 *
 * Both the extents put in and the rectangles asked about must give their lowest
 * corner first, as indexBoxes already requires: a rectangle handed over the
 * other way round is empty, and this answers for the empty one.
 */
export function bucketIndex(n, extentAt) {
  const ext = new Float64Array(n * 4);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const e = extentAt(i);
    ext[i * 4] = e[0];
    ext[i * 4 + 1] = e[1];
    ext[i * 4 + 2] = e[2];
    ext[i * 4 + 3] = e[3];
    if (e[0] < minX) minX = e[0];
    if (e[1] < minY) minY = e[1];
    if (e[2] > maxX) maxX = e[2];
    if (e[3] > maxY) maxY = e[3];
  }
  // Buckets are a lane or so across, but grow if the drawing is spread out, so
  // the grid stays a sensible size however far apart the devices are. A corrupt
  // saved file can be so spread out that its width is no longer a number; that
  // collapses to a single bucket, which is just the whole-list scan this
  // replaced, so such a drawing still routes instead of failing.
  const spanX = Number.isFinite(maxX - minX) ? maxX - minX : 0;
  const spanY = Number.isFinite(maxY - minY) ? maxY - minY : 0;
  const size = n > 0 ? Math.max(BUCKET, spanX / BUCKETS_MAX, spanY / BUCKETS_MAX) : BUCKET;
  const cols = n > 0 ? Math.max(1, Math.floor(spanX / size) + 1) : 1;
  const rows = n > 0 ? Math.max(1, Math.floor(spanY / size) + 1) : 1;
  const cells = new Array(cols * rows);
  // Which bucket a coordinate belongs to. Spelt out rather than clamped with
  // Math.min/Math.max so that it always answers with a bucket that exists: a
  // drawing wide enough to overflow has an edge at infinity, and infinity less
  // infinity is not a number, which no amount of clamping would rescue. Every
  // comparison below is false for that, which leaves it in the first bucket.
  const cell = (v, lo, last) => {
    const c = Math.floor((v - lo) / size);
    return c >= last ? last : c >= 0 ? c : 0;
  };
  // A corrupt saved file can carry a coordinate that isn't a number. It
  // compares false against everything, so the whole-list scan this index
  // replaced counted such an item as near whatever it was asked about, and
  // counted everything as near such a question. The index has to go on saying
  // that, or it answers a different question from its own filter below. The
  // upper halves are what do that work: an edge that isn't a number reaches to
  // the last bucket instead of stopping short. The lower two only spell out
  // what `cell` already answers for such a value, and are kept beside them so
  // that the pair for each axis reads as one rule. Note it is each edge on its
  // own: a span with one bad side still starts, or stops, where its good side
  // says - only a span bad at both ends covers every bucket.
  const loX = (x) => (x === x ? cell(x, minX, cols - 1) : 0);
  const hiX = (x) => (x === x ? cell(x, minX, cols - 1) : cols - 1);
  const loY = (y) => (y === y ? cell(y, minY, rows - 1) : 0);
  const hiY = (y) => (y === y ? cell(y, minY, rows - 1) : rows - 1);
  for (let i = 0; i < n; i++) {
    const x0 = loX(ext[i * 4]);
    const y0 = loY(ext[i * 4 + 1]);
    const x1 = hiX(ext[i * 4 + 2]);
    const y1 = hiY(ext[i * 4 + 3]);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = y * cols + x;
        (cells[k] ??= []).push(i);
      }
    }
  }
  // Scratch space, reused by every query: hits are gathered, de-duplicated by
  // stamp, then insertion-sorted back into placement order. One buffer per
  // index, so finish reading `hits` before asking the same index again.
  const hits = new Int32Array(n);
  const stamp = new Int32Array(n);
  let round = 0;
  return {
    hits,
    /** Fills `hits` with the items touching this rectangle; returns how many. */
    near(x0, y0, x1, y1) {
      if (n === 0) return 0;
      round++;
      let count = 0;
      const ax = loX(x0);
      const ay = loY(y0);
      const bx = hiX(x1);
      const by = hiY(y1);
      for (let y = ay; y <= by; y++) {
        for (let x = ax; x <= bx; x++) {
          const list = cells[y * cols + x];
          if (!list) continue;
          for (let j = 0; j < list.length; j++) {
            const i = list[j];
            if (stamp[i] === round) continue;
            stamp[i] = round;
            if (ext[i * 4] > x1 || ext[i * 4 + 2] < x0 || ext[i * 4 + 1] > y1 || ext[i * 4 + 3] < y0) continue;
            let k = count++;
            while (k > 0 && hits[k - 1] > i) {
              hits[k] = hits[k - 1];
              k--;
            }
            hits[k] = i;
          }
        }
      }
      return count;
    },
  };
}

/** Index of the wire segments already placed, for crowdingCost. */
function indexSegs(segs) {
  const ix = bucketIndex(segs.length, (i) => {
    const s = segs[i];
    return [Math.min(s.p.x, s.q.x), Math.min(s.p.y, s.q.y), Math.max(s.p.x, s.q.x), Math.max(s.p.y, s.q.y)];
  });
  ix.segs = segs;
  return ix;
}

/** Index of device boxes, for the blocked / hugging tests. */
function indexBoxes(boxes) {
  // Normalised like the segments above. A device with a negative scale has a
  // box whose left edge is to the right of its right edge, and an inside-out
  // box spans no buckets at all, which would hide it from the search.
  return bucketIndex(boxes.length, (i) => {
    const b = boxes[i];
    return [Math.min(b.left, b.right), Math.min(b.top, b.bottom), Math.max(b.left, b.right), Math.max(b.top, b.bottom)];
  });
}

/** Penalty for a new segment a-b given the wires already placed. */
function crowdingCost(index, a, b, net) {
  let cost = 0;
  const horiz = Math.abs(a.y - b.y) < 0.001;
  const vert = Math.abs(a.x - b.x) < 0.001;
  if (!horiz && !vert) return 0;
  const lo = horiz ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
  const hi = horiz ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
  const at = horiz ? a.y : a.x;
  // Only segments within a lane's width of this step can cost anything: look
  // at those instead of every segment on the drawing.
  const segs = index.segs;
  const count = horiz
    ? index.near(Math.min(a.x, b.x) - LANE, a.y - LANE, Math.max(a.x, b.x) + LANE, a.y + LANE)
    : index.near(a.x - LANE, Math.min(a.y, b.y) - LANE, a.x + LANE, Math.max(a.y, b.y) + LANE);
  for (let h = 0; h < count; h++) {
    const s = segs[index.hits[h]];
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
      // Strictly inside this step, so it is not on a grid line: those are
      // charged by nodeCrossing in gridRoute, which can tell a wire carrying
      // on through a point from one turning at it.
      if (sAt > lo + 0.5 && sAt < hi - 0.5 && at > sLo + 0.5 && at < sHi - 0.5) cost += CROSS_COST;
    } else {
      const side = (o, d, p) => (d.x - o.x) * (p.y - o.y) - (d.y - o.y) * (p.x - o.x);
      if (side(a, b, s.p) * side(a, b, s.q) < -0.01 && side(s.p, s.q, a) * side(s.p, s.q, b) < -0.01) cost += CROSS_COST;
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
        const tk = keys[p];
        keys[p] = keys[i];
        keys[i] = tk;
        const tv = vals[p];
        vals[p] = vals[i];
        vals[i] = tv;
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
          const tk = keys[m];
          keys[m] = keys[i];
          keys[i] = tk;
          const tv = vals[m];
          vals[m] = vals[i];
          vals[i] = tv;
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
  let bl = Math.min(start.x, goal.x);
  let br = Math.max(start.x, goal.x);
  let bt = Math.min(start.y, goal.y);
  let bb = Math.max(start.y, goal.y);
  for (const b of boxes) {
    if (b.left < bl) bl = b.left;
    if (b.right > br) br = b.right;
    if (b.top < bt) bt = b.top;
    if (b.bottom > bb) bb = b.bottom;
  }
  const area = { left: bl - 140, right: br + 140, top: bt - 140, bottom: bb + 140 };
  const nearby = {
    segs: usage.segs.filter(
      (s) =>
        Math.max(s.p.x, s.q.x) > area.left &&
        Math.min(s.p.x, s.q.x) < area.right &&
        Math.max(s.p.y, s.q.y) > area.top &&
        Math.min(s.p.y, s.q.y) < area.bottom,
    ),
  };
  // Wires of the same connection may share a path, so they never cost anything:
  // leave them out of the index instead of looking at them and skipping them.
  const others = net === undefined ? nearby.segs : nearby.segs.filter((s) => s.net !== net);
  const segIndex = indexSegs(others);
  const boxIndex = indexBoxes(boxes);
  // Lanes next to existing wires, so new wires can run beside them.
  for (const s of nearby.segs) {
    if (Math.abs(s.p.y - s.q.y) < 0.001) for (const k of [1, 2, 3]) ys.add(s.p.y - LANE * k).add(s.p.y + LANE * k);
    else if (Math.abs(s.p.x - s.q.x) < 0.001) for (const k of [1, 2, 3]) xs.add(s.p.x - LANE * k).add(s.p.x + LANE * k);
  }
  // Sort, drop lines too close together to tell apart, and add midlines in big
  // gaps (unless the grid is already dense). `ends` are the wire's own two
  // ends, which have to stay whatever else goes: the search looks them up by
  // value below and gives up if either has no line of its own.
  const lines = (set, ends) => {
    const sorted = [...set].sort((a, b) => a - b);
    // Two lines less than a pixel apart are the same line on paper, and
    // keeping both lets a wire sidestep another wire by a distance nobody can
    // see -- which it will do, to dodge the price of crossing it. One of the
    // pair goes; an end of the wire is the one that stays.
    const kept = [];
    for (const v of sorted) {
      const last = kept.length > 0 ? kept[kept.length - 1] : -Infinity;
      // Written the long way round so that a coordinate that isn't a number -
      // which a corrupt saved file can carry - is kept, as it was before: it
      // compares false against everything, this one included.
      const crowded = v - last < MIN_GRID_GAP;
      if (!crowded) kept.push(v);
      else if (!ends.includes(last)) {
        if (ends.includes(v)) kept[kept.length - 1] = v;
      } else if (ends.includes(v)) kept.push(v);
    }
    if (kept.length > 70) return kept;
    const out = [...kept];
    for (let i = 1; i < kept.length; i++) if (kept[i] - kept[i - 1] > 64) out.push((kept[i - 1] + kept[i]) / 2);
    return out.sort((a, b) => a - b);
  };
  const X = lines(xs, [start.x, goal.x]);
  const Y = lines(ys, [start.y, goal.y]);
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
    if (!freeCache[k]) {
      const p = { x: X[ix], y: Y[iy] };
      let inside = false;
      const n = boxIndex.near(p.x, p.y, p.x, p.y);
      for (let h = 0; h < n && !inside; h++) inside = insideBox(p, boxes[boxIndex.hits[h]], 0.5);
      freeCache[k] = inside ? 2 : 1;
    }
    return freeCache[k] === 1;
  };
  if (!open(sx, sy) || !open(gx, gy)) return null;

  // Node = (grid x, grid y, arrival direction: 0 none, 1 horizontal, 2 vertical).
  const N = W * H * 3;
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const id = (ix, iy, dir) => (iy * W + ix) * 3 + dir;
  // What a single step between two neighbouring grid points costs. The same
  // step is considered from both ends and from three arrival directions, and
  // the answer is the same every time, so work it out once and keep it.
  // The hugging and crowding parts are kept apart so they can be added in the
  // same order as before, which keeps the routes identical to the last bit.
  const stepState = [new Uint8Array(W * H), new Uint8Array(W * H)]; // 0 unknown, 1 known, 2 blocked
  const stepParts = [new Float64Array(W * H * 2), new Float64Array(W * H * 2)];
  const workOutStep = (ix, iy, nx, ny, ndir) => {
    const which = ndir === 1 ? 0 : 1;
    const slot = ndir === 1 ? iy * W + (nx < ix ? nx : ix) : (ny < iy ? ny : iy) * W + ix;
    const state = stepState[which];
    if (state[slot] !== 0) return slot;
    const here = { x: X[ix], y: Y[iy] };
    const there = { x: X[nx], y: Y[ny] };
    // Steps always run along a grid line, so the length is one difference.
    const step = ndir === 1 ? Math.abs(there.x - here.x) : Math.abs(there.y - here.y);
    let hug = 0;
    const bn = boxIndex.near(
      Math.min(here.x, there.x) - 1,
      Math.min(here.y, there.y) - 1,
      Math.max(here.x, there.x) + 1,
      Math.max(here.y, there.y) + 1,
    );
    for (let h = 0; h < bn; h++) {
      const b = boxes[boxIndex.hits[h]];
      if (segmentHitsBox(here, there, b)) {
        state[slot] = 2;
        return slot;
      }
      // Slight penalty for running right along a box edge.
      if (ndir === 1 && (Math.abs(here.y - b.top) < 0.01 || Math.abs(here.y - b.bottom) < 0.01)) {
        if (Math.max(Math.min(here.x, there.x), b.left) < Math.min(Math.max(here.x, there.x), b.right)) hug += step * 0.1;
      } else if (ndir === 2 && (Math.abs(here.x - b.left) < 0.01 || Math.abs(here.x - b.right) < 0.01)) {
        if (Math.max(Math.min(here.y, there.y), b.top) < Math.min(Math.max(here.y, there.y), b.bottom)) hug += step * 0.1;
      }
    }
    stepParts[which][slot * 2] = hug;
    stepParts[which][slot * 2 + 1] = crowdingCost(segIndex, here, there, net);
    state[slot] = 1;
    return slot;
  };
  // Does this grid point sit in the middle of another connection's wire,
  // crossways to the way we would be travelling? A wire that carries straight
  // on through such a point crosses that wire; a wire that turns there only
  // touches it, which reads fine on paper and costs nothing.
  //
  // This cannot live in workOutStep: that answers per step, and the same step
  // is walked from both ends and from every arrival direction, so it cannot
  // tell carrying on from turning. Hence a cache of its own, a byte per grid
  // point: 0 not worked out yet, else bit 1 set, plus bit 2 for a wire running
  // up and down through here and bit 4 for one running across. Both answers
  // come out of the same question, so they are worked out together and a point
  // is only ever looked at once.
  const crossFlags = new Uint8Array(W * H);
  const nodeCrossing = (ix, iy, ndir) => {
    const k = iy * W + ix;
    let flags = crossFlags[k];
    if (flags === 0) {
      flags = 1;
      const px = X[ix];
      const py = Y[iy];
      // Only a wire running exactly along this grid line is crossed at this
      // point: a wire a hair off it is between two lines, which is where
      // crowdingCost already charges. Asking for a little more than that and
      // then insisting on the line keeps the two charges off each other's
      // ground, so no crossing is paid for twice. The handful of wires that
      // land inside half a pixel of a line, too near for crowdingCost's own
      // half-pixel margin, go on costing nothing, as they did before.
      const n = segIndex.near(px - 0.5, py - 0.5, px + 0.5, py + 0.5);
      for (let h = 0; h < n; h++) {
        const s = segIndex.segs[segIndex.hits[h]];
        if (Math.abs(s.p.x - s.q.x) < 0.001) {
          if (Math.abs(s.p.x - px) > 0.001) continue;
          if (py > Math.min(s.p.y, s.q.y) + 0.5 && py < Math.max(s.p.y, s.q.y) - 0.5) flags |= 2;
        } else if (Math.abs(s.p.y - s.q.y) < 0.001) {
          if (Math.abs(s.p.y - py) > 0.001) continue;
          if (px > Math.min(s.p.x, s.q.x) + 0.5 && px < Math.max(s.p.x, s.q.x) - 0.5) flags |= 4;
        }
      }
      crossFlags[k] = flags;
    }
    return (flags & (ndir === 1 ? 2 : 4)) !== 0;
  };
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
    for (let side = 0; side < 4; side++) {
      const ndir = side < 2 ? 1 : 2;
      const nx = side === 0 ? ix - 1 : side === 1 ? ix + 1 : ix;
      const ny = side === 2 ? iy - 1 : side === 3 ? iy + 1 : iy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || !open(nx, ny)) continue;
      const which = ndir === 1 ? 0 : 1;
      const slot = workOutStep(ix, iy, nx, ny, ndir);
      if (stepState[which][slot] === 2) continue; // a device is in the way
      const step = ndir === 1 ? Math.abs(X[nx] - X[ix]) : Math.abs(Y[ny] - Y[iy]);
      const bend = dir !== 0 && dir !== ndir ? BEND_COST : 0;
      // Carrying on the same way through this point, rather than turning at it
      // or setting off from it, is what makes a crossing here a crossing.
      // Charged on the point we are leaving, so each one is paid for once: the
      // point we arrive at is charged by the step that leaves it, and the two
      // ends of the whole wire are never travelled through at all.
      const cross = dir === ndir && nodeCrossing(ix, iy, ndir) ? CROSS_COST : 0;
      // Added in this order on purpose: it matches what the search used to do.
      let cost = dist[cur] + step;
      cost += bend;
      cost += stepParts[which][slot * 2];
      cost += stepParts[which][slot * 2 + 1];
      cost += cross;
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

  for (const clearance of CLEARANCES) {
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

const sameWireEnd = (a, b) =>
  "deviceUid" in a
    ? "deviceUid" in b && a.deviceUid === b.deviceUid && a.terminalId === b.terminalId
    : "wireUid" in a
      ? "wireUid" in b && a.wireUid === b.wireUid && a.x === b.x && a.y === b.y
      : !("deviceUid" in b) && !("wireUid" in b) && a.x === b.x && a.y === b.y;

/**
 * Does the router care where this device is? Labels and arrows are drawn on the
 * canvas but wires route straight over them (`obstacle: false`) and nothing can
 * be wired to one (no terminals), so moving a label can't change a route - and
 * so it mustn't throw away the routes we already have.
 */
const affectsRouting = (d) => {
  const def = DEVICE_BY_TYPE.get(d.type);
  return !!def && (def.obstacle !== false || def.terminals.length > 0);
};

/** The same device, still where it was? (Not which device - that's the uid.) */
const sameSpot = (a, b) => !!a && !!b && a.type === b.type && a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.scale === b.scale;

/** Same devices, in the same order, in the same places? */
const sameDevices = (a, b) => {
  const x = a.filter(affectsRouting);
  const y = b.filter(affectsRouting);
  return x.length === y.length && x.every((d, i) => d.uid === y[i].uid && sameSpot(d, y[i]));
};

/**
 * How many wires at the start of the order would route exactly as they did
 * last time. Each wire is routed against the ones placed before it, so every
 * wire up to the first change gets the same answer; from there on, nothing is
 * safe to keep.
 */
function reusable(doc, order, bundles, prior) {
  if (!prior || !sameDevices(prior.devices, doc.devices)) return 0;
  const before = wireOrder(prior.wires);
  const beforeBundles = wireBundles(prior.wires);
  let keep = 0;
  while (keep < order.length && keep < before.length) {
    const w = order[keep];
    const o = before[keep];
    if (
      w.uid !== o.uid ||
      w.route !== o.route ||
      bundles.get(w.uid) !== beforeBundles.get(o.uid) ||
      !sameWireEnd(w.from, o.from) ||
      !sameWireEnd(w.to, o.to)
    ) {
      break;
    }
    keep++;
  }
  return keep;
}

/** How many wires would have to be worked out again, given a previous result. */
export function routeWork(doc, prior) {
  const order = wireOrder(doc.wires);
  return order.length - reusable(doc, order, wireBundles(doc.wires), prior);
}

/**
 * Routes every wire in order. Returns { routes: Map(uid -> route), usage }.
 *
 * Pass the previous result as `prior` — { devices, wires, routes } — and the
 * wires whose turn comes before the first change keep the routes they had.
 * Adding a wire, deleting the last one, or changing one near the end then
 * costs only the wires from the change onwards instead of the whole drawing.
 */
export function routeAll(doc, prior, onWire) {
  const usage = createUsage();
  const routes = new Map();
  const bundles = wireBundles(doc.wires);
  const order = wireOrder(doc.wires);
  const keep = reusable(doc, order, bundles, prior);
  for (let i = 0; i < keep; i++) {
    const w = order[i];
    const r = prior.routes.get(w.uid);
    if (!r) continue; // it had no route last time either (a deleted device)
    routes.set(w.uid, r);
    addToUsage(usage, r.points, bundles.get(w.uid));
  }
  for (let i = keep; i < order.length; i++) {
    const w = order[i];
    const net = bundles.get(w.uid);
    const r = routeWire(w.from, w.to, doc.devices, w.route, usage, net, routes);
    if (r) {
      routes.set(w.uid, r);
      addToUsage(usage, r.points, net);
    }
    // The one way a worker can say it is still alive: its thread is inside this
    // loop and will not answer anything else until the loop ends.
    if (onWire) onWire(i + 1, order.length);
  }
  return { routes, usage };
}

/**
 * Where the next route starts from: a drawing, together with the routes just
 * worked out for it. Built at the moment those routes arrive, so the drawing
 * kept is the one they belong to and nothing later has to work out which that
 * was. It has to be that drawing and not the one being edited now - pair a new
 * drawing with old routes and every wire looks as though it had already been
 * routed, so nothing moves and the drawing goes stale, which on a phone reads
 * as the symbol following your finger while its wires stay behind.
 *
 * Holding it this way leaves the app with no drawing to confuse it with, rather
 * than making the mistake unwriteable: an earlier version of this comment
 * claimed the latter, which was never true. What rules it out is that the
 * checks run the hook and watch the wires move.
 */
export function layoutFrom(doc, routes) {
  return { devices: doc.devices, wires: doc.wires, routes };
}

/**
 * What the canvas shows while the real routes are still being worked out: a
 * wire whose ends haven't moved keeps the route it already has, and the rest
 * get a quick simple path straight away, so there is always something sensible
 * on screen. Takes the same starting point as routeAll - the drawing the routes
 * were worked out from, with those routes - so the two drawings can't be mixed
 * up: measure against the one being drawn now and nothing looks moved, which
 * leaves every wire behind while a device is dragged.
 */
export function interimRoutes(doc, prior) {
  const before = new Map((prior ? prior.devices : []).map((d) => [d.uid, d]));
  const now = new Map(doc.devices.map((d) => [d.uid, d]));
  const oldWires = new Map((prior ? prior.wires : []).map((w) => [w.uid, w]));
  const had = prior ? prior.routes : new Map();
  const map = new Map();
  const redrawn = new Set();
  // A tied end moves with its host wire; a terminal end with its device.
  const still = (end) =>
    "wireUid" in end ? !redrawn.has(end.wireUid) : !("deviceUid" in end) || sameSpot(before.get(end.deviceUid), now.get(end.deviceUid));
  for (const w of wireOrder(doc.wires)) {
    const prev = had.get(w.uid);
    const old = oldWires.get(w.uid);
    if (prev && old && old.route === w.route && sameWireEnd(old.from, w.from) && sameWireEnd(old.to, w.to) && still(w.from) && still(w.to)) {
      map.set(w.uid, prev);
    } else {
      redrawn.add(w.uid);
      const q = quickRoute(w.from, w.to, doc.devices, w.route, map);
      if (q) map.set(w.uid, q);
    }
  }
  return map;
}

/**
 * A string that changes only when something that affects routing changes
 * (not labels), so routes are recomputed only when needed. Color counts:
 * only same-colored wires may share a path.
 */
export function layoutKey(doc) {
  let k = "";
  for (const d of doc.devices) {
    if (!affectsRouting(d)) continue;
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
