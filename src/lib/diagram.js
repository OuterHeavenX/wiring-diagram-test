// Diagram data shapes and clean-up of saved data.
//
// A diagram ("doc") looks like:
//   {
//     devices: [{ uid, type, x, y, label, rotation, scale }],
//     wires:   [{ uid, from, to, color, style, route, label }]
//   }
// A wire end is { deviceUid, terminalId } (a terminal), { wireUid, x, y }
// (tied onto another wire, at the point on it nearest x,y) or a free point
// { x, y }.
// style is "solid" | "dashed"; route is "elbow" | "straight" | "curve".

export const EMPTY_DOC = Object.freeze({ devices: [], wires: [] });

export const WIRE_COLORS = [
  { name: "Red (R)", value: "#d92b2b" },
  { name: "Black", value: "#22262b" },
  { name: "Blue (C)", value: "#1c6dd9" },
  { name: "Yellow (Y)", value: "#e6a817" },
  { name: "Green (G)", value: "#1e9e4a" },
  { name: "White (W)", value: "#f2f2f2" },
  { name: "Orange (O)", value: "#e8590c" },
  { name: "Brown", value: "#8a5a2b" },
  { name: "Purple", value: "#7b3fd4" },
];

export function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

// Terminal ids that changed in older versions of the app.
const RELAY_RENAMES = { a1: "24v", a2: "coil-c", com: "contact-c" };
const WIRING_MODULE_RENAMES = {
  "r-thermostat": "r",
  "c-thermostat": "c",
  "d-thermostat": "d",
  "r-equipment": "r",
  "c-equipment": "c",
  "y-equipment": "y",
  "w-equipment": "w",
  "g-equipment": "g",
  "w2-equipment": "w2",
  "y2-equipment": "y2",
};
const WIRING_MODULE_REMOVED = new Set(["dh-equipment", "hu-equipment"]);

const num = (v, fallback) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const isObj = (v) => !!v && typeof v === "object";

function cleanEnd(end) {
  if (!isObj(end)) return null;
  if (typeof end.deviceUid === "string" && typeof end.terminalId === "string")
    return { deviceUid: end.deviceUid, terminalId: end.terminalId };
  if (typeof end.x === "number" && typeof end.y === "number")
    return typeof end.wireUid === "string" ? { wireUid: end.wireUid, x: end.x, y: end.y } : { x: end.x, y: end.y };
  return null;
}

/**
 * Wire ends tied onto a wire that no longer exists become free points where
 * they were, so deleting a wire never deletes the wires tied to it.
 */
/** True if any wire is tied onto another one. */
export const hasTies = (wires) => wires.some((w) => "wireUid" in w.from || "wireUid" in w.to);

/**
 * Write every tied end where it is drawn now, then let go of the ties whose
 * host wire has gone, which leaves those ends loose exactly where they were.
 * The routes handed in have to match the drawing: from the rough paths shown
 * while a move is still being worked out, this wrote the end about a hundred
 * units along its host - saved, and still there after a reload.
 */
export function pinTies(wires, routes) {
  return detachLooseTies(
    wires.map((w) => {
      const r = routes.get(w.uid);
      if (!r || !hasTies([w])) return w;
      const pin = (end, p) => ("wireUid" in end ? { ...end, x: p.x, y: p.y } : end);
      return { ...w, from: pin(w.from, r.a), to: pin(w.to, r.b) };
    }),
  );
}

export function detachLooseTies(wires) {
  const have = new Set(wires.map((w) => w.uid));
  const fix = (end, self) => ("wireUid" in end && (!have.has(end.wireUid) || end.wireUid === self) ? { x: end.x, y: end.y } : end);
  let changed = false;
  const out = wires.map((w) => {
    const from = fix(w.from, w.uid);
    const to = fix(w.to, w.uid);
    if (from === w.from && to === w.to) return w;
    changed = true;
    return { ...w, from, to };
  });
  return changed ? out : wires;
}

/**
 * Accepts a doc object or the JSON string older versions stored, and returns
 * a clean doc. Never throws: unreadable input gives an empty diagram.
 */
export function normalizeDoc(input) {
  let raw = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { devices: [], wires: [] };
    }
  }
  if (!isObj(raw)) return { devices: [], wires: [] };

  const devices = (Array.isArray(raw.devices) ? raw.devices : [])
    .filter((d) => isObj(d) && typeof d.uid === "string" && typeof d.type === "string")
    .map((d) => ({
      uid: d.uid,
      type: d.type,
      x: num(d.x, 0),
      y: num(d.y, 0),
      label: typeof d.label === "string" ? d.label : "",
      rotation: num(d.rotation, 0),
      scale: num(d.scale, 1),
    }));

  const relays = new Set(devices.filter((d) => d.type === "relay").map((d) => d.uid));
  const modules = new Set(devices.filter((d) => d.type === "pelican-wiring-module").map((d) => d.uid));
  const rename = (end) => {
    if (!end || !("deviceUid" in end)) return end;
    const map = relays.has(end.deviceUid) ? RELAY_RENAMES : modules.has(end.deviceUid) ? WIRING_MODULE_RENAMES : null;
    const id = map?.[end.terminalId];
    return id ? { ...end, terminalId: id } : end;
  };
  const removed = (end) => end && "deviceUid" in end && modules.has(end.deviceUid) && WIRING_MODULE_REMOVED.has(end.terminalId);

  const wires = [];
  for (const w of Array.isArray(raw.wires) ? raw.wires : []) {
    if (!isObj(w) || typeof w.uid !== "string") continue;
    const from = cleanEnd(w.from);
    const to = cleanEnd(w.to);
    if (!from || !to || removed(from) || removed(to)) continue;
    wires.push({
      uid: w.uid,
      from: rename(from),
      to: rename(to),
      color: typeof w.color === "string" ? w.color : WIRE_COLORS[0].value,
      style: w.style === "dashed" ? "dashed" : "solid",
      route: w.route === "straight" || w.route === "curve" ? w.route : "elbow",
      label: typeof w.label === "string" ? w.label : "",
    });
  }
  return { devices, wires: detachLooseTies(wires) };
}

/**
 * Color a new wire should take at this end: the wire it is tied onto, or the
 * most recent wire already on that terminal. Null for a free end or an empty
 * terminal.
 */
export function colorAtEnd(wires, end) {
  if (!end) return null;
  if ("wireUid" in end) return wires.find((w) => w.uid === end.wireUid)?.color ?? null;
  if (!("deviceUid" in end)) return null;
  for (let i = wires.length - 1; i >= 0; i--) {
    const w = wires[i];
    for (const e of [w.from, w.to]) {
      if ("deviceUid" in e && e.deviceUid === end.deviceUid && e.terminalId === end.terminalId) return w.color;
    }
  }
  return null;
}
