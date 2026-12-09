// Shared drawing helpers for the device library.

export const INK = "#17222c";
export const MONO = "ui-monospace, Menlo, monospace";

/** White-filled outline (device bodies). */
export const SOLID = {
  fill: "#ffffff",
  stroke: INK,
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

/** Plain line, no fill. */
export const LINE = {
  fill: "none",
  stroke: INK,
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

/** Thinner line for detail work. */
export const THIN = { ...LINE, strokeWidth: 1.4 };

/** Centered monospace text drawn inside a device. */
export function Txt({ x, y, children, size = 11 }) {
  return (
    <text x={x} y={y} textAnchor="middle" fontFamily={MONO} fontSize={size} fontWeight={600} fill={INK}>
      {children}
    </text>
  );
}

/**
 * A wiring terminal on a device.
 * @param {string} id     stable id saved in diagrams (never rename one that has shipped)
 * @param {string} label  short text printed next to the point
 * @param {number} x      position in the device's own drawing coordinates
 * @param {number} y
 * @param {string} [name] longer name for screen readers / the wiring banner
 * @param {"left"|"right"|"up"|"down"} [dir] which way a wire leaves the point
 */
export const term = (id, label, x, y, name, dir) => ({
  id,
  label,
  x,
  y,
  ...(name ? { name } : {}),
  ...(dir ? { dir } : {}),
});
