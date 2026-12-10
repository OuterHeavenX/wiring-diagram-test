// SVG pieces drawn on the canvas: wires, devices and their labels.
// Memoized so dragging one device doesn't redraw everything else.

import { memo } from "react";
import { INK, MONO } from "../devices/shapes.jsx";
import { TERMINAL_DOT } from "../lib/geometry.js";

const HALO = "#fbfcfe";

const isLoose = (end) => !("deviceUid" in end) && !("wireUid" in end);

/**
 * Dot where a wire ends. A loose end (not on a terminal or another wire) is
 * hollow, so it never looks connected when it isn't.
 */
function EndDot({ at, end, color }) {
  return isLoose(end) ? (
    <circle cx={at.x} cy={at.y} r={5} fill={HALO} stroke={color} strokeWidth={2.2} />
  ) : (
    <circle cx={at.x} cy={at.y} r={3.6} fill={color} />
  );
}

/** A routed wire. The thick transparent copy on top makes it easy to tap. */
export const WireView = memo(function WireView({ wire, route, selected, onPointerDown }) {
  const { a, b, d, labelPoint } = route;
  return (
    <g>
      {selected && <path data-export-hide d={d} fill="none" stroke="#e8590c" strokeWidth={7} strokeOpacity={0.45} strokeLinecap="round" />}
      <path
        d={d}
        fill="none"
        stroke={wire.color}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin={wire.route === "straight" ? "miter" : "round"}
        strokeDasharray={wire.style === "dashed" ? "7 5" : undefined}
      />
      <EndDot at={a} end={wire.from} color={wire.color} />
      <EndDot at={b} end={wire.to} color={wire.color} />
      {wire.label && (
        <text
          x={labelPoint.x}
          y={labelPoint.y - 7}
          textAnchor="middle"
          fontFamily={MONO}
          fontSize={12}
          fontWeight={600}
          fill={INK}
          stroke={HALO}
          strokeWidth={3.5}
          paintOrder="stroke"
        >
          {wire.label}
        </text>
      )}
      <path data-export-hide d={d} fill="none" stroke="transparent" strokeWidth={20} onPointerDown={(e) => onPointerDown(e, wire.uid)} />
    </g>
  );
});

/** The short piece of wire from the terminal to the device edge, drawn above devices. */
export const WireStubs = memo(function WireStubs({ wire, route }) {
  const dash = wire.style === "dashed" ? "7 5" : undefined;
  return (
    <g pointerEvents="none">
      <path d={`M ${route.a.x} ${route.a.y} L ${route.stubA.x} ${route.stubA.y}`} fill="none" stroke={wire.color} strokeWidth={2.6} strokeLinecap="round" strokeDasharray={dash} />
      <path d={`M ${route.b.x} ${route.b.y} L ${route.stubB.x} ${route.stubB.y}`} fill="none" stroke={wire.color} strokeWidth={2.6} strokeLinecap="round" strokeDasharray={dash} />
      <EndDot at={route.a} end={wire.from} color={wire.color} />
      <EndDot at={route.b} end={wire.to} color={wire.color} />
    </g>
  );
});

/** Where a device sits: shared, so its shape and its terminals land together. */
const placement = (device, def) =>
  `translate(${device.x} ${device.y}) rotate(${device.rotation}) scale(${device.scale}) translate(${-def.w / 2} ${-def.h / 2})`;

/**
 * A placed device: the box, the drawing inside it and its label. Its terminals
 * are drawn by DeviceTerminals instead, in a layer of their own.
 */
export const DeviceView = memo(function DeviceView({ device, def, selected, onPointerDown }) {
  const lines = device.label.split("\n");
  const labelX = def.labelX ?? def.w / 2;
  return (
    <g transform={placement(device, def)} onPointerDown={(e) => onPointerDown(e, device)} style={{ cursor: "grab" }}>
      {selected && (
        <rect data-export-hide x={-7} y={-7} width={def.w + 14} height={def.h + 14} fill="none" stroke="#e8590c" strokeWidth={1.8 / device.scale} strokeDasharray="6 4" rx={6} />
      )}
      <rect x={0} y={0} width={def.w} height={def.h} fill="transparent" />
      {def.draw()}
      {device.label && def.labelPos === "inside" && (
        <text
          x={labelX}
          y={def.h / 2 - (lines.length - 1) * 8 + (def.labelDy ?? 22)}
          textAnchor="middle"
          fontFamily={MONO}
          fontSize={def.labelSize ?? 13}
          fontWeight={700}
          fill={INK}
        >
          {lines.map((line, i) => (
            <tspan key={i} x={labelX} dy={i === 0 ? 0 : 16}>
              {line}
            </tspan>
          ))}
        </text>
      )}
    </g>
  );
});

/**
 * The terminals of one device, drawn in a layer above every device's body, so
 * that a terminal you can see is a terminal you can tap. Kept inside a device's
 * own group, as they were, a device placed later covered the terminals of one
 * placed earlier - its whole box is a tap target, invisible but there - and the
 * tap arrived at the wrong device, from the wrong terminal.
 * wiringTerminal: id of this device's terminal a wire is being drawn from (or null)
 * wiring: true while any wire is being drawn (all terminals glow)
 */
export const DeviceTerminals = memo(function DeviceTerminals({ device, def, selected, wiring, wiringTerminal, onTerminal }) {
  const showTerminalText = (selected || wiring) && !def.ownTerminalLabels;
  const focusable = selected || wiring;
  return (
    <g data-export-hide transform={placement(device, def)}>
      {def.terminals.map((t) => {
        const isStart = wiringTerminal === t.id;
        const isTarget = wiring && !isStart;
        const lit = isStart || isTarget;
        return (
          <g key={t.id}>
            <g className={isStart ? "terminal-start" : isTarget ? "terminal-target" : "terminal-point"} pointerEvents="none">
              {/* At rest the dot is drawn exactly as wide as a press has to land
                  to count as being on it, so the two can't drift apart. */}
              <circle className={lit ? "terminal-halo" : undefined} cx={t.x} cy={t.y} r={isStart ? 13 : isTarget ? 11 : TERMINAL_DOT} fill="#ffb020" opacity={lit ? undefined : 0.16} />
              {lit && <circle cx={t.x} cy={t.y} r={isStart ? 10 : 8.5} fill="none" stroke="#e8590c" strokeWidth={2.4} />}
              <circle
                cx={t.x}
                cy={t.y}
                r={isStart ? 7.5 : isTarget ? 6.5 : 5}
                fill={isStart ? "#e8590c" : isTarget ? "#ffb020" : "#ffffff"}
                stroke={lit ? "#9a3412" : INK}
                strokeWidth={lit ? 2.2 : 1.8}
              />
            </g>
            {showTerminalText && (
              <text
                x={t.x}
                y={t.y >= def.h - 2 ? t.y + 17 : t.y - 13}
                textAnchor="middle"
                fontFamily={MONO}
                fontSize={lit ? 11 : 9.5}
                fontWeight={700}
                fill={isStart ? "#9a3412" : INK}
                stroke={HALO}
                strokeWidth={3.5}
                paintOrder="stroke"
                pointerEvents="none"
              >
                {t.label}
              </text>
            )}
            <circle
              cx={t.x}
              cy={t.y}
              r={16}
              fill="transparent"
              role="button"
              aria-label={`Terminal ${t.name ?? t.label} on ${device.label || def.name}`}
              aria-pressed={isStart}
              tabIndex={focusable ? 0 : -1}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onTerminal(device.uid, t.id);
                }
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onTerminal(device.uid, t.id, e);
              }}
              style={{ cursor: "crosshair" }}
            />
          </g>
        );
      })}
    </g>
  );
});

/** Label printed under a device (for labelPos "below"). */
export const BelowLabel = memo(function BelowLabel({ device, def }) {
  const offset = (Math.max(def.w, def.h) / 2) * device.scale;
  return (
    <text
      x={device.x}
      y={device.y + offset + 17}
      textAnchor="middle"
      fontFamily={MONO}
      fontSize={13}
      fontWeight={600}
      fill={INK}
      stroke={HALO}
      strokeWidth={3.5}
      paintOrder="stroke"
      pointerEvents="none"
    >
      {device.label}
    </text>
  );
});
