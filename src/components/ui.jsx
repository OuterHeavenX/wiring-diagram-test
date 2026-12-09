// Small shared buttons.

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
