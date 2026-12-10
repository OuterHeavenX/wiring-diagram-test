// Quick checks for the parts with real logic. Run with: npm test
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = `
  export * from "./src/lib/router.js";
  export * from "./src/lib/diagram.js";
  export { distanceToPolyline, nearestOnPolyline } from "./src/lib/geometry.js";
  export { pngScale, fileName, parseDiagramFile } from "./src/lib/exporters.js";
  export { TERMINAL_DOT, TERMINAL_REACH, aimAt, deviceBox, docBounds, insideBox, obstacleBoxes, segmentHitsBox, terminalPoint } from "./src/lib/geometry.js";
  export { historyReducer, initialHistory } from "./src/lib/history.js";
  export { BUS_LINES, busStops, busTerminalId, busTerminalIds, busWires } from "./src/lib/bus.js";
  export { DEVICES, DEVICE_BY_TYPE } from "./src/devices/library.jsx";
  export * as store from "./src/lib/storage.js";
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

// The worker's own file, bundled and run here against a stand-in for the thread
// it normally lives on. Nothing else covers it: the checks below drive the
// stand-in Worker themselves, so they would pass just as well if this file said
// nothing until it was finished - which is the one thing the page cannot cope
// with, because silence is how it tells a dead worker from a busy one.
const workerOut = await esbuild.build({
  stdin: { contents: 'import "./src/lib/routeWorker.js";', resolveDir: root, loader: "js" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "warning",
});
const thread = { posts: [], postMessage(m) { this.posts.push(m); }, onmessage: null };
globalThis.self = thread;
await import("data:text/javascript;base64," + Buffer.from(workerOut.outputFiles[0].text).toString("base64"));

// useWireRoutes is a React hook, so it gets a bundle of its own, built against
// the stand-in in scripts/hookRuntime.mjs - small enough to drive by hand, so
// the checks can run the hook instead of reading its file as text. The worker's
// code is embedded in the page by the build; here the bundle is handed an empty
// string for it and a stand-in Worker, so a check can see exactly what the
// worker was given and answer when it chooses.
const hookOut = await esbuild.build({
  stdin: {
    contents: `
      export { FIRST_WORD, QUIET, useWireRoutes } from "./src/lib/routing.js";
      export { render, unmount } from "./scripts/hookRuntime.mjs";
    `,
    resolveDir: root,
    loader: "js",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "warning",
  plugins: [
    {
      name: "stand-ins",
      setup(b) {
        b.onResolve({ filter: /^react$/ }, () => ({ path: join(root, "scripts/hookRuntime.mjs") }));
        b.onResolve({ filter: /^virtual:route-worker$/ }, () => ({ path: "route-worker", namespace: "stand-in" }));
        b.onLoad({ filter: /.*/, namespace: "stand-in" }, () => ({ contents: "", loader: "text" }));
      },
    },
  ],
});
const hookLib = await import("data:text/javascript;base64," + Buffer.from(hookOut.outputFiles[0].text).toString("base64"));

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
// A square diagram is held back by the total number of pixels long before
// either side gets long, so it says nothing about the limit on one side. A long
// thin panel - a single run of rooftop units - is the other way round.
const longSide = (w, h) => Math.max(w, h) * lib.pngScale(w, h);
check(longSide(20000, 100) <= 8193 && longSide(100, 20000) <= 8193,
  `neither side of a long thin panel's PNG runs past the limit (${Math.round(longSide(20000, 100))} across, ${Math.round(longSide(100, 20000))} down)`);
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
  // Built the way the app builds it - from the result it is holding on screen -
  // so everything below rides on the app's own starting point. Handing over the
  // drawing being edited instead of the one the routes came from would make
  // every wire look as if it had been routed already, and a dragged device
  // would leave all its wires behind.
  const prior = lib.layoutFrom(base, first.routes);
  check(
    prior.devices === base.devices && prior.wires === base.wires && prior.routes === first.routes,
    "the next route starts from the drawing the routes on screen came from",
  );
  // The hook that uses all this is run for real at the end of this file, which
  // is what covers the mistake of starting a route from the drawing being
  // edited rather than the one the routes came from. A text rule used to stand
  // in for that, and was walked around by rewriting one line without using
  // either word it looked for.
  // The same kind of rule for the canvas, which can't be rendered here either.
  // A junction dot is the only mark that says two wires are joined rather than
  // crossing, and the dots are worked out from whatever routes are on screen -
  // so they may only be left off while those routes are still rough. Leave them
  // off for as long as something is held instead, and they go missing from a
  // drawing that is already routed: drag a label, or slide a device back where
  // it came from, and an export made with a finger still down is right in every
  // way except that every tee in it reads as a crossing. If this fails, gate the
  // dots on the routes being ready, not on whether anything is being dragged.
  // Falling back to "" rather than throwing: a file renamed should fail this
  // one check and no more. Unguarded, it ended the run where it stood and left
  // every check after it silently unexecuted - 34 of them, when measured.
  const app = await readFile(join(root, "src/App.jsx"), "utf8").catch(() => "");
  const gate = /\bshowJunctions = ([^;\n]+);/.exec(app);
  check(!!gate && /\broutesReady\b/.test(gate[1]), `the junction dots come back as soon as the routes are real (${gate ? gate[1] : "no gate found"})`);
  const edits = {
    "add a wire": (d) => d.wires.push(wire("w9", "g", "g", "r", "coil-c", { color: "#1e9e4a" })),
    "delete the last wire": (d) => d.wires.pop(),
    "delete a middle wire": (d) => d.wires.splice(3, 1),
    "delete the tie's host": (d) => (d.wires = d.wires.filter((w) => w.uid !== "w1")),
    "recolour the first wire": (d) => (d.wires[0].color = "#1e9e4a"),
    "recolour the last wire": (d) => (d.wires.at(-1).color = "#1e9e4a"),
    "join two nets": (d) => d.wires.push(wire("w9", "g", "g", "t", "c", { color: "#22262b" })),
    "change a route style": (d) => (d.wires[2].route = "curve"),
    "curve a wire others follow": (d) => (d.wires[0].route = "curve"),
    "slide a tie along its wire": (d) => (d.wires[7].to = { wireUid: "w1", x: 430, y: 1015 }),
    "relabel a wire": (d) => (d.wires[1].label = "C"),
    "dash a wire": (d) => (d.wires[1].style = "dashed"),
    "move a device": (d) => (d.devices[1].x += 80),
    "nudge a device": (d) => (d.devices[1].x += 3),
    "turn a device": (d) => (d.devices[2].rotation = 180),
    "resize a device": (d) => (d.devices[3].scale = 0.8),
    "add a device": (d) => d.devices.push(dev("q", "relay", 1700, 1200)),
    "change what a device is": (d) => (d.devices[2].type = "contactor"),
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

  // No wire may move without the drawing's key moving with it. That key is what
  // decides whether the app routes again at all, and which of the layouts it
  // has kept is the one on screen; a key that stops noticing something leaves
  // wires where they were, and one that stops changing leaves none drawn at
  // all. Checking that it stays the same for a label is only half the rule.
  const baseShot = snap(base, null);
  const unkeyed = [];
  let swept = 0;
  for (const [name, fn] of Object.entries(edits)) {
    const next = edit(fn);
    if (snap(next, null) === baseShot) continue;
    swept++;
    if (lib.layoutKey(next) === lib.layoutKey(base)) unkeyed.push(name);
  }
  check(unkeyed.length === 0 && swept > 10, `an edit that moves a wire changes the drawing's key (${swept} of ${Object.keys(edits).length} edits move one)${unkeyed.length ? `: ${unkeyed.join(", ")}` : ""}`);

  // The key also has to tell two different drawings apart, not just notice a
  // change: it is the name a routed layout is filed under, and the routes in it
  // are filed by wire. Draw a wire, delete it, draw it again - same wires in
  // the same places, new name for one of them - and a key that left the names
  // out would hand back the old layout, in which the new wire has no route at
  // all, so it would never appear.
  const drawn = edit((d) => d.wires.push(wire("w9", "x", "h1", "z", "y")));
  const redrawn = edit((d) => d.wires.push(wire("w10", "x", "h1", "z", "y")));
  check(lib.layoutKey(drawn) !== lib.layoutKey(redrawn), "the same wire drawn again is a different drawing");

  // Chained, so each result becomes the next edit's starting point.
  let chain = base;
  let chained = lib.layoutFrom(base, first.routes);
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
    chained = lib.layoutFrom(doc, step.routes);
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

  // What lets a route be kept is that the connection it belongs to is still
  // called the same thing. A connection is named after the first wire drawn on
  // it, deliberately, and not after the grouping's own root, which moves about
  // as wires come and go: name them that way and deleting one wire renames the
  // connection every other wire on it belongs to, so none of their routes can
  // be reused and the whole drawing is worked out again from nothing. No wire
  // would move, so only the clock would ever show it.
  const named = lib.wireBundles(base.wires);
  const fewer = lib.wireBundles(base.wires.filter((w) => w.uid !== "w7"));
  const kept = base.wires.filter((w) => w.uid !== "w7" && named.get(w.uid) === fewer.get(w.uid)).length;
  check(kept === base.wires.length - 1, `deleting a wire leaves every other connection called what it was (${kept} of ${base.wires.length - 1})`);

  // The other side of that rule. A note box, a filter, a duct and a ball valve
  // have no terminals either, but wires go around them, so they are part of the
  // layout and moving one has to re-route. Tempting as it is to decide what the
  // router cares about by terminals alone, that would leave a wire bent around
  // where a note box used to be.
  const blockers = [...lib.DEVICE_BY_TYPE].filter(([, def]) => def.obstacle !== false && def.terminals.length === 0).map(([t]) => t);
  check(blockers.length > 0 && blockers.every((t) => lib.routeWork(edit((d) => d.devices.push(dev("nb", t, 820, 640))), prior) === base.wires.length),
    `a device with no terminals that wires go around still re-routes the drawing (${blockers.join(", ")})`);

  // That rule has a second half with nothing to test it on: a device wires can
  // be run to, drawn so that other wires pass straight over it. The library has
  // no such type today, which is why that half is untested rather than untrue.
  // Say so out loud, so that adding one fails here instead of quietly going
  // unchecked - and when it does, the answer is a case like the one above, not
  // deleting this line.
  const overlaid = [...lib.DEVICE_BY_TYPE].filter(([, def]) => def.obstacle === false && def.terminals.length > 0).map(([t]) => t);
  check(overlaid.length === 0,
    `no device is both wired to and routed over, so that half of the rule needs no case of its own${overlaid.length ? ` - write one for ${overlaid.join(", ")}` : ""}`);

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

  // What the canvas shows while the real routes are still being worked out. The
  // wires on the device under your finger have to follow it there and then; the
  // rest must not move, or the whole drawing would jump about as you drag. This
  // is the same mistake as above in its other half: measure against the drawing
  // being dragged instead of the one the routes came from and nothing looks
  // moved, so every wire stays where it was until the router answers.
  const nothingYet = lib.interimRoutes(base, null);
  check(base.wires.every((w) => nothingYet.get(w.uid)), "with nothing routed yet every wire still gets something to draw");
  const dragged = edit((d) => (d.devices[1].x += 80));
  const midDrag = lib.interimRoutes(dragged, prior);
  const touches = (w, uid) => w.from.deviceUid === uid || w.to.deviceUid === uid;
  const onIt = dragged.wires.filter((w) => touches(w, "z"));
  const elsewhere = dragged.wires.filter((w) => !touches(w, "z") && !("wireUid" in w.from) && !("wireUid" in w.to));
  check(onIt.length > 0 && onIt.every((w) => midDrag.get(w.uid) && midDrag.get(w.uid) !== prior.routes.get(w.uid)), `a wire on the device being dragged follows it at once (${onIt.length} wires)`);
  check(elsewhere.length > 0 && elsewhere.every((w) => midDrag.get(w.uid) === prior.routes.get(w.uid)), `a wire nowhere near it keeps the route it has (${elsewhere.length} wires)`);
  // A wire tied to one that has been redrawn has to be redrawn with it.
  const tieHost = lib.interimRoutes(edit((d) => (d.devices[0].y += 60)), prior);
  check(tieHost.get("w8") !== prior.routes.get("w8"), "a wire tied to one that moved is redrawn too");
  // And a wire you have changed yourself, rather than one a device dragged
  // along: its old route has to be compared with the wire it was, not with the
  // wire it now is, or changing it would leave the old path on screen until the
  // router caught up.
  const curved = lib.interimRoutes(edit((d) => (d.wires[0].route = "curve")), prior);
  check(curved.get("w1") !== prior.routes.get("w1"), "a wire whose route style you changed is drawn again at once");
  const movedEnd = lib.interimRoutes(edit((d) => (d.wires[7].to = { wireUid: "w1", x: 430, y: 1015 })), prior);
  check(movedEnd.get("w8") !== prior.routes.get("w8"), "a wire whose end you moved is drawn again at once");

  // A wire can start on another wire as well as end on one. Sliding such a
  // start along its host moves the wire, and the connection it belongs to is
  // named after the host whatever the coordinates are, so comparing the ends
  // themselves is the only thing that can notice.
  const tied = (x, y) => lib.normalizeDoc({
    devices: [dev("a", "transformer", 200, 400), dev("b", "relay", 1100, 400), dev("c", "zone-controller", 700, 1100)],
    wires: [
      wire("h", "a", "r", "b", "24v"),
      { uid: "s", from: { wireUid: "h", x, y }, to: { deviceUid: "c", terminalId: "r" }, color: "#d92b2b", style: "solid", route: "elbow", label: "" },
    ],
  });
  const atStart = tied(500, 448);
  const slid = tied(800, 448);
  const startRoutes = lib.routeAll(atStart);
  const fromPrior = lib.layoutFrom(atStart, startRoutes.routes);
  const slidStep = lib.routeAll(slid, fromPrior);
  const slidFresh = lib.routeAll(slid);
  check(startRoutes.routes.get("s").d !== slidFresh.routes.get("s").d, "sliding where a wire starts moves it");
  check(slidStep.routes.get("s").d === slidFresh.routes.get("s").d, "sliding where a wire starts re-routes it");
  check(lib.layoutKey(slid) !== lib.layoutKey(atStart), "sliding where a wire starts changes the drawing");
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

  // And the same thing the other way up. A box can be inside out on one axis
  // only - tall enough to survive the clearance it is grown by, narrow enough
  // not to - so a drawing that catches the mistake left to right says nothing
  // about top to bottom. This fuse is turned a quarter turn and mirrored (a
  // shade over size, not under), which leaves a box about 46 across and 96 tall
  // against the widest clearance of 36: wide enough to turn itself inside out
  // side to side, not tall enough to do it top to bottom. The check below says
  // so of the one device this route runs from, and reads the clearance from the
  // router rather than repeating it, so that it keeps its point - rather than
  // quietly losing it - if the clearances ever change.
  const flippedInY = lib.normalizeDoc({
    devices: [
      { uid: "d0", type: "smoke-detector", x: 530, y: 640, label: "", rotation: 270, scale: -1.35 },
      { uid: "d1", type: "fuse", x: 382, y: 290, label: "", rotation: 90, scale: -1.039 },
      { uid: "d2", type: "ball-valve", x: 754, y: 148, label: "", rotation: 0, scale: -1.351 },
    ],
    wires: [{ uid: "w1", from: { deviceUid: "d1", terminalId: "a" }, to: { deviceUid: "d0", terminalId: "alarm" }, color: "#c92a2a", style: "solid", route: "straight", label: "" }],
  });
  const pad = lib.CLEARANCES[0];
  const fuseBox = lib.obstacleBoxes(flippedInY.devices, pad).find((b) => b.uid === "d1");
  const oneAxis = !!fuseBox && fuseBox.top > fuseBox.bottom && fuseBox.left < fuseBox.right;
  check(oneAxis, `the device this route runs from is inside out top to bottom while it is the right way round side to side (at the widest clearance, ${pad})`);
  const wasY = "382,337.794 382,289.794 536,289.794 536,675.1 584,675.1";
  const nowY = lib.routeAll(flippedInY).routes.get("w1").points.map((q) => `${q.x},${q.y}`).join(" ");
  check(nowY === wasY, `a device inside out top to bottom is seen too${nowY === wasY ? "" : `\n     expected ${wasY}\n     got      ${nowY}`}`);
}

// The quick lookup answers "what is near here?" for the search. It has to give
// the same answer as the whole-list scan it replaced, including for the numbers
// a corrupt saved file can hold: one that isn't a number compares false against
// everything, so such an item counts as near anything asked about, and such a
// question counts everything as near. Both halves of the lookup have to agree
// about that, or it finds less than its own filter would keep.
{
  const agrees = (items, probes) => {
    const ix = lib.bucketIndex(items.length, (i) => items[i]);
    const found = (q) => {
      const n = ix.near(q[0], q[1], q[2], q[3]);
      return Array.from(ix.hits.slice(0, n)).join(",");
    };
    const scanned = (q) =>
      items
        .map((e, i) => i)
        .filter((i) => !(items[i][0] > q[2] || items[i][2] < q[0] || items[i][1] > q[3] || items[i][3] < q[1]))
        .join(",");
    return probes.filter((q) => found(q) !== scanned(q));
  };
  // A drawing's worth of items, spread far enough apart to fill a real grid of
  // buckets, with two whose coordinates aren't numbers.
  const spread = [
    [0, 0, 10, 10],
    [500, 500, 520, 520],
    [NaN, NaN, NaN, NaN],
    [2000, 1000, 2100, 1100],
    [NaN, 500, NaN, 520],
    [7900, 7900, 8000, 8000],
    [40, 7000, 60, 7020],
  ];
  const probes = [
    [0, 0, 10, 10],
    [495, 495, 525, 525],
    [1, 1, 2, 2],
    [NaN, NaN, NaN, NaN],
    [NaN, 500, NaN, 520],
    [500, NaN, 520, NaN],
    [7899, 7899, 8001, 8001],
    [3000, 3000, 3000, 3000],
    [-1e308, -1e308, 1e308, 1e308],
    [1e309, 1e309, 1e309, 1e309],
    [-1e309, -1e309, 1e309, 1e309],
    [0, 0, 8000, 8000],
  ];
  // JSON writes NaN and both infinities as `null`, and this block's whole
  // subject is coordinates that aren't numbers, so say which one it was.
  const plainly = (k, v) => (typeof v === "number" && !Number.isFinite(v) ? String(v) : v);
  const wrong = agrees(spread, probes);
  check(wrong.length === 0, `the quick lookup finds what the whole-list scan would (${probes.length} questions)${wrong.length ? `: ${JSON.stringify(wrong, plainly)}` : ""}`);
  // And a drawing too wide to measure, where the whole grid collapses to one
  // bucket: that is the whole-list scan again, so it must answer like one. The
  // last item is a device scaled past what a number can hold, so its edges are
  // at infinity - and the width of the drawing it is in isn't a number at all.
  const huge = [...spread, [-1e308, -1e308, -1e308, -1e308], [1e308, 1e308, 1e308, 1e308], [-Infinity, -Infinity, Infinity, Infinity]];
  const wrongHuge = agrees(huge, probes);
  check(wrongHuge.length === 0, `a drawing too wide to measure is looked up the same way${wrongHuge.length ? `: ${JSON.stringify(wrongHuge, plainly)}` : ""}`);
}

// Which terminal a tap takes. Every device carries a tap target the size of
// its whole box, and its terminals carry one each; drawn in the order the
// devices were placed, a device placed later covered an earlier one's dots, so
// a tap dead centre on a dot that was plainly on screen went to the wrong
// device, and from the wrong terminal. Two dots of their own can overlap too,
// close enough together, and there the nearest one has to win.
{
  const relay = lib.DEVICE_BY_TYPE.get("relay");
  const ids = relay.terminals.map((t) => t.id);
  const place = (uid, x, y, scale = 1) => ({ uid, type: "relay", x, y, label: "", rotation: 0, scale });
  const a = place("a", 400, 400);
  const aDot = lib.terminalPoint(a, relay, ids[0]);
  const bDotAtOrigin = lib.terminalPoint(place("b", 0, 0), relay, ids[1]);
  // b is placed second, so it is drawn over a - and its second dot sits six
  // units from a's first one, well inside a finger.
  const b = place("b", aDot.x + 6 - bDotAtOrigin.x, aDot.y - bDotAtOrigin.y);
  const both = [a, b];
  const onA = lib.aimAt(both, aDot);
  check(
    onA?.kind === "terminal" && onA.deviceUid === "a" && onA.terminalId === ids[0],
    "a tap dead centre on one device's dot takes that dot, not the device drawn over it",
  );
  const nearerB = lib.aimAt(both, { x: aDot.x + 4, y: aDot.y });
  check(nearerB?.deviceUid === "b" && nearerB.terminalId === ids[1], "and a tap nearer the other dot takes that one");
  check(lib.aimAt(both, { x: 40000, y: 40000 }) === null, "a tap nowhere near a device or a dot takes neither");
  // Straight out from the dot, away from the body, so no other dot is nearer.
  const out = (d, scale) => {
    const dev = place("s", 0, 0, scale);
    const q = lib.terminalPoint(dev, relay, ids[0]);
    const len = Math.hypot(q.x, q.y) || 1;
    return lib.aimAt([dev], { x: q.x + (q.x / len) * d, y: q.y + (q.y / len) * d });
  };
  check(
    out(lib.TERMINAL_REACH - 2, 1)?.terminalId === ids[0] && out(lib.TERMINAL_REACH + 4, 1) === null,
    `a tap within ${lib.TERMINAL_REACH} of a dot counts and one past it does not`,
  );
  check(out(6, 0.25) === null && out(3, 0.25)?.terminalId === ids[0], "and a device drawn small has a smaller dot to hit");

  // The reach a dot is given must not be taken out of the device drawn over
  // it. Duplicate lands the copy thirty units down and across, on top of the
  // original: pressing the copy's own body picked up the original instead, and
  // the saved file recorded the original in a place nobody had put it.
  const orig = place("a", 400, 400);
  const copy = place("b", 430, 430);
  const pair = [orig, copy];
  const press = lib.aimAt(pair, { x: 455, y: 445 });
  check(press?.kind === "device" && press.deviceUid === "b", "a press on the copy's body picks up the copy, not the original beneath it");
  // The other half of the same rule: where a dot of the original is painted
  // inside the copy's box, a tap aimed at it is still that dot's. That is what
  // the layer of terminals above every device was for.
  const underDot = lib.terminalPoint(orig, relay, "no");
  const onUnderDot = lib.aimAt(pair, underDot);
  check(
    lib.insideBox(underDot, lib.deviceBox(copy, relay), 0) && onUnderDot?.deviceUid === "a" && onUnderDot.terminalId === "no",
    "but a dot of the original painted inside the copy's box still takes a tap aimed at it",
  );
  const box = lib.deviceBox(copy, relay);
  const wrong = [];
  const counts = { copy: 0, copyDot: 0, origDot: 0 };
  for (let x = Math.ceil(box.left); x <= box.right; x += 3)
    for (let y = Math.ceil(box.top); y <= box.bottom; y += 3) {
      const at = { x, y };
      const got = lib.aimAt(pair, at);
      if (got?.kind === "device" && got.deviceUid === "b") counts.copy++;
      else if (got?.kind === "terminal" && got.deviceUid === "b") counts.copyDot++;
      else if (got?.kind === "terminal") {
        const q = lib.terminalPoint(orig, relay, got.terminalId);
        if (Math.hypot(q.x - x, q.y - y) <= lib.TERMINAL_DOT) counts.origDot++;
        else wrong.push([x, y, "a dot of the original it is not on"]);
      } else wrong.push([x, y, got ? `a drag of ${got.deviceUid}` : "nothing at all"]);
    }
  check(
    wrong.length === 0,
    `every press inside the copy's box belongs to the copy, or to a dot of the original's painted there${wrong.length ? `: ${JSON.stringify(wrong.slice(0, 4))}` : ` (${counts.copy} the copy, ${counts.copyDot} its dots, ${counts.origDot} on the original's dots)`}`,
  );
}

// Two changes that each waited before they landed. Both are built from the
// drawing as it is when they land: tap the trash on one device and then on
// another while the first is still waiting for the wire routes, and a change
// built from a drawing read before the wait put the first device back - on
// screen and in the saved file, with nothing said.
{
  const twoDevices = { devices: [{ uid: "p" }, { uid: "q" }], wires: [] };
  // Guarded the way deleteSelection guards it: a change that finds its device
  // already gone hands back the drawing untouched.
  const drop = (uid) => (d) => (d.devices.some((v) => v.uid === uid) ? { ...d, devices: d.devices.filter((v) => v.uid !== uid) } : d);
  let st = lib.initialHistory(twoDevices);
  st = lib.historyReducer(st, { type: "commit", update: drop("p") });
  st = lib.historyReducer(st, { type: "commit", update: drop("q") });
  check(st.doc.devices.length === 0, `two changes that each waited both land (${st.doc.devices.length} device(s) left of 2)`);
  check(st.past.length === 2 && st.past[1].devices.length === 1, "each gets its own undo step, back through what the other did");
  const repeat = lib.historyReducer(st, { type: "commit", update: drop("q") });
  check(repeat === st, "a change that finds its work already done records nothing, so Undo doesn't go dead");
  const plain = lib.historyReducer(lib.initialHistory(twoDevices), { type: "commit", doc: { devices: [], wires: [] } });
  check(plain.doc.devices.length === 0 && plain.past.length === 1, "a change given outright still works");
}

// Word from the worker that it is still alive. Its thread is inside routeAll
// and answers nothing else until that returns, so the only sign of life it can
// give is a word after each wire. Without it the page cannot tell a worker
// working from a worker gone, and a gone one was waited on for ever.
{
  const panel = lib.normalizeDoc({
    devices: [
      { uid: "x", type: "transformer", x: 200, y: 900, label: "", rotation: 0, scale: 1 },
      { uid: "z", type: "zone-controller", x: 900, y: 300, label: "", rotation: 0, scale: 1 },
      { uid: "t", type: "pelican-ta1", x: 1500, y: 600, label: "", rotation: 0, scale: 1 },
    ],
    wires: [
      { uid: "w1", from: { deviceUid: "x", terminalId: "r" }, to: { deviceUid: "z", terminalId: "r" }, color: "#000", style: "solid", route: "elbow", label: "" },
      { uid: "w2", from: { deviceUid: "x", terminalId: "c" }, to: { deviceUid: "z", terminalId: "c" }, color: "#000", style: "solid", route: "elbow", label: "" },
      { uid: "w3", from: { deviceUid: "z", terminalId: "r" }, to: { deviceUid: "t", terminalId: "r" }, color: "#000", style: "solid", route: "elbow", label: "" },
    ],
  });
  const seen = [];
  const out = lib.routeAll(panel, undefined, (done, total) => seen.push(`${done}/${total}`));
  check(
    seen.length === panel.wires.length && seen.at(-1) === `${panel.wires.length}/${panel.wires.length}`,
    `routing says where it has got to after every wire (${seen.join(" ")})`,
  );
  const prior = { devices: panel.devices, wires: panel.wires, routes: out.routes };
  const again = [];
  lib.routeAll(panel, prior, (done) => again.push(done));
  check(again.length === 0, "and says nothing for wires it did not have to work out again");

  // Now the worker's own file, on a stand-in thread.
  thread.posts.length = 0;
  thread.onmessage({ data: { id: 9, doc: panel, prior: { devices: [], wires: [], routes: new Map() } } });
  const posts = thread.posts;
  const answers = posts.filter((m) => m.routes);
  check(
    posts.length > 1 && !posts[0].routes && posts.every((m) => m.id === 9),
    `the worker says the job arrived before it starts on it (${posts.length} messages, all for job 9)`,
  );
  check(
    posts.length === panel.wires.length + 2 && answers.length === 1 && posts.at(-1) === answers[0],
    `then a word for each wire and the answer last (${posts.map((m) => (m.routes ? "answer" : `${m.done}/${m.total}`)).join(" ")})`,
  );
  check(answers[0].routes.size === panel.wires.length, `and the answer carries every wire (${answers[0].routes.size} of ${panel.wires.length})`);
  delete globalThis.self; // the thread it ran on is gone again
}

// The area the drawing covers. One end of one wire holding a number that isn't
// a real one used to cost the whole sheet: the area came out Infinity wide, so
// Fit, both zoom buttons and pan did nothing and the exported SVG named a size
// no viewer opens. This app's own save can't write such a file - Infinity goes
// out as null and is dropped on load - but a hand-edited one, or one another
// tool wrote, can, so the premise is checked first.
{
  const wire = (uid, from, to) => ({ uid, from, to, color: "#000", style: "solid", route: "elbow", label: "" });
  const sheet = (wires) =>
    lib.normalizeDoc({
      devices: [{ uid: "d0", type: "relay", x: 200, y: 200, label: "", rotation: 0, scale: 1 }],
      wires,
    });
  const good = wire("w1", { x: 100, y: 100 }, { x: 500, y: 300 });
  const bad = wire("w2", { x: 120, y: 160 }, { x: 1e999, y: 1e999 });
  const withBad = sheet([good, bad]);
  const noRoutes = new Map();
  check(
    withBad.wires.length === 2 && !Number.isFinite(withBad.wires[1].to.x),
    "a wire end that isn't a real number does survive being loaded (so the area has to cope with one)",
  );
  const b = lib.docBounds(withBad, noRoutes);
  const plain = lib.docBounds(sheet([good]), noRoutes);
  check(
    Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.w) && Number.isFinite(b.h),
    `the area stays a real size with such an end in the drawing (${Math.round(b.w)} by ${Math.round(b.h)})`,
  );
  check(
    b.x === plain.x && b.y === plain.y && b.w === plain.w && b.h === plain.h,
    "and it is the area the rest of the drawing covers: the unusable end counts for nothing",
  );
  check(b.x <= 54 && b.x + b.w >= 546 && b.y + b.h >= 346, "which still takes in both ends of the wire beside it");
  const allBad = sheet([wire("w3", { x: 1e999, y: 0 }, { x: 0, y: 1e999 })]);
  const none = lib.docBounds({ devices: [], wires: allBad.wires }, noRoutes);
  check(none.w === 800 && none.h === 600, "a drawing with nothing placeable in it falls back to a plain sheet");
}

// Deleting a wire leaves any wire tied onto it with a free end, which is
// written where the tie is drawn. It has to come from routes that match the
// drawing: taken from the rough paths shown while a move is still being worked
// out, the end landed about a hundred units along its host, in the saved file.
{
  const wire = (uid, from, to) => ({ uid, from, to, color: "#000", style: "solid", route: "elbow", label: "" });
  const host = wire("w1", { x: 0, y: 0 }, { x: 400, y: 0 });
  const tie = wire("w2", { wireUid: "w1", x: 1, y: 2 }, { x: 300, y: 90 });
  const drawn = new Map([
    ["w1", { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }],
    ["w2", { a: { x: 170, y: 0 }, b: { x: 300, y: 90 } }],
  ]);
  check(lib.hasTies([tie]) && !lib.hasTies([host]), "a wire tied onto another is told apart from one that isn't");
  const orphaned = lib.pinTies([tie], drawn);
  check(
    !("wireUid" in orphaned[0].from) && orphaned[0].from.x === 170 && orphaned[0].from.y === 0,
    `with its host gone the tie is left loose where it was drawn (${orphaned[0].from.x}, ${orphaned[0].from.y}), not where it was first put (1, 2)`,
  );
  const kept = lib.pinTies([host, tie], drawn);
  check(kept[1].from.wireUid === "w1" && kept[1].from.x === 170, "with its host still there it stays tied on, at the point it is drawn");
  const unrouted = lib.pinTies([tie], new Map());
  check(unrouted[0].from.x === 1 && unrouted[0].from.y === 2, "and a wire with no route to go by is left exactly as it was");
}

// What the owner is told when this browser's storage can't be read. Whatever
// goes wrong there reaches them as a message on screen, and the browser's own
// words - "The operation is insecure", "Unexpected token < in JSON at position
// 0" - say nothing about their drawing or what to do about it. A save must also
// never write over saved work that merely couldn't be read this time.
{
  const as = (impl) => Object.defineProperty(globalThis, "localStorage", { value: impl, configurable: true, writable: true });
  const failed = (fn) => {
    try {
      fn();
      return null;
    } catch (err) {
      return err.message;
    }
  };
  const insecure = () => {
    const e = new Error("The operation is insecure.");
    e.name = "SecurityError";
    throw e;
  };
  as({ getItem: insecure, setItem: insecure });
  let msg = failed(() => lib.store.readLibrary());
  check(
    !!msg && /Export/.test(msg) && !/insecure/i.test(msg),
    `storage this browser won't let us read is reported in the app's own words ("${String(msg).slice(0, 48)}...")`,
  );
  let wrote = 0;
  as({ getItem: () => "{ not a library", setItem: () => (wrote += 1) });
  msg = failed(() => lib.store.saveDiagram(1, "Panel", { devices: [], wires: [] }));
  check(!!msg && /Export/.test(msg) && !/JSON|token/i.test(msg), `and so is saved data that can't be read ("${String(msg).slice(0, 48)}...")`);
  check(wrote === 0, "which is refused rather than written over");
  as({ getItem: () => null, setItem: () => (wrote += 1) });
  check(lib.store.readLibrary().diagrams.length === 1, "a browser with nothing saved yet reads as one empty diagram");
  delete globalThis.localStorage;
}

// The routing hook, run for real. It is the one layer where a single line can
// put a wrong drawing on the screen and in the exported file with nothing to
// show for it: which layout is served from the store, what starting point the
// router is handed, whether a drawing is routed while a device is held, whether
// a late answer for a drawing we have moved on from is thrown away. None of
// that is visible to a check that reads the file, so the hook is built against
// a stand-in for React (scripts/hookRuntime.mjs) and driven here.
{
  const workers = [];
  globalThis.URL.createObjectURL ??= () => "blob:stand-in";
  globalThis.requestAnimationFrame ??= (fn) => fn();
  globalThis.Worker = class {
    constructor() {
      this.sent = [];
      this.stopped = false;
      workers.push(this);
    }
    postMessage(m) {
      this.sent.push(m);
    }
    terminate() {
      this.stopped = true;
    }
  };

  const dev = (uid, type, x, y, extra = {}) => ({ uid, type, x, y, label: "", rotation: 0, scale: 1, ...extra });
  const wire = (uid, a, at, b, bt, extra = {}) => ({
    uid, from: { deviceUid: a, terminalId: at }, to: { deviceUid: b, terminalId: bt },
    color: "#d92b2b", style: "solid", route: "elbow", label: "", ...extra,
  });
  /** One panel, with the relay wherever we put it. Eight wires, so it goes to
   *  the worker rather than being worked out on the spot. */
  const panel = (relayX) => lib.normalizeDoc({
    devices: [
      dev("x", "transformer", 200, 900, { scale: 1.4 }),
      dev("z", "zone-controller", 900, 300),
      dev("r", "relay", relayX, 980, { rotation: 90 }),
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
  const draw = (doc, held = false) => hookLib.render(() => hookLib.useWireRoutes(doc, held));
  const posted = () => workers.at(-1)?.sent.at(-1) ?? null;
  const jobs = () => workers.reduce((n, w) => n + w.sent.length, 0);
  /** Answer a job the way the worker would have. */
  const answer = (job) => {
    const { routes, usage } = lib.routeAll(job.doc, job.prior);
    workers.at(-1).onmessage({ data: { id: job.id, routes, usage } });
  };

  const home = panel(1100);
  const nudged = panel(1250);
  const further = panel(1400);

  let out = draw(home);
  check(out.ready === false && jobs() === 1, "a drawing is sent off to be routed, and isn't called finished until it comes back");
  check(posted().prior === null, "the first drawing of all is routed from nothing");
  check(out.routes.size === home.wires.length, `every wire has something to draw in the meantime (${out.routes.size} of ${home.wires.length})`);
  answer(posted());
  out = draw(home);
  const stable = out.routes;
  check(out.ready === true && stable.size === home.wires.length, "what comes back is what goes on screen");

  // Move one device. The starting point the router is handed has to be the
  // drawing those routes were worked out from, not the one now being drawn.
  out = draw(nudged);
  const moveJob = posted();
  check(
    !!moveJob.prior && moveJob.prior.devices === home.devices && moveJob.prior.wires === home.wires && moveJob.prior.routes === stable,
    "a moved device is routed from the drawing the routes on screen came from",
  );

  // The same starting point decides what is on screen until the answer comes.
  // Measure against the drawing being drawn now instead and nothing looks
  // moved, so every wire is left behind: on the phone the symbol follows your
  // finger with its wires still hanging at the old spot.
  const onR = new Set(nudged.wires.filter((w) => w.from.deviceUid === "r" || w.to.deviceUid === "r").map((w) => w.uid));
  const kept = nudged.wires.filter((w) => !onR.has(w.uid) && out.routes.get(w.uid) === stable.get(w.uid)).length;
  const redrawn = [...onR].filter((u) => out.routes.get(u) && out.routes.get(u) !== stable.get(u)).length;
  check(
    onR.size > 0 && redrawn === onR.size && kept === nudged.wires.length - onR.size,
    `while the answer is awaited the wires on the device that moved are redrawn and the rest are left alone (${redrawn} of ${onR.size} redrawn, ${kept} kept)`,
  );

  // Put it back where it was. That layout has been routed before, so it comes
  // straight back out of the store rather than being worked out again.
  answer(posted());
  out = draw(nudged);
  check(out.ready === true, "the moved drawing settles too");
  const sofar = jobs();
  out = draw(home);
  check(out.ready === true && out.routes === stable && jobs() === sofar, "a drawing routed before comes back from the store, not from the router");

  // Work for a drawing we have moved on from is stopped rather than left
  // running, and its answer is thrown away if it arrives anyway: it would
  // otherwise replace good routes with another drawing's, and nothing would
  // ever ask for the good ones again.
  out = draw(further);
  const abandoned = posted();
  out = draw(home);
  check(workers.at(-1).stopped === true, "work for a drawing we have moved on from is stopped");
  answer(abandoned);
  out = draw(home);
  check(out.ready === true && out.routes === stable, "an answer for a drawing we have moved on from is thrown away");

  // Two drawings in a row, the first still out being routed: the first one's
  // work is stopped rather than left to finish ahead of the second, which would
  // make the one you are waiting for queue behind one you no longer want.
  const fresh = panel(1550);
  out = draw(fresh);
  const overtaken = workers.at(-1);
  check(overtaken.sent.length === 1 && overtaken.stopped === false, "a drawing never seen before is sent off to the worker");
  out = draw(panel(1700));
  check(
    overtaken.stopped === true && workers.at(-1) !== overtaken && jobs() === sofar + 3,
    "a drawing overtaken before it is finished has its work stopped, not left to queue ahead of the next one",
  );
  answer(posted());

  // Nothing is routed while a device is being held. That is what keeps a drag
  // smooth on a big panel, and it is a rule in the project's own notes.
  const beforeDrag = jobs();
  out = draw(further, true);
  check(jobs() === beforeDrag && out.ready === false, "a drawing isn't routed while a device is being dragged");
  out = draw(further);
  check(jobs() === beforeDrag + 1, "it is routed as soon as the device is let go");

  // An export waits for the finished routes rather than writing out the rough
  // ones, and is let go the moment they arrive.
  let handed = null;
  const waiting = out.whenReady(10_000).then((v) => (handed = v));
  check(handed === null && out.ready === false, "an export asked for before the routes are finished waits");
  answer(posted());
  out = draw(further);
  await waiting;
  check(handed === true && out.ready === true, "and is handed them as soon as they arrive");

  // A drawing small enough to work out on the spot still has to stop what the
  // worker was doing. Left running it kept a core busy for an answer nobody
  // would use, and the page went on counting the worker as working - which is
  // the very thing an export waits on.
  const little = lib.normalizeDoc({
    devices: [dev("x", "transformer", 200, 900), dev("z", "zone-controller", 900, 300)],
    wires: [wire("s1", "x", "r", "z", "r")],
  });
  out = draw(panel(2100));
  const grinding = workers.at(-1);
  out = draw(little);
  check(
    grinding.stopped === true && out.ready === true,
    "a drawing worked out on the spot stops the worker rather than leaving it grinding on a drawing nobody wants",
  );

  // A worker can die without a word - killed for memory, or the page put to
  // sleep by the phone - and it can't be asked whether it is alive, because
  // while it routes it answers nothing at all. So it reports after every wire,
  // and silence means the page takes the work back. Left as it was, the page
  // waited on a worker that was never going to answer: the wires stayed rough
  // for ever and every export quietly produced nothing, with no message.
  const clock = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const timers = new Map();
  let ticket = 0;
  globalThis.setTimeout = (fn, ms) => timers.set((ticket += 1), { fn, ms }) && ticket;
  globalThis.clearTimeout = (id) => timers.delete(id);
  const armed = (ms) => [...timers.values()].filter((t) => t.ms === ms).length;
  /** Fire the timer set for `ms`. Spent either way, as it would be in a browser. */
  const fire = (ms) => {
    const found = [...timers.entries()].find(([, t]) => t.ms === ms);
    if (!found) throw new Error(`nothing is waiting ${ms}ms`);
    timers.delete(found[0]);
    found[1].fn();
  };
  try {
    const dead = panel(2300);
    out = draw(dead);
    const job = posted();
    const lost = workers.at(-1);
    check(armed(hookLib.FIRST_WORD) === 1 && out.ready === false, "a job sent off to the worker is watched for word that it arrived");

    // It says it has a wire done: still alive, so it is given the longer wait.
    lost.onmessage({ data: { id: job.id, done: 3, total: 8 } });
    check(out.ready === false, "a word from the worker is not mistaken for the answer");
    check(armed(hookLib.FIRST_WORD) === 0 && armed(hookLib.QUIET) === 1, "and the watch is set again, for as long as one wire may take");

    // Then it goes quiet. The page does the work itself rather than wait.
    fire(hookLib.QUIET);
    out = draw(dead);
    const mine = lib.routeAll(job.doc, job.prior);
    const same = dead.wires.filter((w) => out.routes.get(w.uid)?.d === mine.routes.get(w.uid)?.d).length;
    check(out.ready === true && lost.stopped === true, "a worker that goes quiet is given up on and the drawing is finished by the page itself");
    check(
      same === dead.wires.length,
      `and the routes that reach the screen are the real ones, not the rough paths (${same} of ${dead.wires.length} wires)`,
    );
    check(timers.size === 0, "nothing is left watching a job the page took back");

    // And the same after an answer that does arrive: a watch left running
    // would fire a minute later and route the whole drawing again for nothing.
    const settled = panel(2500);
    out = draw(settled);
    const late = posted();
    const answering = workers.at(-1);
    answering.onmessage({ data: { id: late.id, done: 1, total: 8 } });
    const mid = timers.size;
    answer(late);
    out = draw(settled);
    check(out.ready === true && mid === 1 && timers.size === 0, "nothing is left watching a job the worker answered either");

    // An answer that has arrived is handed to whoever is waiting a frame
    // later, so the drawing is painted before an export reads it off the
    // screen. A wait must not give up in that gap: nothing is being worked out
    // at that instant, though the answer is already in, and the export was
    // refused with "still working out the wire routes" while the finished
    // drawing sat on screen.
    const frame = { fns: [], raf: globalThis.requestAnimationFrame };
    globalThis.requestAnimationFrame = (fn) => frame.fns.push(fn);
    try {
      const gap = panel(2700);
      out = draw(gap);
      let given = "nothing";
      const asked = out.whenReady(10_000).then((v) => (given = v));
      answer(posted());
      fire(10_000);
      await null;
      check(given === "nothing", "a wait is not refused in the moment between the answer arriving and being handed on");
      out = draw(gap);
      frame.fns.splice(0).forEach((fn) => fn());
      await asked;
      check(given === true && out.ready === true, "and it is handed the finished routes a frame later, as it should be");
    } finally {
      globalThis.requestAnimationFrame = frame.raf;
    }

    // A worker gone quiet is taken over by the page - but not while a device is
    // being held. Routing a whole panel on the spot with the finger down stops
    // the symbol following it, which reads as the app having frozen. The watch
    // is set again instead, and letting go starts a fresh job anyway.
    const heldDoc = panel(2900);
    out = draw(heldDoc);
    const held = workers.at(-1);
    const quiet = posted();
    held.onmessage({ data: { id: quiet.id, done: 1, total: 8 } });
    out = draw(heldDoc, true);
    fire(hookLib.QUIET);
    out = draw(heldDoc, true);
    check(out.ready === false && held.stopped === false, "a quiet worker is not taken over while a device is being held");
    check(armed(hookLib.FIRST_WORD) === 1, "the watch is set again instead, to look once more in a moment");
    const sofarHeld = jobs();
    out = draw(heldDoc);
    check(held.stopped === true && jobs() === sofarHeld + 1, "and letting go of the device starts the work again");
    answer(posted());
    out = draw(heldDoc);
    check(out.ready === true && timers.size === 0, "nothing is left watching once that answer arrives");
  } finally {
    globalThis.setTimeout = clock.setTimeout;
    globalThis.clearTimeout = clock.clearTimeout;
  }
  hookLib.unmount();
}

// ---------- the Pelican bus ----------
// What the menu command adds. The wires themselves are ordinary, so the risk
// here is in which terminals get joined: a bus that misses a device is a job
// that doesn't talk, and a second wire laid over one that's already there is
// invisible on the drawing and wrong on the sheet.
{
  const pelican = lib.DEVICES.filter((d) => d.category === "Pelican");
  const missing = pelican.filter((d) => !lib.busTerminalId(d, "d"));
  check(pelican.length >= 8 && missing.length === 0, `every Pelican device has a D terminal (${pelican.length} devices) ${missing.map((d) => d.type).join(", ")}`);
  const pearl = lib.DEVICE_BY_TYPE.get("pelican-pearl");
  check(
    lib.busTerminalId(pearl, "d") === "d-upper" && lib.busTerminalId(pearl, "r") === "r-upper" && lib.busTerminalId(pearl, "c") === "c-upper",
    "the Pearl's bus terminals are the block at the upper right, not the middle one",
  );
  check(lib.busTerminalId(lib.DEVICE_BY_TYPE.get("thermostat"), "d") === null, "a device with no D is not on the bus");

  const dev = (uid, type, x, y) => ({ uid, type, x, y, label: "", rotation: 0, scale: 1 });
  const three = {
    devices: [dev("zc", "zone-controller", 0, 0), dev("tc", "pelican-tc1", 900, 0), dev("pl", "pelican-pearl", 1800, 0)],
    wires: [],
  };
  const ends = (w) => `${w.from.deviceUid}.${w.from.terminalId}->${w.to.deviceUid}.${w.to.terminalId}`;
  const added = lib.busWires(three, ["d"]);
  check(added.map(ends).join(" ") === "zc.d->tc.d tc.d->pl.d-upper", `the D bus is a run between the Pelican devices: ${added.map(ends).join(" ")}`);
  check(
    added.every((w) => w.color === lib.BUS_LINES[0].color && w.style === "solid" && w.route === "elbow" && w.label === ""),
    "they are ordinary wires, in the D color",
  );
  check(new Set(added.map((w) => w.uid)).size === 2, "each new wire has its own uid");

  // Every end names a terminal that is really there, which is what a route and
  // an export need: one that isn't would leave a wire going nowhere.
  const placed = { ...three, wires: added };
  const lost = added.flatMap((w) => [w.from, w.to]).filter((e) => {
    const d = placed.devices.find((x) => x.uid === e.deviceUid);
    return !lib.terminalPoint(d, lib.DEVICE_BY_TYPE.get(d.type), e.terminalId);
  });
  check(lost.length === 0, "every end of a bus wire is a terminal that exists");
  check(lib.routeAll(placed).routes.size === 2, "and the router draws them");

  check(lib.busWires(placed, ["d"]).length === 0, "run twice, it adds nothing the second time");
  check(lib.busWires({ ...three, devices: three.devices.slice(0, 1) }, ["d"]).length === 0, "one Pelican device on its own gets no wire");
  check(lib.busWires({ devices: [], wires: [] }, ["d"]).length === 0, "an empty drawing gets no wire");

  // Devices that aren't Pelican are left alone, wherever they sit.
  const mixed = {
    devices: [...three.devices, dev("th", "thermostat", 900, 400), dev("rl", "relay", 450, 400)],
    wires: [],
  };
  const mixedAdded = lib.busWires(mixed, ["d"]);
  check(
    mixedAdded.length === 2 && !mixedAdded.flatMap((w) => [w.from.deviceUid, w.to.deviceUid]).some((u) => u === "th" || u === "rl"),
    "a thermostat and a relay in the middle of it are not on the bus",
  );

  // A pair wired by hand is left as it is, and the rest of the run still joins
  // up: two wires' worth of work becomes one.
  const byHand = {
    ...three,
    wires: [wire("hand", { deviceUid: "zc", terminalId: "d" }, { deviceUid: "tc", terminalId: "d" })],
  };
  const afterHand = lib.busWires(byHand, ["d"]);
  check(afterHand.length === 1 && ends(afterHand[0]) === "tc.d->pl.d-upper", `a pair already wired by hand is left alone: ${afterHand.map(ends).join(" ")}`);

  // Wired the long way round: the two ends of the run are joined, the middle
  // isn't. One wire closes it, and nothing is laid twice.
  const roundabout = {
    ...three,
    wires: [wire("far", { deviceUid: "zc", terminalId: "d" }, { deviceUid: "pl", terminalId: "d-upper" })],
  };
  const afterRound = lib.busWires(roundabout, ["d"]);
  check(afterRound.length === 1, `a run already closed at the far end only needs one more wire: ${afterRound.map(ends).join(" ")}`);
  check(lib.busWires({ ...roundabout, wires: [...roundabout.wires, ...afterRound] }, ["d"]).length === 0, "and then nothing");

  // The Pearl carries each line on more than one block, and they are the same
  // point: a run landed on its middle D is already on the bus.
  check(lib.busTerminalIds(pearl, "d").join(",") === "d-upper,d-middle", `the Pearl's D terminals: ${lib.busTerminalIds(pearl, "d").join(",")}`);
  check(lib.busTerminalIds(lib.DEVICE_BY_TYPE.get("pelican-tc1"), "d").join(",") === "d", "a device with one D has one");
  const middle = {
    ...three,
    wires: [wire("mid", { deviceUid: "tc", terminalId: "d" }, { deviceUid: "pl", terminalId: "d-middle" })],
  };
  const afterMiddle = lib.busWires(middle, ["d"]);
  check(
    afterMiddle.length === 1 && ends(afterMiddle[0]) === "zc.d->tc.d",
    `a Pearl wired by hand at its middle D is not wired a second time at its upper one: ${afterMiddle.map(ends).join(" ")}`,
  );
  const bothPearls = {
    devices: [dev("p1", "pelican-pearl", 0, 0), dev("p2", "pelican-pearl", 1200, 0)],
    wires: [wire("mm", { deviceUid: "p1", terminalId: "d-middle" }, { deviceUid: "p2", terminalId: "d-middle" })],
  };
  check(lib.busWires(bothPearls, ["d"]).length === 0, "two Pearls already run middle to middle get no second run");

  // A wire tied onto a bus wire carries the bus with it, so the command can see
  // that the device at its far end is already on.
  const tied = {
    ...three,
    wires: [
      wire("t1", { deviceUid: "zc", terminalId: "d" }, { x: 600, y: 300 }),
      wire("t2", { wireUid: "t1", x: 400, y: 200 }, { deviceUid: "tc", terminalId: "d" }),
    ],
  };
  check(lib.busWires(tied, ["d"]).length === 1, "a device reached through a wire tied onto another is already on the bus");

  // The run follows where the devices are, not the order they were placed in.
  const shuffled = { ...three, devices: [three.devices[2], three.devices[0], three.devices[1]] };
  check(lib.busWires(shuffled, ["d"]).map(ends).join(" ") === added.map(ends).join(" "), "the same drawing gives the same run whatever order the devices were placed in");

  // All three lines: the same run, three times over, each in its own color.
  const all = lib.busWires(three, ["d", "r", "c"]);
  check(all.length === 6, `D, R and C together give three runs (${all.length} wires)`);
  check(
    all.map(ends).join(" ") === "zc.d->tc.d tc.d->pl.d-upper zc.r->tc.r tc.r->pl.r-upper zc.c->tc.c tc.c->pl.c-upper",
    `each line runs between its own terminals: ${all.map(ends).join(" ")}`,
  );
  // With D already run, asking for all three adds only what is missing.
  const dOnly = { ...three, wires: lib.busWires(three, ["d"]) };
  const rest = lib.busWires(dOnly, ["d", "r", "c"]);
  check(
    rest.length === 4 && rest.every((w) => w.from.terminalId[0] !== "d"),
    `D already run, R and C fill in around it: ${rest.map(ends).join(" ")}`,
  );
  check(lib.busWires({ ...dOnly, wires: [...dOnly.wires, ...rest] }, ["d", "r", "c"]).length === 0, "and then all three are done");

  const byLine = new Map(lib.BUS_LINES.map((l) => [l.id, l.color]));
  check(
    all.every((w) => w.color === byLine.get(w.from.terminalId.split("-")[0])),
    "and each run is in its line's color",
  );
}

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed");
