// Wiring the Pelican bus: the D (data) line that has to reach every Pelican
// device on a job, and R and C alongside it when they are asked for.
//
// Nothing is drawn or routed here. This works out which terminals ought to be
// joined and hands back ordinary wires, so a bus wire can be moved, recolored,
// relabelled or deleted afterwards like any wire drawn by hand.

import { DEVICE_BY_TYPE } from "../devices/library.jsx";
import { terminalPoint } from "./geometry.js";
import { uid } from "./diagram.js";

/** The bus lines, in the order they get drawn. Colors are from WIRE_COLORS. */
export const BUS_LINES = [
  { id: "d", name: "D", color: "#7b3fd4" }, // Purple: no other line uses it
  { id: "r", name: "R", color: "#d92b2b" }, // Red, as in the palette's "Red (R)"
  { id: "c", name: "C", color: "#1c6dd9" }, // Blue, as in "Blue (C)"
];

/**
 * The terminal on a device that carries one bus line, or null if it has none.
 *
 * It is the plain `d`, `r` or `c` on every Pelican device but the Pearl, which
 * has more than one block: the one at the upper right (`d-upper`, `c-upper`,
 * `r-upper`) is the one the bus runs to.
 */
export function busTerminalIds(def, line) {
  return def.terminals.map((t) => t.id).filter((id) => id === line || id.startsWith(`${line}-`));
}

export function busTerminalId(def, line) {
  const ids = new Set(def.terminals.map((t) => t.id));
  if (ids.has(line)) return line;
  if (ids.has(`${line}-upper`)) return `${line}-upper`;
  return null;
}

/**
 * Every place one bus line has to reach on this drawing, in the order the wire
 * would be pulled: from the leftmost, then always on to the nearest one not yet
 * on the run. Ties go to the leftmost, so the same drawing always gives the
 * same run.
 */
export function busStops(doc, line) {
  const left = (a, b) => a.x - b.x || a.y - b.y || (a.deviceUid < b.deviceUid ? -1 : 1);
  const rest = [];
  for (const d of doc.devices) {
    const def = DEVICE_BY_TYPE.get(d.type);
    if (!def || def.category !== "Pelican") continue;
    const terminalId = busTerminalId(def, line);
    if (!terminalId) continue;
    const p = terminalPoint(d, def, terminalId);
    // A coordinate that isn't a real number comes from a file written by hand
    // or by another tool; it would put a wire end nowhere.
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    rest.push({ deviceUid: d.uid, terminalId, x: p.x, y: p.y });
  }
  rest.sort(left);

  const run = [];
  let at = rest.shift();
  while (at) {
    run.push(at);
    let pick = -1;
    let nearest = Infinity;
    for (let i = 0; i < rest.length; i++) {
      const gap = (rest[i].x - at.x) ** 2 + (rest[i].y - at.y) ** 2;
      if (gap < nearest) {
        nearest = gap;
        pick = i;
      }
    }
    at = pick < 0 ? undefined : rest.splice(pick, 1)[0];
  }
  return run;
}

/**
 * Which ends the wires already on the drawing hold together, so the command
 * leaves a pair that is wired up already alone instead of laying a second wire
 * over the first.
 *
 * A wire is a node of its own, which is what makes a wire tied onto another one
 * carry the net along: both ends join their wire's node, and a tied end joins
 * the node of the wire it is tied onto. A loose end joins nothing.
 */
function endNet(wires) {
  const parent = new Map();
  const find = (k) => {
    if (!parent.has(k)) parent.set(k, k);
    let root = k;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(k) !== root) {
      const up = parent.get(k);
      parent.set(k, root);
      k = up;
    }
    return root;
  };
  const join = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const nodeOf = (end) =>
    "deviceUid" in end ? `t:${end.deviceUid}:${end.terminalId}`
    : "wireUid" in end ? `w:${end.wireUid}`
    : null;
  for (const w of wires) {
    for (const end of [w.from, w.to]) {
      const node = nodeOf(end);
      if (node) join(node, `w:${w.uid}`);
    }
  }
  const key = (stop) => `t:${stop.deviceUid}:${stop.terminalId}`;
  return {
    joined: (a, b) => find(key(a)) === find(key(b)),
    join: (a, b) => join(key(a), key(b)),
  };
}

/**
 * The wires to add to join up the bus lines named in `lines` ("d", "r", "c"),
 * or [] when there is nothing left to join. Never changes `doc`.
 */
export function busWires(doc, lines = ["d"]) {
  const net = endNet(doc.wires);
  const added = [];
  for (const line of BUS_LINES) {
    if (!lines.includes(line.id)) continue;
    // One device's own terminals for a line are one point. The Pearl carries D,
    // C and R on more than one block, and a run already landed on its middle
    // block is on the bus: without this, the command ran a second wire to the
    // upper block beside the one the owner had drawn.
    for (const d of doc.devices) {
      const def = DEVICE_BY_TYPE.get(d.type);
      if (!def || def.category !== "Pelican") continue;
      const ids = busTerminalIds(def, line.id);
      for (let i = 1; i < ids.length; i++)
        net.join({ deviceUid: d.uid, terminalId: ids[0] }, { deviceUid: d.uid, terminalId: ids[i] });
    }
    const run = busStops(doc, line.id);
    for (let i = 1; i < run.length; i++) {
      const a = run[i - 1];
      const b = run[i];
      if (net.joined(a, b)) continue; // already wired, by this command or by hand
      added.push({
        uid: uid(),
        from: { deviceUid: a.deviceUid, terminalId: a.terminalId },
        to: { deviceUid: b.deviceUid, terminalId: b.terminalId },
        color: line.color,
        style: "solid",
        route: "elbow",
        label: "",
      });
      net.join(a, b);
    }
  }
  return added;
}
