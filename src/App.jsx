// The editor: header/menu, canvas, selection panels and palette.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BelowLabel, DeviceTerminals, DeviceView, WireStubs, WireView } from "./components/CanvasItems.jsx";
import { Palette } from "./components/Palette.jsx";
import { IconButton, MenuItem, Segmented, TapOnly } from "./components/ui.jsx";
import { DEVICE_BY_TYPE } from "./devices/library.jsx";
import { busStops, busWires } from "./lib/bus.js";
import { EMPTY_DOC, WIRE_COLORS, colorAtEnd, hasTies, pinTies, uid } from "./lib/diagram.js";
import { diagramFile, download, fileName, parseDiagramFile, svgMarkup, svgToPng } from "./lib/exporters.js";
import { aimAt, distanceToPolyline, docBounds, nearestOnPolyline, pushOutOfDevices, terminalPoint } from "./lib/geometry.js";
import { historyReducer, initialHistory } from "./lib/history.js";
import { junctionPoints, routeWire } from "./lib/router.js";
import { useWireRoutes } from "./lib/routing.js";
import * as store from "./lib/storage.js";
import { checkForUpdate, installUpdate } from "./lib/updates.js";
import { BUILD_COMMIT, BUILD_DATE, VERSION } from "./version.js";

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const SAVE_DELAY_MS = 700;
const clampZoom = (k) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));
const touches = (wire, deviceUid) =>
  ("deviceUid" in wire.from && wire.from.deviceUid === deviceUid) || ("deviceUid" in wire.to && wire.to.deviceUid === deviceUid);

/** While wiring, a tap this close to a wire (in screen pixels) ties onto it. */
const TIE_REACH_PX = 24;

// How far a press must travel before it counts as a drag rather than a tap.
// Fingers wobble more than a mouse, so touch gets more room.
const DRAG_SLOP_PX = 6;
const DRAG_SLOP_TOUCH_PX = 12;
/** True once a press has travelled far enough to count as a drag. Real
 *  distance, not across-plus-down, or a diagonal roll would trip it early. */
const movedEnough = (g, e) => {
  const dx = e.clientX - g.startX;
  const dy = e.clientY - g.startY;
  const slop = g.touch ? DRAG_SLOP_TOUCH_PX : DRAG_SLOP_PX;
  return dx * dx + dy * dy > slop * slop;
};

// Spots around the screen center where new devices land, so they don't stack.
const DROP_SPOTS = [
  [0, 0],
  [100, 90],
  [-100, 90],
  [100, -90],
  [-100, -90],
  [0, 180],
  [0, -180],
  [165, 0],
  [-165, 0],
];

export default function App() {
  // ---------- state ----------
  const [boot] = useState(() => store.loadLibrary());
  const [diagrams, setDiagrams] = useState(() => store.sortedDiagrams(boot.library));
  const [currentId, setCurrentId] = useState(null);
  const [name, setName] = useState("Untitled Diagram");
  const [hist, dispatch] = useReducer(historyReducer, EMPTY_DOC, initialHistory);
  const doc = hist.doc;
  const [selection, setSelection] = useState(null); // { kind: "device"|"wire", uid }
  const [update, setUpdate] = useState({ status: "idle" }); // idle | checking | current | available | installing | error
  const [wiringFrom, setWiringFrom] = useState(null); // { deviceUid, terminalId }
  const [pointer, setPointer] = useState(null); // world point while wiring
  const [wireStyle, setWireStyle] = useState({ color: "#d92b2b", style: "solid", route: "elbow" });
  const [snap, setSnap] = useState(true);
  // Whether the bus command brings R and C along with D. Off to start with:
  // the D bus on its own is the usual job.
  const [busRC, setBusRC] = useState(false);
  const [grid, setGrid] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [menu, setMenu] = useState("none"); // "none" | "menu" | "open"
  const [saveStatus, setSaveStatus] = useState("saved"); // "saved" | "saving" | "error"
  const [notice, setNotice] = useState(boot.warning ? { kind: "error", text: boot.warning } : null);
  // When each was armed, or 0. A time, not a flag: two taps in the same place
  // are one gesture, and must not be able to clear or delete anything.
  const [confirmClear, setConfirmClear] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(0);
  const [view, setView] = useState({ x: 30, y: 30, k: 1 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [sized, setSized] = useState(false);
  const [dragging, setDragging] = useState(null); // uid of the device being dragged

  const svgRef = useRef(null);
  const sectionRef = useRef(null);
  const fileInputRef = useRef(null);
  const fitPending = useRef(false);
  const lastSaved = useRef({ id: null, name: "", doc: null, updatedAt: "" });
  const pointers = useRef(new Map());
  const gesture = useRef(null); // pan or device drag in progress
  const labelBefore = useRef(null);
  const latest = useRef({});
  latest.current = { doc, name, currentId, view, wiringFrom, snap };

  /**
   * True once a "tap again" has been on screen long enough to be read. Two taps
   * at one point land about 60-300ms apart; a person who has read the words
   * takes longer, and nothing here is urgent.
   */
  const armed = (at) => at > 0 && Date.now() - at >= 500;

  const showError = useCallback((err) => setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) }), []);
  const refreshList = useCallback((lib) => setDiagrams(store.sortedDiagrams(lib ?? store.readLibrary())), []);

  // ---------- open / save ----------
  const openDiagram = useCallback((d) => {
    setCurrentId(d.id);
    setName(d.name);
    dispatch({ type: "load", doc: d.doc });
    // Any press in progress belongs to the diagram we are leaving: drop it, or
    // releasing the finger would record that move against the one we open.
    gesture.current = null;
    setDragging(null);
    setSelection(null);
    setWiringFrom(null);
    setPointer(null);
    setMenu("none");
    setConfirmDelete(false);
    setConfirmClear(false);
    fitPending.current = true;
    lastSaved.current = { id: d.id, name: d.name, doc: d.doc, updatedAt: d.updatedAt };
    setSaveStatus("saved");
  }, []);

  /** Saves now if anything changed. Returns false if saving failed. */
  const saveNow = useCallback(() => {
    const { doc, name, currentId } = latest.current;
    if (currentId == null) return true;
    const cleaned = store.cleanName(name);
    const ls = lastSaved.current;
    if (ls.id === currentId && ls.doc === doc && ls.name === cleaned) return true;
    try {
      setSaveStatus("saving");
      const { library, diagram } = store.saveDiagram(currentId, cleaned, doc);
      lastSaved.current = { id: currentId, name: cleaned, doc, updatedAt: diagram.updatedAt };
      setSaveStatus("saved");
      setNotice((n) => (n?.kind === "error" && n.fromSave ? null : n));
      refreshList(library);
      return true;
    } catch (err) {
      setSaveStatus("error");
      setNotice({ kind: "error", text: err.message, fromSave: true });
      return false;
    }
  }, [refreshList]);

  // First load: open the most recent diagram.
  useEffect(() => {
    const first = store.sortedDiagrams(boot.library)[0];
    if (first) openDiagram(first);
    store.requestPersistentStorage();
  }, [boot, openDiagram]);

  // Autosave shortly after changes stop.
  useEffect(() => {
    if (currentId == null) return;
    const ls = lastSaved.current;
    if (ls.id === currentId && ls.doc === doc && ls.name === store.cleanName(name)) return;
    const t = setTimeout(saveNow, SAVE_DELAY_MS);
    return () => clearTimeout(t);
  }, [currentId, name, doc, saveNow]);

  // Save right away when the app is hidden or closed.
  useEffect(() => {
    const flush = () => document.visibilityState === "hidden" && saveNow();
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", saveNow);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", saveNow);
    };
  }, [saveNow]);

  // Another tab changed the saved diagrams.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== store.LIBRARY_KEY) return;
      let lib;
      try {
        lib = store.readLibrary();
      } catch {
        return;
      }
      refreshList(lib);
      const { currentId, doc, name } = latest.current;
      const mine = lib.diagrams.find((d) => d.id === currentId);
      const ls = lastSaved.current;
      if (!mine) {
        setNotice({ kind: "error", text: "This diagram was deleted in another tab. Use Export to keep a copy." });
        return;
      }
      if (mine.updatedAt === ls.updatedAt) return;
      const unsaved = doc !== ls.doc || store.cleanName(name) !== ls.name;
      if (unsaved) {
        setNotice({ kind: "info", text: "This diagram was also changed in another tab. Your version here will be saved over it." });
      } else {
        setName(mine.name);
        dispatch({ type: "load", doc: mine.doc });
        lastSaved.current = { id: mine.id, name: mine.name, doc: mine.doc, updatedAt: mine.updatedAt };
        setNotice({ kind: "info", text: "Updated with changes made in another tab." });
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [refreshList]);

  // ---------- canvas size, wheel zoom ----------
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
      setSized(true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e) => {
      e.preventDefault();
      // Trackpad pinch arrives as ctrl+wheel; mouse wheels scroll in big
      // vertical steps. Everything else (two-finger trackpad scroll) pans.
      const zoom = e.ctrlKey || e.metaKey || (e.deltaX === 0 && (e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50));
      if (!zoom) {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
        return;
      }
      const r = svg.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      const speed = e.ctrlKey ? 0.01 : 0.0015;
      setView((v) => {
        const k = clampZoom(v.k * Math.exp(-e.deltaY * speed));
        const wx = (px - v.x) / v.k;
        const wy = (py - v.y) / v.k;
        return { k, x: px - wx * k, y: py - wy * k };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  // ---------- routing ----------
  // Paused while a device is dragged; wires on it get quick paths meanwhile.
  const { routes, usage, ready: routesReady, whenReady } = useWireRoutes(doc, dragging != null);
  // Held for the callbacks below, which run long after the render that made them.
  latest.current.routes = routes;
  latest.current.routesReady = routesReady;
  latest.current.whenReady = whenReady;

  const preview = useMemo(() => {
    if (!wiringFrom || !pointer) return null;
    const end = pushOutOfDevices(pointer, doc.devices);
    return routeWire(wiringFrom, { x: end.x, y: end.y }, doc.devices, wireStyle.route, usage);
  }, [wiringFrom, pointer, doc.devices, wireStyle.route, usage]);

  // Junction dots are decoration, and on a big drawing working them out costs
  // real time on every frame of a drag — when the wires under them are rough
  // paths anyway. So leave them off only while that is really the case. Holding
  // something isn't enough on its own: drag a label or an arrow and no wire can
  // move, slide a device back into the square it came from and the real routes
  // are already back, and in both the dots belong on screen with a finger still
  // down. An export draws these same dots, and a drawing without them says
  // every tee is two wires merely crossing.
  const showJunctions = routesReady || dragging == null || doc.wires.length <= 40;
  const junctions = useMemo(
    () => (showJunctions ? junctionPoints(doc.wires, routes) : []),
    [doc.wires, routes, showJunctions],
  );

  /** Area covered by the drawing (for Fit and export). */
  const bounds = useMemo(() => docBounds(doc, routes), [doc, routes]);
  latest.current.bounds = bounds;

  const fitView = useCallback(
    (w = size.w, h = size.h) => {
      if (doc.devices.length === 0) {
        setView({ x: 30, y: 30, k: 1 });
        return;
      }
      const k = Math.min(2, Math.max(MIN_ZOOM, Math.min(w / bounds.w, h / bounds.h)));
      setView({ k, x: (w - bounds.w * k) / 2 - bounds.x * k, y: (h - bounds.h * k) / 2 - bounds.y * k });
    },
    [bounds, size, doc.devices.length],
  );

  // Fit the drawing to the screen when a diagram is opened.
  useEffect(() => {
    if (!fitPending.current || !sized || !routesReady || doc.devices.length === 0) return;
    const r = sectionRef.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return;
    fitPending.current = false;
    fitView(r.width, r.height);
  }, [sized, size, doc, fitView, routesReady]);

  const zoomBy = (factor) =>
    setView((v) => {
      const k = clampZoom(v.k * factor);
      const cx = size.w / 2;
      const cy = size.h / 2;
      const wx = (cx - v.x) / v.k;
      const wy = (cy - v.y) / v.k;
      return { k, x: cx - wx * k, y: cy - wy * k };
    });

  // ---------- editing ----------
  // Pass a function to build the change from the drawing as it is when it
  // lands, rather than from one read earlier - the only safe way from a
  // callback that has waited for anything.
  const commit = useCallback((next) => dispatch(typeof next === "function" ? { type: "commit", update: next } : { type: "commit", doc: next }), []);
  const snapTo = (v) => (snap ? Math.round(v / 10) * 10 : v);
  const toWorld = (clientX, clientY) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
  };

  const undo = useCallback(() => {
    dispatch({ type: "undo" });
    setSelection(null);
    setWiringFrom(null);
  }, []);
  const redo = useCallback(() => {
    dispatch({ type: "redo" });
    setSelection(null);
    setWiringFrom(null);
  }, []);

  // A wire tied onto a deleted one is left with a free end, written where the
  // tie is drawn - so this needs routes that match the drawing. For a few
  // seconds after a device moves the paths on screen are rough ones, and the
  // position taken from those is wrong by about a hundred units, in the saved
  // file. So wait for the real routes, but only where a tie is actually at
  // stake: with none, nothing is written and nothing is worth waiting for.
  //
  // What happens after that wait has to be careful twice over. The change is
  // built from the drawing as it is when it lands, because a second delete
  // tapped during the wait arrives in the same moment as this one and a
  // snapshot taken beforehand would put back what the other removed. And it is
  // flushed to the screen before this returns, because an export asked for
  // during the same wait reads the drawing off the screen, and would have put
  // the deleted device in the file.
  const deleteSelection = useCallback(async () => {
    const sel = selection;
    if (!sel) return;
    const needsRoutes = hasTies(latest.current.doc.wires) && !latest.current.routesReady;
    const settled = needsRoutes ? await latest.current.whenReady() : true;
    const drawn = latest.current.routes;
    const before = latest.current.doc;
    flushSync(() => {
      commit((d) => {
        const stillThere = sel.kind === "device" ? d.devices.some((x) => x.uid === sel.uid) : d.wires.some((w) => w.uid === sel.uid);
        if (!stillThere) return d; // deleted already while we waited
        if (sel.kind === "device")
          return { ...d, devices: d.devices.filter((x) => x.uid !== sel.uid), wires: pinTies(d.wires.filter((w) => !touches(w, sel.uid)), drawn) };
        return { ...d, wires: pinTies(d.wires.filter((w) => w.uid !== sel.uid), drawn) };
      });
      setSelection(null);
    });
    // Deleted anyway - a drawing that won't let go of a wire would be worse
    // than an end in the wrong place - but say so, rather than leave a wire
    // sitting somewhere nobody chose.
    if (!settled && latest.current.doc !== before)
      setNotice({
        kind: "error",
        text: "The wire routes hadn't settled, so a wire tied onto that one may have been left out of place. Check it, or undo and try again.",
      });
  }, [selection, commit]);

  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (e.key === "Delete" || e.key === "Backspace") deleteSelection();
      else if (e.key === "Escape") {
        setWiringFrom(null);
        setSelection(null);
        setMenu("none");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, deleteSelection]);

  const addDevice = useCallback(
    (def) => {
      const { doc, view, snap } = latest.current;
      const s = (v) => (snap ? Math.round(v / 10) * 10 : v);
      const cx = (size.w / 2 - view.x) / view.k;
      const cy = (size.h / 2 - view.y) / view.k;
      const [ox, oy] = DROP_SPOTS[doc.devices.length % DROP_SPOTS.length];
      const ring = Math.floor(doc.devices.length / DROP_SPOTS.length) * 40;
      // Shrink big devices so they fit on screen at the current zoom.
      const fit = Math.min(1, (size.w * 0.94) / (def.w * view.k), (size.h * 0.94) / (def.h * view.k));
      const device = {
        uid: uid(),
        type: def.type,
        x: s(cx + ox + ring),
        y: s(cy + oy + ring),
        label: def.defaultLabel,
        rotation: 0,
        scale: Math.max(0.5, +fit.toFixed(2)),
      };
      commit({ ...doc, devices: [...doc.devices, device] });
      setSelection({ kind: "device", uid: device.uid });
      if (window.matchMedia("(max-width: 767px)").matches) setPaletteOpen(false);
    },
    [size, commit],
  );

  const finishWire = (to) => {
    if (!wiringFrom) return;
    const from = { deviceUid: wiringFrom.deviceUid, terminalId: wiringFrom.terminalId };
    const wire = {
      uid: uid(),
      from,
      to,
      // Landing on a terminal that already has a wire takes that wire's color.
      color: colorAtEnd(doc.wires, to) ?? colorAtEnd(doc.wires, from) ?? wireStyle.color,
      style: wireStyle.style,
      route: wireStyle.route,
      label: "",
    };
    commit({ ...doc, wires: [...doc.wires, wire] });
    setWiringFrom(null);
    setPointer(null);
    setSelection({ kind: "wire", uid: wire.uid });
  };

  /** Finishes the wire being drawn by tying it onto another wire, near point p. */
  const tieOnto = (wireUid, p) => {
    const host = routes.get(wireUid);
    const q = host ? nearestOnPolyline(host.points, p) : p;
    finishWire({ wireUid, x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 });
  };

  /**
   * A change that asks for what is already there is no change, and gets no undo
   * step. Tapping the color, style or route a wire already has, or Bigger on a
   * device already at full size, is easy to do by accident on a phone, and it
   * used to cost an undo press that looked like it had done nothing.
   */
  const unchanged = (item, patch) => !!item && Object.keys(patch).every((k) => item[k] === patch[k]);

  const updateDevice = (deviceUid, patch, record = true) => {
    const device = doc.devices.find((d) => d.uid === deviceUid);
    if (unchanged(device, patch)) return;
    const next = { ...doc, devices: doc.devices.map((d) => (d.uid === deviceUid ? { ...d, ...patch } : d)) };
    dispatch(record ? { type: "commit", doc: next } : { type: "set", doc: next });
  };
  const updateWire = (wireUid, patch, record = true) => {
    const selected = doc.wires.find((w) => w.uid === wireUid);
    if (!unchanged(selected, patch)) {
      const next = { ...doc, wires: doc.wires.map((w) => (w.uid === wireUid ? { ...w, ...patch } : w)) };
      dispatch(record ? { type: "commit", doc: next } : { type: "set", doc: next });
    }
    // Still remembered for the next wire drawn, even when this one had it
    // already: that is what the tap was asking for.
    setWireStyle((s) => ({ color: patch.color ?? s.color, style: patch.style ?? s.style, route: patch.route ?? s.route }));
  };
  // Typing in a label is one undo step, recorded when the field loses focus.
  const labelFocus = () => {
    labelBefore.current = doc;
  };
  const labelBlur = () => {
    if (labelBefore.current) dispatch({ type: "checkpoint", before: labelBefore.current });
    labelBefore.current = null;
  };

  // ---------- pointer handling ----------
  // Nothing is committed while a finger is down. A press is remembered, and
  // acted on only when it lifts without having moved; if it moves first it
  // becomes a pan or a device drag, and if a second finger arrives it is
  // dropped. So a pinch, a pan or a mis-grab can never save a wire.

  /** Ends a device drag, adding one undo step if it moved. */
  const endDrag = (g) => {
    if (g?.kind === "device" && g.moved) dispatch({ type: "checkpoint", before: g.before });
    setDragging(null);
  };

  /** Remembers a press. onPointerMove and onPointerUp decide what it meant. */
  const press = (e, on, extra) => {
    gesture.current = {
      kind: "press",
      on, // "background" | "device" | "terminal" | "wire"
      pointerId: e.pointerId,
      touch: e.pointerType !== "mouse",
      startX: e.clientX,
      startY: e.clientY,
      viewX: view.x,
      viewY: view.y,
      moved: false,
      ...extra,
    };
    svgRef.current?.setPointerCapture?.(e.pointerId);
  };

  const terminalTap = (deviceUid, terminalId) => {
    if (!wiringFrom) {
      setWiringFrom({ deviceUid, terminalId });
      setSelection({ kind: "device", uid: deviceUid });
      return;
    }
    if (wiringFrom.deviceUid === deviceUid && wiringFrom.terminalId === terminalId) {
      setWiringFrom(null);
      setPointer(null);
      return;
    }
    finishWire({ deviceUid, terminalId });
  };

  /** Acts on a press that lifted without turning into a drag. */
  const tapped = (g, e) => {
    if (g.on === "terminal") {
      terminalTap(g.deviceUid, g.terminalId);
      return;
    }
    if (g.on === "device") {
      const device = doc.devices.find((x) => x.uid === g.deviceUid);
      if (!device) return;
      if (!wiringFrom) {
        setSelection({ kind: "device", uid: device.uid });
        return;
      }
      // Tapping a device body while wiring lands on its nearest terminal.
      const def = DEVICE_BY_TYPE.get(device.type);
      if (!def || def.terminals.length === 0) return;
      const p = toWorld(e.clientX, e.clientY);
      let best = null;
      let bestDist = Infinity;
      for (const t of def.terminals) {
        if (device.uid === wiringFrom.deviceUid && t.id === wiringFrom.terminalId) continue;
        const tp = terminalPoint(device, def, t.id);
        const dist = tp ? Math.hypot(tp.x - p.x, tp.y - p.y) : Infinity;
        if (dist < bestDist) {
          bestDist = dist;
          best = t.id;
        }
      }
      if (best) finishWire({ deviceUid: device.uid, terminalId: best });
      return;
    }
    if (g.on === "wire") {
      // Tapping a wire while wiring ties the new wire onto it.
      if (wiringFrom) tieOnto(g.wireUid, toWorld(e.clientX, e.clientY));
      else setSelection({ kind: "wire", uid: g.wireUid });
      return;
    }
    // Empty canvas.
    if (!wiringFrom) {
      setSelection(null);
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    // A tap that just misses a wire ties onto it (fingers are wide);
    // only a tap well clear of every wire leaves a loose end.
    const reach = TIE_REACH_PX / view.k;
    let near = null;
    let nearDist = reach;
    for (const w of doc.wires) {
      const r = routes.get(w.uid);
      const dist = r ? distanceToPolyline(r.points, p) : Infinity;
      if (dist <= nearDist) {
        nearDist = dist;
        near = w.uid;
      }
    }
    if (near) tieOnto(near, p);
    else finishWire({ x: snapTo(p.x), y: snapTo(p.y) });
  };

  // Capture phase, so fingers that land on devices are counted for pinch too.
  const onPointerDownCapture = (e) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      endDrag(gesture.current);
      gesture.current = null; // a second finger cancels what the first started
    }
  };

  const onPointerMove = (e) => {
    // Only pointers that actually went down are tracked. A hovering mouse,
    // trackpad or Pencil fires moves but never an up, so remembering it would
    // leave the canvas thinking a finger was down for good.
    const before = pointers.current.get(e.pointerId);
    if (before) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before && pointers.current.size === 2) {
      // Pinch zoom around the midpoint of the two fingers.
      let other = null;
      for (const [id, p] of pointers.current) if (id !== e.pointerId) other = p;
      const r = svgRef.current?.getBoundingClientRect();
      if (!other || !r) return;
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (was === 0 || now === 0) return;
      const mx = (e.clientX + other.x) / 2 - r.left;
      const my = (e.clientY + other.y) / 2 - r.top;
      const pmx = (before.x + other.x) / 2 - r.left;
      const pmy = (before.y + other.y) / 2 - r.top;
      setView((v) => {
        const k = clampZoom(v.k * (now / was));
        const wx = (pmx - v.x) / v.k;
        const wy = (pmy - v.y) / v.k;
        return { k, x: mx - wx * k, y: my - wy * k };
      });
      return;
    }
    const world = toWorld(e.clientX, e.clientY);
    const g = gesture.current;
    // The dashed preview follows the pointer only while the press could still
    // be the tap that lands the wire. Once it becomes a pan or a drag, let go,
    // or a line is left dangling from the terminal to wherever the finger was.
    if (wiringFrom && (!g || g.kind === "press")) setPointer(world);
    if (!g || g.pointerId !== e.pointerId) return;
    if (g.kind === "press") {
      if (!movedEnough(g, e)) return; // still a tap as far as we know
      // Landing a wire: a press that began on a terminal stays a tap however
      // far the finger rolls, so the wire lands instead of hauling the device.
      if (wiringFrom && g.on === "terminal") return;
      setPointer(null);
      if (g.on === "background" || g.on === "wire") {
        // Pan from the press point (stored at pointerdown), not from here.
        if (g.on === "wire" && !wiringFrom) setSelection({ kind: "wire", uid: g.wireUid });
        g.kind = "pan";
      } else if (g.deviceUid) {
        const d = doc.devices.find((x) => x.uid === g.deviceUid);
        if (!d) {
          gesture.current = null;
          return;
        }
        // Grab it where the press landed, so it tracks the finger from there
        // rather than losing however far this first move travelled.
        const start = toWorld(g.startX, g.startY);
        g.kind = "device";
        g.uid = d.uid;
        g.dx = start.x - d.x;
        g.dy = start.y - d.y;
        g.before = doc;
        setSelection({ kind: "device", uid: d.uid });
      } else {
        gesture.current = null;
        return;
      }
    }
    if (g.kind === "pan") {
      setView((v) => ({ ...v, x: g.viewX + (e.clientX - g.startX), y: g.viewY + (e.clientY - g.startY) }));
    } else if (g.kind === "device") {
      const x = snapTo(world.x - g.dx);
      const y = snapTo(world.y - g.dy);
      const at = doc.devices.find((v) => v.uid === g.uid);
      if (!at || (at.x === x && at.y === y)) return; // same cell: nothing to record
      if (!g.moved) {
        g.moved = true;
        setDragging(g.uid);
      }
      dispatch({ type: "set", update: (d) => ({ ...d, devices: d.devices.map((v) => (v.uid === g.uid ? { ...v, x, y } : v)) }) });
    }
  };

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.kind === "device") endDrag(g);
    else if (g.kind === "press") tapped(g, e);
  };

  // A cancelled press (the browser took the gesture over) commits nothing.
  const onPointerCancel = (e) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.kind === "device") endDrag(g);
  };

  // The browser can take a gesture away mid-drag (a right-click during a drag
  // on a desktop). Finish it, or routing stays paused and exports never run.
  const onLostPointerCapture = (e) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.kind === "device") endDrag(g);
  };

  const onBackgroundDown = (e) => {
    if (pointers.current.size >= 2) return; // second finger of a pinch
    press(e, "background");
  };

  // Handlers for memoized children go through a ref so their identity never changes.
  const handlers = useRef({});
  handlers.current.deviceDown = (e, device) => {
    e.stopPropagation();
    if (pointers.current.size >= 2) return; // second finger of a pinch
    press(e, "device", { deviceUid: device.uid });
  };
  handlers.current.terminal = (deviceUid, terminalId, e) => {
    if (!e) {
      terminalTap(deviceUid, terminalId); // keyboard
      return;
    }
    if (pointers.current.size >= 2) return; // second finger of a pinch
    // Every dot's tap ring reaches past the dot and over its neighbours, so ask
    // what the finger is really on rather than take the ring at its word: the
    // dot it landed on, or the device drawn there. Without this a press on the
    // device you can see picked up the one underneath it - a copy placed beside
    // its original moved the original - and taps aimed dead centre at a dot
    // went to whichever device happened to be drawn last.
    const aim = aimAt(latest.current.doc.devices, toWorld(e.clientX, e.clientY));
    if (aim?.kind === "device") press(e, "device", { deviceUid: aim.deviceUid });
    else press(e, "terminal", aim ? { deviceUid: aim.deviceUid, terminalId: aim.terminalId } : { deviceUid, terminalId });
  };
  handlers.current.wireDown = (e, wireUid) => {
    e.stopPropagation();
    if (pointers.current.size >= 2) return; // second finger of a pinch
    press(e, "wire", { wireUid });
  };
  const stable = useMemo(
    () => ({
      deviceDown: (e, d) => handlers.current.deviceDown(e, d),
      terminal: (u, t, e) => handlers.current.terminal(u, t, e),
      wireDown: (e, u) => handlers.current.wireDown(e, u),
    }),
    [],
  );

  // ---------- menu actions ----------
  const newDiagram = () => {
    if (!saveNow()) return;
    try {
      const { library, diagram } = store.createDiagram("Untitled Diagram");
      refreshList(library);
      openDiagram(diagram);
    } catch (err) {
      showError(err);
    }
  };

  const switchTo = (d) => {
    if (d.id === currentId) {
      setMenu("none");
      return;
    }
    if (!saveNow()) {
      setNotice({ kind: "error", text: "Couldn't save this diagram, so it's still open. Use Export to keep a copy." });
      return;
    }
    // Reading can fail (a browser blocking storage, saved data that won't
    // parse) and this runs from a tap, where a thrown error blanks the screen.
    try {
      const fresh = store.readLibrary().diagrams.find((x) => x.id === d.id);
      if (fresh) openDiagram(fresh);
      else showError(new Error("That diagram no longer exists."));
    } catch (err) {
      showError(err);
    }
  };

  const deleteCurrent = () => {
    if (currentId == null) return;
    if (!armed(confirmDelete)) {
      setConfirmDelete(Date.now());
      return;
    }
    try {
      const { library } = store.deleteDiagram(currentId);
      lastSaved.current = { id: null, name: "", doc: null, updatedAt: "" };
      const next = store.sortedDiagrams(library)[0];
      if (next) {
        refreshList(library);
        openDiagram(next);
      } else {
        const created = store.createDiagram("Untitled Diagram");
        refreshList(created.library);
        openDiagram(created.diagram);
      }
    } catch (err) {
      showError(err);
    }
    setConfirmDelete(0);
    setMenu("none");
  };

  // Wiring the Pelican bus. Nothing is drawn until this is tapped, and what it
  // adds is one undo step of ordinary wires: movable, recolorable, deletable.
  const busName = busRC ? "R, C and D" : "D";
  const wireUpBus = () => {
    setMenu("none");
    const added = busWires(doc, busRC ? ["d", "r", "c"] : ["d"]);
    if (added.length) {
      commit({ ...doc, wires: [...doc.wires, ...added] });
      setNotice({
        kind: "info",
        text: `Wired up the ${busName} bus — ${added.length} ${added.length === 1 ? "wire" : "wires"}. Undo takes it all back.`,
      });
      return;
    }
    setNotice({
      kind: "info",
      text:
        busStops(doc, "d").length < 2 ?
          `The ${busName} bus needs two or more Pelican devices on the drawing.`
        : `The ${busName} bus is already wired up.`,
    });
  };

  // Exports need routes that match the drawing. If they aren't ready, say so —
  // and clear that message once an export does go through, so it isn't left on
  // screen contradicting a file that downloaded.
  //
  // Asked again if the drawing changes while we wait: a delete waiting for the
  // same routes lands in that moment, and the routes that were finished were
  // its drawing's, not this one's. Written then, the file had the right
  // devices on a rough path. A few goes, then give up rather than chase a
  // drawing that keeps moving.
  const waitForRoutes = async () => {
    for (let go = 0; go < 4; go++) {
      if (!(await latest.current.whenReady())) break;
      if (!latest.current.routesReady) continue;
      setNotice((n) => (n?.fromExport ? null : n));
      return true;
    }
    setNotice({
      kind: "error",
      text: "Still working out the wire routes. Let go of any device you're holding, give it a moment, and export again.",
      fromExport: true,
    });
    return false;
  };

  const exportSvg = async () => {
    setMenu("none");
    if (!(await waitForRoutes())) return;
    if (!svgRef.current) return;
    const { bounds, name } = latest.current;
    const markup = svgMarkup(svgRef.current, bounds, name);
    download(new Blob([markup], { type: "image/svg+xml" }), fileName(name, "svg"));
  };

  const exportPng = async () => {
    setMenu("none");
    if (!(await waitForRoutes())) return;
    if (!svgRef.current) return;
    const { bounds, name } = latest.current;
    try {
      const blob = await svgToPng(svgMarkup(svgRef.current, bounds, name), bounds.w, bounds.h);
      download(blob, fileName(name, "png"));
    } catch (err) {
      showError(err);
    }
  };

  const exportDiagram = () => {
    setMenu("none");
    download(diagramFile([{ name: store.cleanName(name), doc }]), fileName(name, "wiring.json"));
  };

  const backupAll = () => {
    setMenu("none");
    saveNow();
    try {
      const lib = store.readLibrary();
      const date = new Date().toISOString().slice(0, 10);
      download(diagramFile(store.sortedDiagrams(lib)), fileName(`Wiring diagrams backup ${date}`, "wiring.json"));
    } catch (err) {
      showError(err);
    }
  };

  const importFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setMenu("none");
    if (!file) return;
    try {
      const list = parseDiagramFile(await file.text(), file.name.replace(/\.wiring\.json$|\.json$/i, ""));
      if (!saveNow()) return;
      let first = null;
      let library = null;
      for (const item of list) {
        const r = store.createDiagram(item.name, item.doc);
        first ??= r.diagram;
        library = r.library;
      }
      refreshList(library);
      openDiagram(first);
      setNotice({ kind: "info", text: list.length === 1 ? `Imported “${first.name}”.` : `Imported ${list.length} diagrams.` });
    } catch (err) {
      showError(err);
    }
  };

  // ---------- render ----------
  const selDevice = selection?.kind === "device" ? doc.devices.find((d) => d.uid === selection.uid) : undefined;
  const selWire = selection?.kind === "wire" ? doc.wires.find((w) => w.uid === selection.uid) : undefined;
  const fromDevice = wiringFrom ? doc.devices.find((d) => d.uid === wiringFrom.deviceUid) : undefined;
  const fromTerminal = fromDevice ? DEVICE_BY_TYPE.get(fromDevice.type)?.terminals.find((t) => t.id === wiringFrom.terminalId) : undefined;
  const fromName = fromTerminal?.name ?? fromTerminal?.label ?? "";
  const toolBtn =
    "flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm text-[var(--text)] hover:bg-[var(--surface-2)] disabled:opacity-35";

  return (
    <div className="flex h-dvh flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="pt-safe relative z-30 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center gap-1 px-2 py-1.5">
          <input
            aria-label="Diagram name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            className="min-w-0 flex-1 rounded-lg bg-transparent px-1.5 py-1.5 text-sm font-semibold outline-none focus:bg-[var(--surface-2)] sm:px-2 sm:text-base"
          />
          <span className="mono hidden shrink-0 text-xs text-[var(--dim)] sm:block" aria-live="polite">
            {saveStatus === "saving" ? "Saving…" : saveStatus === "saved" ? "Saved" : ""}
          </span>
          {saveStatus === "error" && (
            <button type="button" className={`${toolBtn} text-red-300`} onClick={saveNow}>
              Retry save
            </button>
          )}
          <button type="button" aria-label="Undo" title="Undo" className={toolBtn} disabled={hist.past.length === 0} onClick={undo}>
            ↶
          </button>
          <button type="button" aria-label="Redo" title="Redo" className={toolBtn} disabled={hist.future.length === 0} onClick={redo}>
            ↷
          </button>
          <button type="button" aria-label="Zoom out" title="Zoom out" className={toolBtn} onClick={() => zoomBy(0.8)}>
            −
          </button>
          <button type="button" aria-label="Zoom in" title="Zoom in" className={toolBtn} onClick={() => zoomBy(1.25)}>
            +
          </button>
          <button type="button" aria-label="Fit diagram to screen" className={toolBtn} onClick={() => fitView()}>
            Fit
          </button>
          <button
            type="button"
            aria-label="Diagram menu"
            aria-expanded={menu !== "none"}
            className={toolBtn}
            onClick={() => {
              setMenu(menu === "menu" ? "none" : "menu");
              setConfirmClear(0);
              setConfirmDelete(0);
            }}
          >
            ⋯
          </button>
        </div>

        {notice && (
          <div className={`flex items-start gap-2 px-3 pb-1.5 text-xs ${notice.kind === "error" ? "text-red-300" : "text-[var(--dim)]"}`} role="status">
            <p className="flex-1">{notice.text}</p>
            <button type="button" className="min-h-0 px-1 font-semibold" aria-label="Dismiss message" onClick={() => setNotice(null)}>
              ✕
            </button>
          </div>
        )}

        {menu !== "none" && (
          <TapOnly key={menu} className="absolute top-full right-2 z-40 mt-1 w-72 max-w-[92vw] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-2xl">
            {menu === "menu" ? (
              <div className="flex flex-col">
                <MenuItem label="New diagram" onClick={newDiagram} />
                <MenuItem label="Open diagram…" onClick={() => setMenu("open")} />
                <MenuItem label="Export as SVG" onClick={exportSvg} />
                <MenuItem label="Export as PNG" onClick={exportPng} />
                <MenuItem label="Export diagram file" onClick={exportDiagram} />
                <MenuItem label="Back up all diagrams" onClick={backupAll} />
                <MenuItem label="Import diagram file…" onClick={() => fileInputRef.current?.click()} />
                <MenuItem label={`Wire up the ${busName} bus`} onClick={wireUpBus} />
                <MenuItem label={busRC ? "Bus wires: R, C and D" : "Bus wires: D only"} onClick={() => setBusRC(!busRC)} />
                <MenuItem label={snap ? "Snap to grid: On" : "Snap to grid: Off"} onClick={() => setSnap(!snap)} />
                <MenuItem label={grid ? "Grid: On" : "Grid: Off"} onClick={() => setGrid(!grid)} />
                <MenuItem
                  label={confirmClear ? "Tap again to clear everything" : "Clear canvas"}
                  danger={confirmClear}
                  onClick={() => {
                    if (!armed(confirmClear)) {
                      setConfirmClear(Date.now());
                      return;
                    }
                    commit(EMPTY_DOC);
                    setSelection(null);
                    setConfirmClear(0);
                    setMenu("none");
                  }}
                />
                <MenuItem label={confirmDelete ? "Tap again to delete this diagram" : "Delete this diagram"} danger={confirmDelete} onClick={deleteCurrent} />
                <MenuItem
                  label={
                    update.status === "checking" ? "Checking for updates…"
                    : update.status === "current" ? `Up to date (v${VERSION}) · check again`
                    : update.status === "available" ? `Update to v${update.version} — tap to install`
                    : update.status === "installing" ? "Updating…"
                    : update.status === "error" ? "Couldn't check (offline?) · try again"
                    : "Check for updates"
                  }
                  accent={update.status === "available"}
                  onClick={async () => {
                    if (update.status === "checking" || update.status === "installing") return;
                    if (update.status === "available") {
                      if (!saveNow()) return;
                      setUpdate({ status: "installing" });
                      installUpdate();
                      return;
                    }
                    setUpdate({ status: "checking" });
                    try {
                      setUpdate(await checkForUpdate());
                    } catch {
                      setUpdate({ status: "error" });
                    }
                  }}
                />
                <p className="mono mt-1 border-t border-[var(--border)] px-2 pt-2 text-xs text-[var(--dim)]">
                  Version {VERSION}
                  {BUILD_DATE && ` · built ${BUILD_DATE}`}
                  {BUILD_COMMIT && ` · ${BUILD_COMMIT}`}
                </p>
              </div>
            ) : (
              <div className="flex max-h-[60dvh] flex-col overflow-y-auto">
                <p className="px-2 py-1 text-xs font-semibold tracking-wide text-[var(--dim)] uppercase">Your diagrams</p>
                {diagrams.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`rounded-lg px-2 py-2 text-left hover:bg-[var(--surface-2)] ${d.id === currentId ? "bg-[var(--surface-2)] font-semibold" : ""}`}
                    onClick={() => switchTo(d)}
                  >
                    <span className="block truncate">{d.id === currentId ? name : d.name}</span>
                    <span className="mono block text-xs text-[var(--dim)]">{new Date(d.updatedAt).toLocaleString()}</span>
                  </button>
                ))}
                <MenuItem label="＋ New diagram" onClick={newDiagram} />
              </div>
            )}
          </TapOnly>
        )}
        <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden" onChange={importFile} />
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] md:flex">
          <Palette onAdd={addDevice} />
        </aside>

        <section ref={sectionRef} className="relative min-w-0 flex-1 overflow-hidden bg-[var(--paper)]">
          <svg
            ref={svgRef}
            className="block h-full w-full touch-none select-none"
            role="img"
            aria-label="Wiring diagram canvas"
            onPointerDownCapture={onPointerDownCapture}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onLostPointerCapture={onLostPointerCapture}
          >
            <defs>
              <pattern id="grid-small" width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M20 0 H0 V20" fill="none" stroke="#d7e3ef" strokeWidth="0.7" />
              </pattern>
              <pattern id="grid-large" width="100" height="100" patternUnits="userSpaceOnUse">
                <path d="M100 0 H0 V100" fill="none" stroke="#b9cfe2" strokeWidth="1" />
              </pattern>
            </defs>
            <g data-world transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {grid ? (
                <g data-export-hide>
                  <rect x={-4000} y={-4000} width={8000} height={8000} fill="url(#grid-small)" onPointerDown={onBackgroundDown} />
                  <rect x={-4000} y={-4000} width={8000} height={8000} fill="url(#grid-large)" pointerEvents="none" />
                </g>
              ) : (
                <rect data-export-hide x={-4000} y={-4000} width={8000} height={8000} fill="#fbfcfe" onPointerDown={onBackgroundDown} />
              )}

              {doc.wires.map((w) => {
                const r = routes.get(w.uid);
                return r ? (
                  <WireView key={w.uid} wire={w} route={r} selected={selection?.kind === "wire" && selection.uid === w.uid} onPointerDown={stable.wireDown} />
                ) : null;
              })}
              {junctions.map((j) => (
                <circle key={`j-${j.x}-${j.y}`} cx={j.x} cy={j.y} r={5} fill={j.color} pointerEvents="none" />
              ))}
              {preview && (
                <path data-export-hide d={preview.d} fill="none" stroke={wireStyle.color} strokeWidth={2.6} strokeDasharray="6 4" strokeLinecap="round" pointerEvents="none" />
              )}

              {doc.devices.map((d) => {
                const def = DEVICE_BY_TYPE.get(d.type);
                if (!def) return null;
                return (
                  <DeviceView
                    key={d.uid}
                    device={d}
                    def={def}
                    selected={selection?.kind === "device" && selection.uid === d.uid}
                    onPointerDown={stable.deviceDown}
                  />
                );
              })}

              {/* Every device's terminals, over every device's box, so the dot
                  you tap is the dot you hit. See DeviceTerminals. */}
              {doc.devices.map((d) => {
                const def = DEVICE_BY_TYPE.get(d.type);
                if (!def) return null;
                return (
                  <DeviceTerminals
                    key={`terminals-${d.uid}`}
                    device={d}
                    def={def}
                    selected={selection?.kind === "device" && selection.uid === d.uid}
                    wiring={wiringFrom != null}
                    wiringTerminal={wiringFrom?.deviceUid === d.uid ? wiringFrom.terminalId : null}
                    onTerminal={stable.terminal}
                  />
                );
              })}

              {doc.wires.map((w) => {
                const r = routes.get(w.uid);
                return r ? <WireStubs key={`stub-${w.uid}`} wire={w} route={r} /> : null;
              })}
              {preview && (
                <path
                  data-export-hide
                  d={`M ${preview.a.x} ${preview.a.y} L ${preview.stubA.x} ${preview.stubA.y}`}
                  fill="none"
                  stroke={wireStyle.color}
                  strokeWidth={2.6}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                  pointerEvents="none"
                />
              )}

              {doc.devices.map((d) => {
                const def = DEVICE_BY_TYPE.get(d.type);
                if (!def || !d.label || def.labelPos !== "below") return null;
                return <BelowLabel key={`label-${d.uid}`} device={d} def={def} />;
              })}
            </g>
          </svg>

          {!wiringFrom && (
            <span className="mono pointer-events-none absolute top-1.5 left-2 z-10 text-[11px] text-[#5b7186] select-none" aria-label={`Version ${VERSION}`}>
              v{VERSION}
            </span>
          )}

          {wiringFrom && (
            <TapOnly className="absolute top-3 left-1/2 z-20 flex w-[min(94%,520px)] -translate-x-1/2 items-center gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm shadow-xl">
              <span className="flex-1">
                {fromName ? (
                  <>
                    Wiring from <strong>{fromName}</strong> — tap any glowing point to add the wire, tap a wire to tie onto it, or tap empty space to end it there.
                  </>
                ) : (
                  "Tap any glowing point to add the wire, tap a wire to tie onto it, or tap empty space to end it there."
                )}
              </span>
              <button
                type="button"
                className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-1.5 font-semibold text-[var(--on-accent)]"
                onClick={() => {
                  setWiringFrom(null);
                  setPointer(null);
                }}
              >
                Cancel
              </button>
            </TapOnly>
          )}

          {currentId == null && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6 text-center">
              <p className="mono text-sm text-[#5b7186]">Loading your diagrams…</p>
            </div>
          )}
          {currentId != null && doc.devices.length === 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6 text-center">
              <p className="mono max-w-sm text-sm leading-relaxed text-[#5b7186]">
                Tap a device in the palette to place it.
                <br />
                Then tap one of its terminals, and tap another device's terminal, to wire them together.
              </p>
            </div>
          )}

          {selDevice && !wiringFrom && (
            <TapOnly className="absolute bottom-3 left-1/2 z-20 w-[min(96%,600px)] -translate-x-1/2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-2xl">
              <div className="flex items-center gap-1.5">
                <input
                  aria-label="Device label"
                  value={selDevice.label}
                  maxLength={60}
                  placeholder="Label"
                  onFocus={labelFocus}
                  onBlur={labelBlur}
                  onChange={(e) => updateDevice(selDevice.uid, { label: e.target.value }, false)}
                  className="mono min-w-0 flex-1 rounded-lg bg-[var(--surface-2)] px-2.5 py-2 text-sm outline-none"
                />
                <IconButton label="Rotate device" onClick={() => updateDevice(selDevice.uid, { rotation: (selDevice.rotation + 90) % 360 })}>
                  ⟳
                </IconButton>
                <IconButton label="Make device smaller" onClick={() => updateDevice(selDevice.uid, { scale: Math.max(0.5, +(selDevice.scale - 0.15).toFixed(2)) })}>
                  −
                </IconButton>
                <IconButton label="Make device bigger" onClick={() => updateDevice(selDevice.uid, { scale: Math.min(2.2, +(selDevice.scale + 0.15).toFixed(2)) })}>
                  +
                </IconButton>
                <IconButton
                  label="Duplicate device"
                  onClick={() => {
                    const copy = { ...selDevice, uid: uid(), x: snapTo(selDevice.x + 30), y: snapTo(selDevice.y + 30) };
                    commit({ ...doc, devices: [...doc.devices, copy] });
                    setSelection({ kind: "device", uid: copy.uid });
                  }}
                >
                  ⧉
                </IconButton>
                <IconButton label="Delete device" danger onClick={deleteSelection}>
                  🗑
                </IconButton>
              </div>
              <p className="px-1 pt-1 text-xs text-[var(--dim)]">
                Drag to move. Tap a glowing terminal point to start a wire — every point on the canvas will glow, then tap the second point to land it.
              </p>
            </TapOnly>
          )}

          {selWire && !wiringFrom && (
            <TapOnly className="absolute bottom-3 left-1/2 z-20 w-[min(96%,600px)] -translate-x-1/2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-2xl">
              <div className="flex items-center gap-1.5">
                <input
                  aria-label="Wire label"
                  value={selWire.label}
                  maxLength={40}
                  placeholder="Wire label (e.g. Two Conductor)"
                  onFocus={labelFocus}
                  onBlur={labelBlur}
                  onChange={(e) => updateWire(selWire.uid, { label: e.target.value }, false)}
                  className="mono min-w-0 flex-1 rounded-lg bg-[var(--surface-2)] px-2.5 py-2 text-sm outline-none"
                />
                <IconButton label="Delete wire" danger onClick={deleteSelection}>
                  🗑
                </IconButton>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {WIRE_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={`Wire color ${c.name}`}
                    title={c.name}
                    onClick={() => updateWire(selWire.uid, { color: c.value })}
                    className={`h-8 w-8 rounded-full border-2 ${selWire.color === c.value ? "border-[var(--accent)]" : "border-[var(--border)]"}`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Segmented
                  label="Wire style"
                  options={[
                    { value: "solid", text: "Solid" },
                    { value: "dashed", text: "Dashed / poly" },
                  ]}
                  value={selWire.style}
                  onChange={(v) => updateWire(selWire.uid, { style: v })}
                />
                <Segmented
                  label="Wire route"
                  options={[
                    { value: "elbow", text: "Elbow" },
                    { value: "straight", text: "Straight" },
                    { value: "curve", text: "Curve" },
                  ]}
                  value={selWire.route}
                  onChange={(v) => updateWire(selWire.uid, { route: v })}
                />
              </div>
            </TapOnly>
          )}
        </section>
      </div>

      <div className="pb-safe border-t border-[var(--border)] bg-[var(--surface)] md:hidden">
        <button type="button" aria-expanded={paletteOpen} className="flex w-full items-center justify-between px-4 py-2.5 font-semibold" onClick={() => setPaletteOpen(!paletteOpen)}>
          <span>＋ Add device</span>
          <span aria-hidden="true">{paletteOpen ? "▾" : "▴"}</span>
        </button>
        {paletteOpen && (
          <TapOnly className="h-[34dvh]">
            <Palette onAdd={addDevice} />
          </TapOnly>
        )}
      </div>
    </div>
  );
}
