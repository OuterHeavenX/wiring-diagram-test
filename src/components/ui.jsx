// Small shared buttons.

import { useEffect, useRef } from "react";

/**
 * How long after a panel appears a second tap at the same spot is read as part
 * of the gesture that opened it. Two taps of one double tap land 60-300ms
 * apart.
 */
const SETTLE_MS = 500;

/** The clock the browser timestamps events with. */
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/**
 * A panel that acts only on taps meant for it.
 *
 * Tapping a device or opening a menu puts one of these under the finger, and
 * two things then land on whatever button has appeared there. One is the
 * browser's own click at the end of that same touch: it carries no press of its
 * own on the panel, so it is dropped (this is what deleted a device on one tap
 * in v2.5.12, and what otherwise drops a caret into a field nobody aimed at,
 * where a later Enter would fire it). The other is the second tap of a double
 * tap, which does have a press of its own and is only told apart by the browser
 * counting it as the second click of one gesture - at the same spot, within a
 * moment of the panel appearing. A tap somewhere else counts as the first click
 * of its own gesture and goes through, so a quick deliberate tap on a menu item
 * still works. After the panel has been on screen a moment, everything works
 * normally: a press held as long as you like, and a button tapped twice over.
 * A click from the keyboard reports no press at all (detail 0) and is always
 * let through.
 */
export function TapOnly({ children, ...rest }) {
  const openedAt = useRef(0);
  const pressed = useRef(false);
  useEffect(() => {
    openedAt.current = now();
  }, []);
  const settling = () => now() - openedAt.current < SETTLE_MS;
  const drop = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      {...rest}
      onPointerDownCapture={() => {
        pressed.current = true;
      }}
      onMouseDownCapture={(e) => {
        // The browser aims this at whatever is under the finger now, which is
        // how focus lands on a button the owner never pressed.
        if (!pressed.current || (settling() && e.detail > 1)) drop(e);
      }}
      onClickCapture={(e) => {
        const mine = e.detail === 0 || (pressed.current && !(settling() && e.detail > 1));
        pressed.current = false;
        if (!mine) drop(e);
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
