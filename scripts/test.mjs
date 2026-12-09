// Quick checks for the parts with real logic. Run with: npm test
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = `
  export * from "./src/lib/router.js";
  export * from "./src/lib/diagram.js";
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
check(lib.layoutKey(sample) === lib.layoutKey({ ...sample, wires: sample.wires.map((w) => ({ ...w, color: "#f00", label: "x" })) }), "color/label changes don't trigger rerouting");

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
  check(lib.colorAtTerminal(ws, { deviceUid: "b", terminalId: "24v" }) === "#d92b2b", "terminal with a wire gives its color");
  check(lib.colorAtTerminal(ws, { deviceUid: "b", terminalId: "c" }) === null, "empty terminal gives no color");
  check(lib.colorAtTerminal(ws, { x: 0, y: 0 }) === null, "free end gives no color");
}

// Exports.
check(lib.fileName("Unit 3/4: RTU #2", "svg") === "Unit 34 RTU 2.svg", "file names are made safe");
check(lib.pngScale(1000, 1000) === 2 && lib.pngScale(6000, 6000) * 6000 * lib.pngScale(6000, 6000) * 6000 <= 16_000_001, "PNG size stays within phone limits");
check(lib.parseDiagramFile(JSON.stringify({ devices: [], wires: [] }), "x").length === 1, "bare diagram JSON imports");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed");
