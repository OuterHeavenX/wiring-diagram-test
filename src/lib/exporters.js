// Export (SVG, PNG, diagram files) and import.

import { normalizeDoc } from "./diagram.js";

const FILE_APP = "wiring-diagram-app";

/** Safe file name: no slashes or characters phones/Windows reject. */
export function fileName(name, ext) {
  const base =
    String(name ?? "")
      .replace(/[\\/:*?"<>|#%&{}$!'@+`=\u0000-\u001f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "diagram";
  return `${base}.${ext}`;
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Serializes the canvas SVG cropped to `bounds`, without selection
 * highlights, terminal dots or the grid.
 */
export function svgMarkup(svgEl, bounds, title) {
  const svg = svgEl.cloneNode(true);
  svg.querySelectorAll("[data-export-hide]").forEach((n) => n.remove());
  svg.querySelector("[data-world]")?.removeAttribute("transform");
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("viewBox", `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`);
  svg.setAttribute("width", String(Math.round(bounds.w)));
  svg.setAttribute("height", String(Math.round(bounds.h)));
  for (const attr of ["class", "style", "role", "aria-label"]) svg.removeAttribute(attr);
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("x", String(bounds.x));
  bg.setAttribute("y", String(bounds.y));
  bg.setAttribute("width", String(bounds.w));
  bg.setAttribute("height", String(bounds.h));
  bg.setAttribute("fill", "#ffffff");
  svg.insertBefore(bg, svg.firstChild);
  const t = document.createElementNS("http://www.w3.org/2000/svg", "title");
  t.textContent = title;
  svg.insertBefore(t, svg.firstChild);
  return new XMLSerializer().serializeToString(svg);
}

// iPhone Safari refuses to draw canvases bigger than about 16.7 million pixels.
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 8192;

/** Scale for PNG export: 2x when it fits, smaller for big diagrams. */
export function pngScale(w, h) {
  return Math.max(0.1, Math.min(2, Math.sqrt(MAX_PIXELS / (w * h)), MAX_SIDE / w, MAX_SIDE / h));
}

/** Renders SVG markup to a PNG blob. Rejects with a readable message on failure. */
export function svgToPng(markup, w, h) {
  return new Promise((resolve, reject) => {
    const scale = pngScale(w, h);
    const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no canvas");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This diagram is too big to export as PNG. Try SVG instead."))), "image/png");
      } catch {
        reject(new Error("Couldn't create the PNG. Try SVG instead."));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't create the PNG. Try SVG instead."));
    };
    img.src = url;
  });
}

/** A diagram file holding one or more diagrams. */
export function diagramFile(diagrams) {
  const body = {
    app: FILE_APP,
    version: 2,
    exportedAt: new Date().toISOString(),
    diagrams: diagrams.map((d) => ({ name: d.name, doc: d.doc })),
  };
  return new Blob([JSON.stringify(body, null, 1)], { type: "application/json" });
}

/**
 * Reads an imported file's text. Accepts this app's diagram files, the raw
 * browser-storage format of older versions, or a bare { devices, wires }.
 * Returns [{ name, doc }]. Throws a readable message if nothing usable.
 */
export function parseDiagramFile(text, fallbackName) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a diagram file.");
  }
  let list = [];
  if (raw && Array.isArray(raw.diagrams)) {
    list = raw.diagrams
      .filter((d) => d && (d.doc || d.data))
      .map((d) => ({ name: typeof d.name === "string" ? d.name : fallbackName, doc: normalizeDoc(d.doc ?? d.data) }));
  } else if (raw && Array.isArray(raw.devices)) {
    list = [{ name: fallbackName, doc: normalizeDoc(raw) }];
  }
  if (!list.length) throw new Error("No diagrams found in that file.");
  return list;
}
