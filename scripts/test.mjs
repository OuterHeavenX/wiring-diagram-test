// Quick checks for the parts with real logic. Run with: npm test
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = `
  export * from "./src/lib/router.js";
  export * from "./src/lib/diagram.js";
  export { distanceToPolyline, nearestOnPolyline } from "./src/lib/geometry.js";
  export { pngScale, fileName, parseDiagramFile } from "./src/lib/exporters.js";
  export { obstacleBoxes, segmentHitsBox } from "./src/lib/geometry.js";
  export { DEVICES, DEVICE_BY_TYPE } from "./src/devices/library.jsx";
`;
const out = await esbuild.build({
  stdin: { contents: entry, resolveDir: root, loader: "js" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  logLevel: "warning",
});
const lib = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failed++;
};

// Device library sanity.
const types = new Set();
const problems = [];
for (const d of lib.DEVICES) {
  if (types.has(d.type)) problems.push(`duplicate type ${d.type}`);
  types.add(d.type);
  const ids = new Set(d.terminals.map((t) => t.id));
  if (ids.size !== d.terminals.length) problems.push(`duplicate terminal id on ${d.type}`);
}
check(problems.length === 0, `${lib.DEVICES.length} devices, unique types and terminal ids ${problems.join(", ")}`);

// Old saved data is upgraded.
const old = JSON.stringify({
  devices: [
    { uid: "r", type: "relay", x: 0, y: 0, label: "R", rotation: 0, scale: 1 },
    { uid: "m", type: "pelican-wiring-module", x: 400, y: 0, label: "M", rotation: 0, scale: 1 },
  ],
  wires: [
    { uid: "w1", from: { deviceUid: "r", terminalId: "a1" }, to: { deviceUid: "m", terminalId: "r-equipment" }, color: "#000", style: "solid", route: "elbow", label: "" },
    { uid: "w2", from: { deviceUid: "r", terminalId: "a2" }, to: { deviceUid: "m", terminalId: "dh-equipment" }, color: "#000", style: "solid", route: "elbow", label: "" },
  ],
});
const doc = lib.normalizeDoc(old);
check(doc.wires.length === 1 && doc.wires[0].from.terminalId === "24v" && doc.wires[0].to.terminalId === "r", "old terminal ids are renamed, removed terminals dropped");
check(lib.normalizeDoc("not json").devices.length === 0, "unreadable diagram gives an empty one");

// Routing: every wire gets a path that stays out of other devices.
const devices = [
  { uid: "a", type: "transformer", x: 0, y: 0, label: "", rotation: 0, scale: 1 },
  { uid: "b", type: "relay", x: 400, y: 40, label: "", rotation: 0, scale: 1 },
  { uid: "c", type: "contactor", x: 200, y: 20, label: "", rotation: 90, scale: 1 },
  { uid: "d", type: "pump", x: 700, y: 300, label: "", rotation: 0, scale: 1 },
];
const wire = (uid, from, to, route = "elbow") => ({ uid, from, to, color: "#000", style: "solid", route, label: "" });
const sample = {
  devices,
  wires: [
    wire("1", { deviceUid: "a", terminalId: "r" }, { deviceUid: "b", terminalId: "24v" }),
    wire("2", { deviceUid: "a", terminalId: "c" }, { deviceUid: "b", terminalId: "coil-c" }),
    wire("3", { deviceUid: "b", terminalId: "no" }, { deviceUid: "d", terminalId: "l" }, "curve"),
    wire("4", { deviceUid: "b", terminalId: "nc" }, { x: 900, y: -100 }, "straight"),
  ],
};
const { routes } = lib.routeAll(sample);
check(routes.size === 4, "all wires routed");
const boxes = lib.obstacleBoxes(devices, 0);
for (const w of sample.wires.filter((x) => x.route === "elbow")) {
  const pts = routes.get(w.uid).points;
  const ends = new Set([w.from.deviceUid, w.to.deviceUid]);
  let crosses = false;
  for (let i = 1; i < pts.length; i++)
    for (const b of boxes) if (!ends.has(b.uid) && lib.segmentHitsBox(pts[i - 1], pts[i], b)) crosses = true;
  check(!crosses, `wire ${w.uid} avoids other devices`);
}
check(lib.layoutKey(sample) === lib.layoutKey({ ...sample, wires: sample.wires.map((w) => ({ ...w, label: "x" })) }), "label changes don't trigger rerouting");

// Wires on one connection share a path only if they're the same color.
{
  const devs = [
    { uid: "x", type: "transformer", x: 0, y: 0, label: "", rotation: 0, scale: 1 },
    { uid: "t", type: "relay", x: 600, y: 300, label: "", rotation: 0, scale: 1 },
    { uid: "z", type: "relay", x: 600, y: -300, label: "", rotation: 0, scale: 1 },
  ];
  const mk = (uid, from, to, color) => ({ uid, from, to, color, style: "solid", route: "elbow", label: "" });
  // R and C both reach the same relay terminal, so they are one net (as in a real diagram with a short).
  const doc = {
    devices: devs,
    wires: [
      mk("r", { deviceUid: "x", terminalId: "r" }, { deviceUid: "z", terminalId: "24v" }, "#d92b2b"),
      mk("c", { deviceUid: "x", terminalId: "c" }, { deviceUid: "z", terminalId: "coil-c" }, "#22262b"),
      mk("a", { deviceUid: "z", terminalId: "24v" }, { deviceUid: "t", terminalId: "24v" }, "#d92b2b"),
      mk("b", { deviceUid: "z", terminalId: "coil-c" }, { deviceUid: "t", terminalId: "24v" }, "#22262b"),
    ],
  };
  const { routes } = lib.routeAll(doc);
  const segs = (uid) => {
    const p = routes.get(uid).points;
    return p.slice(1).map((q, i) => [p[i], q]);
  };
  const overlap = ([a, b], [c, d]) => {
    if (Math.abs(a.y - b.y) < 0.01 && Math.abs(c.y - d.y) < 0.01 && Math.abs(a.y - c.y) < 0.5)
      return Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
    if (Math.abs(a.x - b.x) < 0.01 && Math.abs(c.x - d.x) < 0.01 && Math.abs(a.x - c.x) < 0.5)
      return Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
    return 0;
  };
  let shared = 0;
  // Skip the last leg into the shared relay terminal, which both must use.
  for (const s1 of segs("r").slice(0, -1)) for (const s2 of segs("c").slice(0, -1)) shared += Math.max(0, overlap(s1, s2));
  check(shared < 1, `red and black on one connection don't run on top of each other (${shared.toFixed(0)} shared)`);
}

// Quick routes (used while dragging) leave a terminal the way it faces, so
// they don't run hidden behind the device.
{
  const zc = lib.DEVICE_BY_TYPE.get("zone-controller");
  const zDev = { uid: "z", type: zc.type, x: 0, y: 0, label: "", rotation: 0, scale: 1 };
  const xf = { uid: "x", type: "transformer", x: -500, y: 300, label: "", rotation: 0, scale: 1 };
  const box = lib.obstacleBoxes([zDev], 0)[0];
  const down = zc.terminals.filter((t) => (t.dir ?? zc.defaultTerminalDir) === "down" || t.y >= zc.h - 40);
  let hidden = 0;
  for (const t of down) {
    const q = lib.quickRoute({ deviceUid: "z", terminalId: t.id }, { deviceUid: "x", terminalId: "r" }, [zDev, xf], "elbow");
    if (!q) continue;
    if (!(q.points[1].x === q.points[0].x && q.points[1].y > q.points[0].y)) hidden++; // first leg heads down
    for (let i = 2; i < q.points.length; i++) if (lib.segmentHitsBox(q.points[i - 1], q.points[i], box)) hidden++;
  }
  check(down.length > 0 && hidden === 0, `quick routes stay out from behind the controller (${down.length} terminals)`);
}

// New wires take the color of a wire already on the terminal.
{
  const ws = [{ uid: "1", from: { deviceUid: "a", terminalId: "r" }, to: { deviceUid: "b", terminalId: "24v" }, color: "#d92b2b" }];
  check(lib.colorAtEnd(ws, { deviceUid: "b", terminalId: "24v" }) === "#d92b2b", "terminal with a wire gives its color");
  check(lib.colorAtEnd(ws, { deviceUid: "b", terminalId: "c" }) === null, "empty terminal gives no color");
  check(lib.colorAtEnd(ws, { x: 0, y: 0 }) === null, "free end gives no color");
}

// Wires sharing a terminal share a path instead of jogging around each other.
// Layout from a real diagram: three wires each on the Z8/24's C and R.
{
  const real = {"devices": [{"uid": "z", "type": "zone-controller", "x": 1699, "y": 448, "label": "Z8/24", "rotation": 0, "scale": 1}, {"uid": "p", "type": "pelican-pearl", "x": 784, "y": 1345, "label": "Pearl Economizer Controller", "rotation": 0, "scale": 0.9}, {"uid": "t", "type": "pelican-ta1", "x": 2374, "y": 1162, "label": "TA1 Sensor", "rotation": 0, "scale": 1.6}, {"uid": "d", "type": "duct-temp", "x": 1260, "y": 1036, "label": "Duct Temp", "rotation": 0, "scale": 1.8}, {"uid": "x", "type": "transformer", "x": 1277, "y": 1561, "label": "24V XFMR", "rotation": 0, "scale": 1.8}, {"uid": "r", "type": "relay", "x": 2063, "y": 1779, "label": "Relay", "rotation": 0, "scale": 1.7}, {"uid": "g", "type": "ground", "x": 786, "y": 1919, "label": "GND", "rotation": 0, "scale": 1.5}], "wires": [{"uid": "1", "from": {"deviceUid": "x", "terminalId": "r"}, "to": {"deviceUid": "z", "terminalId": "r"}, "color": "#d92b2b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "2", "from": {"deviceUid": "x", "terminalId": "c"}, "to": {"deviceUid": "z", "terminalId": "c"}, "color": "#22262b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "3", "from": {"deviceUid": "z", "terminalId": "r"}, "to": {"deviceUid": "p", "terminalId": "r-upper"}, "color": "#d92b2b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "4", "from": {"deviceUid": "z", "terminalId": "c"}, "to": {"deviceUid": "p", "terminalId": "c-upper"}, "color": "#22262b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "5", "from": {"deviceUid": "z", "terminalId": "g"}, "to": {"deviceUid": "r", "terminalId": "24v"}, "color": "#1e9e4a", "style": "solid", "route": "elbow", "label": ""}, {"uid": "6", "from": {"deviceUid": "x", "terminalId": "c"}, "to": {"deviceUid": "r", "terminalId": "coil-c"}, "color": "#22262b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "7", "from": {"deviceUid": "x", "terminalId": "c"}, "to": {"deviceUid": "g", "terminalId": "g"}, "color": "#22262b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "8", "from": {"deviceUid": "z", "terminalId": "r"}, "to": {"deviceUid": "t", "terminalId": "r"}, "color": "#d92b2b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "9", "from": {"deviceUid": "z", "terminalId": "c"}, "to": {"deviceUid": "t", "terminalId": "c"}, "color": "#22262b", "style": "solid", "route": "elbow", "label": ""}, {"uid": "10", "from": {"deviceUid": "z", "terminalId": "d"}, "to": {"deviceUid": "t", "terminalId": "d"}, "color": "#1e9e4a", "style": "solid", "route": "elbow", "label": ""}, {"uid": "11", "from": {"deviceUid": "d", "terminalId": "plus"}, "to": {"deviceUid": "t", "terminalId": "t"}, "color": "#1e9e4a", "style": "solid", "route": "elbow", "label": ""}, {"uid": "12", "from": {"deviceUid": "d", "terminalId": "minus"}, "to": {"deviceUid": "t", "terminalId": "t2"}, "color": "#1e9e4a", "style": "solid", "route": "elbow", "label": ""}]};
  const { routes } = lib.routeAll(real);
  // The old tangle was small sideways jogs (8-16 units) where a wire dodged
  // another wire on the same terminal. No middle leg should be that short.
  const bad = [];
  for (const w of real.wires) {
    const pts = routes.get(w.uid).points;
    for (let i = 2; i < pts.length - 1; i++) if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) < 24) bad.push(w.uid);
  }
  check(bad.length === 0, `no little jogs between wires on a shared terminal ${bad.join(",")}`);
  const dots = lib.junctionPoints(real.wires, routes);
  check(dots.length > 0, `junction dots where shared wires split (${dots.length})`);
}

// Tying a wire onto another wire.
{
  const devs = [
    { uid: "a", type: "transformer", x: 0, y: 0, label: "", rotation: 0, scale: 1 },
    { uid: "b", type: "relay", x: 500, y: 0, label: "", rotation: 0, scale: 1 },
    { uid: "c", type: "relay", x: 500, y: 400, label: "", rotation: 0, scale: 1 },
  ];
  const host = { uid: "h", from: { deviceUid: "a", terminalId: "r" }, to: { deviceUid: "b", terminalId: "24v" }, color: "#d92b2b", style: "solid", route: "elbow", label: "" };
  // Listed before its host on purpose: routing must still do the host first.
  const tied = { uid: "t", from: { deviceUid: "c", terminalId: "24v" }, to: { wireUid: "h", x: 200, y: 60 }, color: "#d92b2b", style: "solid", route: "elbow", label: "" };
  const d = lib.normalizeDoc({ devices: devs, wires: [tied, host] });
  check(d.wires[0].to.wireUid === "h", "tied ends survive saving and loading");
  const { routes } = lib.routeAll(d);
  const hostPts = routes.get("h").points;
  const end = routes.get("t").b;
  const on = lib.nearestOnPolyline(hostPts, end);
  check(routes.has("t") && Math.hypot(on.x - end.x, on.y - end.y) < 0.01, "tied wire ends on its host wire");
  check(lib.junctionPoints(d.wires, routes).some((j) => Math.hypot(j.x - end.x, j.y - end.y) < 0.01), "tie point gets a junction dot");
  check(lib.colorAtEnd(d.wires, { wireUid: "h", x: 0, y: 0 }) === "#d92b2b", "tying onto a wire takes its color");
  const loose = lib.detachLooseTies([tied]);
  check(!("wireUid" in loose[0].to) && loose[0].to.x === 200, "deleting the host leaves the tied wire with a free end");
}

// Ties stay off a wire's bends (drawn rounded) and taps measure true distance.
{
  const L = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }];
  const q = lib.nearestOnPolyline(L, { x: 230, y: -20 }); // nearest polyline point is the bend
  check(q.y === 0 && q.x <= 170, "tie point is moved off a bend onto the straight part");
  check(Math.abs(lib.distanceToPolyline(L, { x: 100, y: 12 }) - 12) < 1e-9, "distance to a wire is the true distance");
}

// Exports.
check(lib.fileName("Unit 3/4: RTU #2", "svg") === "Unit 34 RTU 2.svg", "file names are made safe");
check(lib.pngScale(1000, 1000) === 2 && lib.pngScale(6000, 6000) * 6000 * lib.pngScale(6000, 6000) * 6000 <= 16_000_001, "PNG size stays within phone limits");
check(lib.parseDiagramFile(JSON.stringify({ devices: [], wires: [] }), "x").length === 1, "bare diagram JSON imports");

// Routing an edit must give the same answer as routing from scratch. The fast
// path keeps the routes of every wire whose turn comes before the first
// change, so a mistake about what counts as a change would move a wire on a
// drawing that is already finished.
{
  const dev = (uid, type, x, y, extra = {}) => ({ uid, type, x, y, label: "", rotation: 0, scale: 1, ...extra });
  const wire = (uid, a, at, b, bt, extra = {}) => ({
    uid, from: { deviceUid: a, terminalId: at }, to: { deviceUid: b, terminalId: bt },
    color: "#d92b2b", style: "solid", route: "elbow", label: "", ...extra,
  });
  const base = lib.normalizeDoc({
    devices: [
      dev("x", "transformer", 200, 900, { scale: 1.4 }),
      dev("z", "zone-controller", 900, 300),
      dev("r", "relay", 1100, 980, { rotation: 90 }),
      dev("t", "pelican-ta1", 1500, 600, { scale: 1.2 }),
      dev("g", "ground", 240, 1400),
      dev("n", "text-label", 700, 120),
    ],
    wires: [
      wire("w1", "x", "r", "z", "r"),
      wire("w2", "x", "c", "z", "c", { color: "#22262b" }),
      wire("w3", "z", "r", "t", "r"),
      wire("w4", "z", "c", "t", "c", { color: "#22262b" }),
      wire("w5", "x", "c", "g", "g", { color: "#22262b" }),
      wire("w6", "z", "g", "r", "24v", { color: "#1e9e4a", route: "curve" }),
      wire("w7", "x", "r", "r", "coil-c", { route: "straight" }),
      { uid: "w8", from: { deviceUid: "t", terminalId: "d" }, to: { wireUid: "w1", x: 820, y: 620 }, color: "#d92b2b", style: "solid", route: "elbow", label: "" },
    ],
  });
  const snap = (doc, prior) => {
    const { routes } = lib.routeAll(doc, prior);
    return doc.wires
      .map((w) => `${w.uid}:${routes.get(w.uid)?.points.map((p) => `${p.x},${p.y}`).join(" ") ?? "none"}`)
      .join("\n");
  };
  const edit = (fn) => {
    const next = lib.normalizeDoc(JSON.parse(JSON.stringify(base)));
    fn(next);
    return lib.normalizeDoc(next);
  };
  const first = lib.routeAll(base);
  const prior = { devices: base.devices, wires: base.wires, routes: first.routes };
  const edits = {
    "add a wire": (d) => d.wires.push(wire("w9", "g", "g", "r", "coil-c", { color: "#1e9e4a" })),
    "delete the last wire": (d) => d.wires.pop(),
    "delete a middle wire": (d) => d.wires.splice(3, 1),
    "delete the tie's host": (d) => (d.wires = d.wires.filter((w) => w.uid !== "w1")),
    "recolour the first wire": (d) => (d.wires[0].color = "#1e9e4a"),
    "recolour the last wire": (d) => (d.wires.at(-1).color = "#1e9e4a"),
    "join two nets": (d) => d.wires.push(wire("w9", "g", "g", "t", "c", { color: "#22262b" })),
    "change a route style": (d) => (d.wires[2].route = "curve"),
    "relabel a wire": (d) => (d.wires[1].label = "C"),
    "dash a wire": (d) => (d.wires[1].style = "dashed"),
    "move a device": (d) => (d.devices[1].x += 80),
    "turn a device": (d) => (d.devices[2].rotation = 180),
    "resize a device": (d) => (d.devices[3].scale = 0.8),
    "add a device": (d) => d.devices.push(dev("q", "relay", 1700, 1200)),
    "delete a wired device": (d) => (d.devices = d.devices.filter((x) => x.uid !== "t")),
    "reorder the wires": (d) => d.wires.reverse(),
    "move the label": (d) => (d.devices[5].x += 400),
    "delete the label": (d) => (d.devices = d.devices.filter((x) => x.uid !== "n")),
  };
  const moved = [];
  for (const [name, fn] of Object.entries(edits)) {
    const next = edit(fn);
    if (snap(next, prior) !== snap(next, null)) moved.push(name);
  }
  check(moved.length === 0, `an edit routes the same as a fresh start (${Object.keys(edits).length} edits)${moved.length ? `: ${moved.join(", ")}` : ""}`);

  // Chained, so each result becomes the next edit's starting point.
  let chain = base;
  let chained = { devices: base.devices, wires: base.wires, routes: first.routes };
  const drifted = [];
  for (const [name, fn] of Object.entries(edits)) {
    const next = lib.normalizeDoc(JSON.parse(JSON.stringify(chain)));
    try { fn(next); } catch { continue; }
    const doc = lib.normalizeDoc(next);
    const step = lib.routeAll(doc, chained);
    const full = lib.routeAll(doc);
    const same = doc.wires.every((w) => {
      const a = step.routes.get(w.uid);
      const b = full.routes.get(w.uid);
      return (a ? a.d : null) === (b ? b.d : null);
    });
    if (!same) drifted.push(name);
    chain = doc;
    chained = { devices: doc.devices, wires: doc.wires, routes: step.routes };
  }
  check(drifted.length === 0, `edits chained one after another stay exact${drifted.length ? `: ${drifted.join(", ")}` : ""}`);

  // Labels and arrows are decoration: moving one must cost nothing at all.
  const labelMoved = edit((d) => (d.devices[5].x += 400));
  check(lib.routeWork(labelMoved, prior) === 0, "moving a label re-routes no wires");
  check(lib.layoutKey(labelMoved) === lib.layoutKey(base), "moving a label keeps the same drawing");
  check(lib.routeWork(edit((d) => (d.devices[1].x += 80)), prior) === base.wires.length, "moving a wired device re-routes the drawing");
  // A wire onto two spare terminals joins nothing, so only it needs routing.
  check(lib.routeWork(edit((d) => d.wires.push(wire("w9", "x", "h1", "z", "y"))), prior) === 1, "drawing one more wire re-routes one wire");
  // One that joins two connections does change the drawing, and must say so.
  check(lib.routeWork(edit((d) => d.wires.push(wire("w9", "g", "g", "r", "coil-c"))), prior) > 1, "a wire joining two connections re-routes more");

  // The other side of that rule. A note box, a filter, a duct and a ball valve
  // have no terminals either, but wires go around them, so they are part of the
  // layout and moving one has to re-route. Tempting as it is to decide what the
  // router cares about by terminals alone, that would leave a wire bent around
  // where a note box used to be.
  const blockers = [...lib.DEVICE_BY_TYPE].filter(([, def]) => def.obstacle !== false && def.terminals.length === 0).map(([t]) => t);
  check(blockers.length > 0 && blockers.every((t) => lib.routeWork(edit((d) => d.devices.push(dev("nb", t, 820, 640))), prior) === base.wires.length),
    `a device with no terminals that wires go around still re-routes the drawing (${blockers.join(", ")})`);

  // And the drawing it leaves behind must be the right one.
  const onTheWire = (x, y) => lib.normalizeDoc({
    devices: [dev("a", "transformer", 200, 400), dev("b", "relay", 1000, 400), dev("nb", "note-box", x, y, { label: "note" })],
    wires: [wire("w1", "a", "r", "b", "24v")],
  });
  const before = onTheWire(820, 440);
  const after = onTheWire(820, 1340);
  const blocked = lib.routeAll(before);
  const unblocked = lib.routeAll(after, { devices: before.devices, wires: before.wires, routes: blocked.routes });
  check(blocked.routes.get("w1").d !== lib.routeAll(onTheWire(820, 1340)).routes.get("w1").d, "a note box on a wire bends it");
  check(unblocked.routes.get("w1").d === lib.routeAll(after).routes.get("w1").d, "moving a note box off a wire straightens it again");
}

// A saved file can hold numbers no drawing should have - a width too big to
// measure, or a scale that turns a device inside out. Routing must still give
// an answer rather than fail. (An inside-out device has never been treated as
// an obstacle; wires run straight through it, here as before.)
{
  const far = {
    devices: [
      { uid: "a", type: "transformer", x: -1e308, y: 0, label: "", rotation: 0, scale: 1 },
      { uid: "b", type: "relay", x: 1e308, y: 0, label: "", rotation: 0, scale: 1 },
    ],
    wires: [{ uid: "1", from: { deviceUid: "a", terminalId: "r" }, to: { deviceUid: "b", terminalId: "24v" }, color: "#d92b2b", style: "solid", route: "elbow", label: "" }],
  };
  let ok = true;
  try { lib.routeAll(lib.normalizeDoc(far)); } catch { ok = false; }
  check(ok, "a drawing too wide to measure still routes");

  const flipped = lib.normalizeDoc({
    devices: [
      { uid: "a", type: "transformer", x: 200, y: 400, label: "", rotation: 0, scale: 1 },
      { uid: "m", type: "zone-controller", x: 700, y: 400, label: "", rotation: 0, scale: -1.5 },
      { uid: "b", type: "relay", x: 1200, y: 400, label: "", rotation: 0, scale: 1 },
    ],
    wires: [{ uid: "1", from: { deviceUid: "a", terminalId: "r" }, to: { deviceUid: "b", terminalId: "24v" }, color: "#d92b2b", style: "solid", route: "elbow", label: "" }],
  });
  const pts = lib.routeAll(flipped).routes.get("1").points;
  const again = lib.routeAll(flipped).routes.get("1").points;
  check(
    pts.length > 0 && pts.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)) && JSON.stringify(pts) === JSON.stringify(again),
    "a device with a negative scale routes to a real path",
  );

  // Inside-out devices must still be found when the router looks for what is
  // near a wire. They were once missed, which quietly moved wires on drawings
  // like this one. The expected path below was recorded from the router before
  // the fast lookup existed; if a deliberate routing change makes it wrong,
  // record it again rather than dropping the check.
  const inverted = lib.normalizeDoc({
    devices: [
      { uid: "d0", type: "ahu-controller", x: 880, y: 197, label: "", rotation: 180, scale: -0.58 },
      { uid: "d1", type: "pelican-wiring-module", x: 283, y: 354, label: "", rotation: 180, scale: -0.63 },
    ],
    wires: [
      { uid: "w0", from: { deviceUid: "d0", terminalId: "heat" }, to: { deviceUid: "d1", terminalId: "w" }, color: "#c92a2a", style: "solid", route: "elbow", label: "" },
      { uid: "w1", from: { deviceUid: "d0", terminalId: "r" }, to: { deviceUid: "d1", terminalId: "y2" }, color: "#2b8a3e", style: "solid", route: "curve", label: "" },
    ],
  });
  const was = "907.84,227.16 907.84,179.16 305.56,179.16 305.56,321.24 304.42,321.24";
  const now = lib.routeAll(inverted).routes.get("w0").points.map((q) => `${q.x},${q.y}`).join(" ");
  check(now === was, `inside-out devices are still seen when routing${now === was ? "" : `\n     expected ${was}\n     got      ${now}`}`);
}

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed");
