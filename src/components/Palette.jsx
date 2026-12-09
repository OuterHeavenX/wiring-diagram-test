// Device palette: search, category chips and the grid of devices to add.

import { memo, useState } from "react";
import { CATEGORIES, DEVICES } from "../devices/library.jsx";
import { INK, MONO } from "../devices/shapes.jsx";

export const Palette = memo(function Palette({ onAdd }) {
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = DEVICES.filter((d) => (category === "All" || d.category === category) && d.name.toLowerCase().includes(q));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-2 pt-2">
        <input
          aria-label="Search devices"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search devices…"
          className="w-full rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)]"
        />
        <div className="flex flex-wrap gap-1 py-2">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${category === c ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--surface-2)] text-[var(--dim)]"}`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {shown.length === 0 ? (
          <p className="px-1 py-4 text-sm text-[var(--dim)]">No devices match “{query}”.</p>
        ) : (
          <div className="grid grid-cols-4 gap-1.5 md:grid-cols-3">
            {shown.map((d) => (
              <button
                key={d.type}
                type="button"
                aria-label={`Add ${d.name}`}
                onClick={() => onAdd(d)}
                className="flex flex-col items-center gap-1 rounded-xl bg-[var(--paper)] p-1.5 text-center shadow-sm active:ring-2 active:ring-[var(--accent)]"
              >
                <svg viewBox={`-4 -4 ${d.w + 8} ${d.h + 8}`} className="h-12 w-full" aria-hidden="true">
                  {d.draw()}
                  {d.paletteText && (
                    <text x={d.w / 2} y={d.h / 2 + 6} textAnchor="middle" fontFamily={MONO} fontSize={17} fontWeight={700} fill={INK}>
                      {d.paletteText}
                    </text>
                  )}
                </svg>
                <span className="text-[11px] leading-tight font-medium text-[#33475c]">{d.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
