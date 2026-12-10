// Geometry helpers: where terminals sit on the canvas, device bounding boxes,
// and turning a list of points into an SVG path.

import { DEVICE_BY_TYPE } from "../devices/library.jsx";

/** Rotation normalized to 0, 90, 180 or 270. */
export const quarterTurn = (rotation) => ((rotation % 360) + 360) % 360;

/** Canvas position of a terminal, accounting for device position, scale and rotation. */
export function terminalPoint(device, def, terminalId) {
  const t = def.terminals.find((x) => x.id === terminalId);
  if (!t) return null;
  let dx = (t.x - def.w / 2) * device.scale;
  let dy = (t.y - def.h / 2) * device.scale;
  const r = quarterTurn(device.rotation);
  if (r === 90) [dx, dy] = [-dy, dx];
  else if (r === 180) [dx, dy] = [-dx, -dy];
  else if (r === 270) [dx, dy] = [dy, -dx];
  return { x: device.x + dx, y: device.y + dy };
}

/**
 * Area the drawing covers, used for Fit and for the size of an export.
 *
 * A coordinate that isn't a real number is left out. This app's own save turns
 * one into null, which is dropped on load, but a file written by hand or by
 * another tool can carry one - and letting it through cost the whole sheet, not
 * the one wire: the area came out Infinity wide, so Fit, both zoom buttons and
 * pan did nothing, and the SVG export named a size no viewer will open.
 */
export function docBounds(doc, routes) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const widen = (p, pad) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    left = Math.min(left, p.x - pad);
    right = Math.max(right, p.x + pad);
    top = Math.min(top, p.y - pad);
    bottom = Math.max(bottom, p.y + pad);
  };
  for (const d of doc.devices) {
    const def = DEVICE_BY_TYPE.get(d.type);
    if (!def) continue;
    widen(d, (Math.max(def.w, def.h) / 2) * d.scale + 24);
  }
  for (const w of doc.wires) {
    const r = routes.get(w.uid);
    const pts = r ? r.points : [endOf(w.from, doc.devices), endOf(w.to, doc.devices)].filter(Boolean);
    for (const p of pts) widen(p, 10);
  }
  if (!Number.isFinite(left)) return { x: 0, y: 0, w: 800, h: 600 };
  const pad = 36;
  return { x: left - pad, y: top - pad, w: right - left + pad * 2, h: bottom - top + pad * 2 };
}

/** Where one end of a wire sits, with no route to go by. */
function endOf(end, devices) {
  if (!("deviceUid" in end)) return { x: end.x, y: end.y };
  const d = devices.find((x) => x.uid === end.deviceUid);
  const def = d && DEVICE_BY_TYPE.get(d.type);
  return d && def ? terminalPoint(d, def, end.terminalId) : null;
}

/** Axis-aligned bounding box of a placed device. */
export function deviceBox(device, def) {
  const r = quarterTurn(device.rotation);
  const sideways = r === 90 || r === 270;
  const w = (sideways ? def.h : def.w) * device.scale;
  const h = (sideways ? def.w : def.h) * device.scale;
  return {
    left: device.x - w / 2,
    top: device.y - h / 2,
    right: device.x + w / 2,
    bottom: device.y + h / 2,
    uid: device.uid,
    type: device.type,
  };
}

/** How far a tap may land from a terminal and still count, in the device's own units. */
export const TERMINAL_REACH = 16;
/** How wide the dot is drawn, in the same units: the part you can see and aim at. */
export const TERMINAL_DOT = 9;

/**
 * What a press at `p` is aimed at: a terminal to wire from, a device to pick
 * up, or nothing. Reach and dot are measured per device, because one drawn at
 * half size has half-size dots.
 *
 * Two devices placed close together can have terminals within a finger of each
 * other, and whichever was drawn last used to take every tap in the overlap,
 * including one aimed dead centre at the other's dot. Terminals are drawn in a
 * layer above every device now, so a dot you can see is a dot you can tap - but
 * each dot's tap ring reaches well past the dot, and that reach must not take a
 * press aimed at a device drawn above the dot's own: a copy placed beside its
 * original moved the original, and the saved file said so. So a dot wins where
 * it is painted; anywhere else inside a device, the device drawn there has it,
 * its own dots in reach first, which is what happened when every dot lived in
 * its own device's group.
 */
export function aimAt(devices, p) {
  const hits = []; // every terminal, with how far the press fell from it
  let top = null; // the last drawn of the devices the press landed inside
  for (const d of devices) {
    const def = DEVICE_BY_TYPE.get(d.type);
    if (!def) continue;
    const s = Math.abs(d.scale);
    const box = deviceBox(d, def);
    // Edges included, unlike insideBox: a press on the very edge of a device is
    // on that device, which is where the browser's own hit test put it.
    if (p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom) top = d.uid;
    for (const t of def.terminals) {
      const q = terminalPoint(d, def, t.id);
      if (q) hits.push({ deviceUid: d.uid, terminalId: t.id, dist: Math.hypot(q.x - p.x, q.y - p.y), dot: TERMINAL_DOT * s, reach: TERMINAL_REACH * s });
    }
  }
  const nearest = (ok) => hits.reduce((best, h) => (ok(h) && (!best || h.dist < best.dist) ? h : best), null);
  const terminal = (h) => (h ? { kind: "terminal", deviceUid: h.deviceUid, terminalId: h.terminalId } : null);
  const onDot = terminal(nearest((h) => h.dist <= h.dot));
  if (onDot) return onDot;
  if (top != null) return terminal(nearest((h) => h.deviceUid === top && h.dist <= h.reach)) ?? { kind: "device", deviceUid: top };
  return terminal(nearest((h) => h.dist <= h.reach));
}

/** Boxes wires should avoid, grown by `pad` on every side. */
export function obstacleBoxes(devices, pad) {
  const out = [];
  for (const d of devices) {
    const def = DEVICE_BY_TYPE.get(d.type);
    if (!def || def.obstacle === false) continue;
    const b = deviceBox(d, def);
    out.push({ left: b.left - pad, top: b.top - pad, right: b.right + pad, bottom: b.bottom + pad, uid: b.uid, type: b.type, passThrough: !!def.wiresPassThrough });
  }
  return out;
}

/** Unit vector pointing the way a wire should leave a terminal. */
export function terminalDir(device, def, terminalId) {
  const t = def.terminals.find((x) => x.id === terminalId);
  if (!t) return { x: 0, y: 1 };
  const dir = t.dir ?? def.defaultTerminalDir;
  let v;
  if (dir === "left") v = { x: -1, y: 0 };
  else if (dir === "right") v = { x: 1, y: 0 };
  else if (dir === "up") v = { x: 0, y: -1 };
  else if (dir === "down") v = { x: 0, y: 1 };
  else {
    // No direction given: leave through the nearest edge of the device.
    const nx = (t.x - def.w / 2) / (def.w / 2);
    const ny = (t.y - def.h / 2) / (def.h / 2);
    v = Math.abs(nx) >= Math.abs(ny) ? { x: nx < 0 ? -1 : 1, y: 0 } : { x: 0, y: ny < 0 ? -1 : 1 };
  }
  const r = quarterTurn(device.rotation);
  if (r === 90) v = { x: -v.y, y: v.x };
  else if (r === 180) v = { x: -v.x, y: -v.y };
  else if (r === 270) v = { x: v.y, y: -v.x };
  return v;
}

/** Corners of a drawn wire are rounded by up to this much (see router pathFor). */
const CORNER = 30;

/** Point on a polyline nearest to p. */
export function nearestOnPolyline(points, p) {
  return nearestSegment(points, p).point;
}

/** Distance from p to a polyline. */
export function distanceToPolyline(points, p) {
  return nearestSegment(points, p).distance;
}

/**
 * Nearest point on a polyline, and whether that part runs horizontally.
 * The point is kept off the polyline's bends: wires are drawn with rounded
 * corners, so a point right at a bend would sit beside the drawn wire.
 */
function nearestSegment(points, p) {
  let best = points[0] ?? p;
  let bestD = Infinity;
  let horizontal = true;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < bestD) {
      bestD = d;
      const len = Math.sqrt(len2);
      if (len > 0) {
        const lo = i > 1 ? Math.min(CORNER, len / 2) : 0;
        const hi = i < points.length - 1 ? len - Math.min(CORNER, len / 2) : len;
        const along = Math.max(lo, Math.min(hi, t * len));
        best = { x: a.x + (dx * along) / len, y: a.y + (dy * along) / len };
      } else best = q;
      horizontal = Math.abs(dx) >= Math.abs(dy);
    }
  }
  return { point: best, horizontal, distance: Math.sqrt(bestD) };
}

/**
 * Resolves a wire end to { point, deviceUid, dir }. Free ends have
 * deviceUid/dir null. Returns null if the device or terminal is gone.
 * A tied end ({ wireUid, x, y }) lands on the host wire's route (from
 * `routes`), at the point nearest x,y; without a route it uses x,y.
 */
export function resolveEnd(end, devices, routes) {
  if ("wireUid" in end) {
    const host = routes?.get(end.wireUid);
    if (!host) return { point: { x: end.x, y: end.y }, deviceUid: null, dir: null };
    const near = nearestSegment(host.points, end);
    // tieAxis: the way the host runs here; aimTie() picks a direction off it.
    return { point: near.point, deviceUid: null, dir: null, tieAxis: near.horizontal ? "h" : "v" };
  }
  if (!("deviceUid" in end)) return { point: { x: end.x, y: end.y }, deviceUid: null, dir: null };
  const device = devices.find((d) => d.uid === end.deviceUid);
  const def = device ? DEVICE_BY_TYPE.get(device.type) : undefined;
  if (!device || !def) return null;
  const point = terminalPoint(device, def, end.terminalId);
  if (!point) return null;
  return { point, deviceUid: device.uid, dir: terminalDir(device, def, end.terminalId) };
}

/** Point just outside the device, straight out from the terminal, `gap + 12` away. */
export function exitPoint(end, devices, gap) {
  if (end.tieAxis && end.dir) return { x: end.point.x + end.dir.x * 16, y: end.point.y + end.dir.y * 16 };
  if (!end.deviceUid || !end.dir) return end.point;
  const device = devices.find((d) => d.uid === end.deviceUid);
  const def = device ? DEVICE_BY_TYPE.get(device.type) : undefined;
  if (!device || !def) return end.point;
  const b = deviceBox(device, def);
  const off = gap + 12;
  if (end.dir.x > 0) return { x: b.right + off, y: end.point.y };
  if (end.dir.x < 0) return { x: b.left - off, y: end.point.y };
  if (end.dir.y > 0) return { x: end.point.x, y: b.bottom + off };
  return { x: end.point.x, y: b.top - off };
}

/** Where the short "stub" from a terminal reaches the device edge (drawn on top of devices). */
export function stubPoint(end, devices) {
  if (!end.deviceUid || !end.dir) return end.point;
  const device = devices.find((d) => d.uid === end.deviceUid);
  const def = device ? DEVICE_BY_TYPE.get(device.type) : undefined;
  if (!device || !def) return end.point;
  const b = deviceBox(device, def);
  if (end.dir.x > 0) return { x: Math.max(end.point.x, b.right + 1), y: end.point.y };
  if (end.dir.x < 0) return { x: Math.min(end.point.x, b.left - 1), y: end.point.y };
  if (end.dir.y > 0) return { x: end.point.x, y: Math.max(end.point.y, b.bottom + 1) };
  return { x: end.point.x, y: Math.min(end.point.y, b.top - 1) };
}

/** Is point strictly inside box (shrunk by `inset`)? */
export function insideBox(p, box, inset) {
  return p.x > box.left + inset && p.x < box.right - inset && p.y > box.top + inset && p.y < box.bottom - inset;
}

/** Does segment p-q pass through the inside of box? */
export function segmentHitsBox(p, q, box) {
  if (Math.abs(p.y - q.y) < 0.001) {
    if (p.y <= box.top + 0.5 || p.y >= box.bottom - 0.5) return false;
    return Math.max(Math.min(p.x, q.x), box.left + 0.5) < Math.min(Math.max(p.x, q.x), box.right - 0.5);
  }
  if (Math.abs(p.x - q.x) < 0.001) {
    if (p.x <= box.left + 0.5 || p.x >= box.right - 0.5) return false;
    return Math.max(Math.min(p.y, q.y), box.top + 0.5) < Math.min(Math.max(p.y, q.y), box.bottom - 0.5);
  }
  // Diagonal: Liang–Barsky clipping.
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (num, den) => {
    if (Math.abs(den) < 1e-9) return num >= 0;
    const t = num / den;
    if (den > 0) t1 = Math.min(t1, t);
    else t0 = Math.max(t0, t);
    return t0 <= t1;
  };
  if (
    !clip(p.x - (box.left + 0.5), -dx) ||
    !clip(box.right - 0.5 - p.x, dx) ||
    !clip(p.y - (box.top + 0.5), -dy) ||
    !clip(box.bottom - 0.5 - p.y, dy)
  )
    return false;
  return t1 - t0 > 0.001 && t1 > 0.001 && t0 < 0.999;
}

/** Drops duplicate points and middle points of straight runs. */
export function simplifyPoints(points) {
  const out = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.01) continue;
    out.push(p);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) > 0.01) break;
      out.splice(out.length - 2, 1);
    }
  }
  return out;
}

/** SVG path through points, with corners rounded to `radius`. */
export function roundedPath(points, radius) {
  const first = points[0];
  if (!first) return "";
  if (points.length < 3 || radius <= 0) return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");

  const len = [];
  for (let i = 1; i < points.length; i++) len.push(Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const r = points.map((_, i) => (i === 0 || i === points.length - 1 ? 0 : Math.min(radius, len[i - 1], len[i])));
  // Keep the first/last legs visibly straight where they leave a terminal.
  const firstLen = len[0];
  const lastLen = len[len.length - 1];
  r[1] = Math.min(r[1], firstLen - Math.min(6, firstLen / 4));
  const k = r.length - 2;
  r[k] = Math.min(r[k], lastLen - Math.min(6, lastLen / 4));
  // Two corners sharing a short leg must not overlap.
  for (let i = 1; i < len.length - 1; i++) {
    const a = r[i];
    const b = r[i + 1];
    const room = Math.max(0, len[i] - 2);
    if (a + b > room && a + b > 0) {
      const s = room / (a + b);
      r[i] = a * s;
      r[i + 1] = b * s;
    }
  }

  let d = `M ${first.x} ${first.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const lin = len[i - 1];
    const lout = len[i];
    const rad = r[i];
    if (rad < 0.5 || lin === 0 || lout === 0) {
      d += ` L ${cur.x} ${cur.y}`;
      continue;
    }
    const uIn = { x: (cur.x - prev.x) / lin, y: (cur.y - prev.y) / lin };
    const uOut = { x: (next.x - cur.x) / lout, y: (next.y - cur.y) / lout };
    const start = { x: cur.x - uIn.x * rad, y: cur.y - uIn.y * rad };
    const end = { x: cur.x + uOut.x * rad, y: cur.y + uOut.y * rad };
    const kappa = 0.5523 * rad; // quarter-circle bezier constant
    const c1 = { x: start.x + uIn.x * kappa, y: start.y + uIn.y * kappa };
    const c2 = { x: end.x - uOut.x * kappa, y: end.y - uOut.y * kappa };
    d += ` L ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/** Point halfway along a polyline (for wire labels). */
export function midpointAlong(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  let left = total / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= l && l > 0) return { x: a.x + ((b.x - a.x) * left) / l, y: a.y + ((b.y - a.y) * left) / l };
    left -= l;
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
}

/**
 * Control points for a curved wire. The curve leaves each terminal the way
 * that terminal faces; a free end falls back to entering from above.
 */
export function curveControls(a, dirA, b, dirB) {
  const n = Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 2);
  const da = dirA ?? { x: 0, y: 1 };
  const db = dirB ?? { x: 0, y: -1 };
  return [
    { x: a.x + da.x * n, y: a.y + da.y * n },
    { x: b.x + db.x * n, y: b.y + db.y * n },
  ];
}

/** Simple path with no obstacle avoidance (used as a fallback and while dragging). */
export function simplePath(a, b, route, dirA, dirB) {
  if (route === "straight") return { d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`, points: [a, b] };
  if (route === "curve") {
    const [c1, c2] = curveControls(a, dirA, b, dirB);
    return { d: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`, points: sampleCurve(a, c1, c2, b) };
  }
  const mx = (a.x + b.x) / 2;
  const points = [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b];
  return { d: `M ${a.x} ${a.y} L ${mx} ${a.y} L ${mx} ${b.y} L ${b.x} ${b.y}`, points };
}

export function sampleCurve(a, c1, c2, b, steps = 24) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push({
      x: u ** 3 * a.x + 3 * u ** 2 * t * c1.x + 3 * u * t ** 2 * c2.x + t ** 3 * b.x,
      y: u ** 3 * a.y + 3 * u ** 2 * t * c1.y + 3 * u * t ** 2 * c2.y + t ** 3 * b.y,
    });
  }
  return pts;
}

/** If p is inside a device (plus margin), move it to that device's nearest edge. */
export function pushOutOfDevices(p, devices) {
  for (const box of obstacleBoxes(devices, 36)) {
    if (!insideBox(p, box, 0)) continue;
    const options = [
      [p.x - box.left, { x: box.left, y: p.y }],
      [box.right - p.x, { x: box.right, y: p.y }],
      [p.y - box.top, { x: p.x, y: box.top }],
      [box.bottom - p.y, { x: p.x, y: box.bottom }],
    ];
    options.sort((m, n) => m[0] - n[0]);
    return options[0][1];
  }
  return p;
}

/** A tied end leaves its host wire at a right angle, on the side facing `other`. */
export function aimTie(end, other) {
  if (!end?.tieAxis || !other) return end;
  const dir =
    end.tieAxis === "h"
      ? { x: 0, y: other.point.y < end.point.y ? -1 : 1 }
      : { x: other.point.x < end.point.x ? -1 : 1, y: 0 };
  return { ...end, dir };
}
