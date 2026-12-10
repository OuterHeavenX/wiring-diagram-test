// Small shared buttons.

import { useRef } from "react";

/** How long a press on a panel keeps it open to the click that follows. */
const PRESS_GOOD_FOR_MS = 2000;

/**
 * A panel that only acts on a tap that started on it.
 *
 * The touch that opens one of these panels is followed, a moment later, by the
 * browser's own click at the same point - and if the panel has appeared under
 * the finger by then, that click lands on whatever button is now there. One tap
 * on a device could rotate it, resize it, or delete it outright. A click with no
 * press of its own on the panel is that stray one and is dropped; a click from
 * the keyboard, which reports no clicks of its own (detail 0), is not.
 */
export function TapOnly({ children, ...rest }) {
  const pressedAt = useRef(0);
  return (
    <div
      {...rest}
      onPointerDownCapture={(e) => {
        pressedAt.current = e.timeStamp;
      }}
      onClickCapture={(e) => {
        const mine = e.detail === 0 || (pressedAt.current > 0 && e.timeStamp - pressedAt.current < PRESS_GOOD_FOR_MS);
        pressedAt.current = 0;
        if (!mine) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      {children}
    </div>
  );
}

/** Full-width item in the ⋯ menu. */
export function MenuItem({ label, onClick, danger, accent }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg px-2 py-2 text-left hover:bg-[var(--surface-2)] ${danger ? "font-semibold text-red-300" : ""} ${accent ? "font-semibold text-[var(--accent)]" : ""}`}
    >
      {label}
    </button>
  );
}

/** Square icon button used in the selection panels. */
export function IconButton({ label, onClick, danger, children }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-base ${danger ? "text-red-300" : ""}`}
    >
      {children}
    </button>
  );
}

/** Row of mutually exclusive options. */
export function Segmented({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex overflow-hidden rounded-lg border border-[var(--border)]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`px-2.5 py-1.5 text-sm ${value === o.value ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]" : "bg-[var(--surface-2)]"}`}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}
