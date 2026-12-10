// Saving diagrams in this browser (localStorage).
//
// Library format (key below):
//   { version: 2, nextId, diagrams: [{ id, name, doc, updatedAt }] }
// Every write re-reads storage first, so two open tabs don't wipe out each
// other's other diagrams.

import { normalizeDoc } from "./diagram.js";

export const LIBRARY_KEY = "wiring-diagram-app.library.v2";
const OLD_KEY = "wiring-diagram-app.diagrams.v1"; // version 1 (Muse export); left in place as a backup
const BACKUP_PREFIX = "wiring-diagram-app.unreadable-backup.";
const DEFAULT_NAME = "Untitled Diagram";

export const cleanName = (name) => (typeof name === "string" ? name.trim().slice(0, 80) : "") || DEFAULT_NAME;

/** True while the library in storage couldn't be read and couldn't be backed up; writes are blocked. */
let writeBlocked = false;
export const isWriteBlocked = () => writeBlocked;

function friendlyError(err) {
  if (err && (err.name === "QuotaExceededError" || err.code === 22 || err.code === 1014))
    return new Error("This browser's storage is full. Export a backup, then delete diagrams you don't need.");
  if (err instanceof Error && err.message) return err;
  return new Error("Couldn't save to this browser's storage.");
}

function write(lib) {
  if (writeBlocked)
    throw new Error("Saving is paused because your saved diagrams couldn't be read. Export this diagram to keep it.");
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(lib));
  } catch (err) {
    throw friendlyError(err);
  }
}

function cleanLibrary(raw) {
  const diagrams = (Array.isArray(raw?.diagrams) ? raw.diagrams : [])
    .filter((d) => d && typeof d.id === "number")
    .map((d) => ({
      id: d.id,
      name: cleanName(d.name),
      doc: normalizeDoc(d.doc ?? d.data),
      updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : typeof d.updated_at === "string" ? d.updated_at : new Date(0).toISOString(),
    }));
  const maxId = diagrams.reduce((m, d) => Math.max(m, d.id), 0);
  return { version: 2, nextId: typeof raw?.nextId === "number" && raw.nextId > maxId ? raw.nextId : maxId + 1, diagrams };
}

function freshLibrary() {
  return { version: 2, nextId: 2, diagrams: [{ id: 1, name: DEFAULT_NAME, doc: { devices: [], wires: [] }, updatedAt: new Date().toISOString() }] };
}

/**
 * Reads the library. Returns { library, warning }. Never throws.
 * - Moves version-1 data over the first time.
 * - If saved data is unreadable it is copied to a backup key before anything
 *   new is written, so nothing is lost.
 */
export function loadLibrary() {
  let warning = null;
  let raw;
  try {
    raw = localStorage.getItem(LIBRARY_KEY);
  } catch {
    writeBlocked = true;
    return { library: freshLibrary(), warning: "This browser is blocking storage, so diagrams can't be saved here. Use Export to keep your work." };
  }

  if (raw != null) {
    try {
      const lib = cleanLibrary(JSON.parse(raw));
      if (lib.diagrams.length) return { library: lib, warning };
    } catch {
      try {
        localStorage.setItem(BACKUP_PREFIX + new Date().toISOString(), raw);
        warning = "Your saved diagrams couldn't be read. A backup copy was kept in this browser and a new list was started.";
      } catch {
        writeBlocked = true;
        return {
          library: freshLibrary(),
          warning: "Your saved diagrams couldn't be read, and there's no room to back them up. Saving is paused so nothing gets overwritten.",
        };
      }
    }
  } else {
    try {
      const old = localStorage.getItem(OLD_KEY);
      if (old != null) {
        const lib = cleanLibrary(JSON.parse(old));
        if (lib.diagrams.length) {
          write(lib);
          return { library: lib, warning };
        }
      }
    } catch {
      /* unreadable old data stays where it is under its own key */
    }
  }

  const lib = freshLibrary();
  try {
    write(lib);
  } catch (err) {
    warning = err.message;
  }
  return { library: lib, warning };
}

/**
 * The library as it stands, for a write to build on. It refuses in the app's
 * own words rather than the browser's: whatever goes wrong here reaches the
 * owner as a message on screen, and "The operation is insecure" or "Unexpected
 * token < in JSON at position 0" tells them nothing about their drawing. It
 * throws rather than starting a fresh list, so a save never writes over saved
 * work that merely couldn't be read this time.
 */
function read() {
  let raw;
  try {
    raw = localStorage.getItem(LIBRARY_KEY);
  } catch {
    throw new Error("This browser is blocking storage, so diagrams can't be saved here. Use Export to keep your work.");
  }
  if (raw == null) return freshLibrary();
  try {
    return cleanLibrary(JSON.parse(raw));
  } catch {
    throw new Error("Your saved diagrams couldn't be read, so nothing was written over them. Use Export to keep this one.");
  }
}

/** Diagrams, most recently edited first. */
export function sortedDiagrams(lib) {
  return [...lib.diagrams].sort((a, b) => (a.updatedAt === b.updatedAt ? b.id - a.id : a.updatedAt < b.updatedAt ? 1 : -1));
}

export function createDiagram(name, doc = { devices: [], wires: [] }) {
  const lib = read();
  const diagram = { id: lib.nextId, name: cleanName(name), doc: normalizeDoc(doc), updatedAt: new Date().toISOString() };
  lib.nextId += 1;
  lib.diagrams.push(diagram);
  write(lib);
  return { library: lib, diagram };
}

export function saveDiagram(id, name, doc) {
  const lib = read();
  const diagram = lib.diagrams.find((d) => d.id === id);
  if (!diagram) throw new Error("That diagram no longer exists. Use Export to keep a copy.");
  diagram.name = cleanName(name);
  diagram.doc = doc;
  diagram.updatedAt = new Date().toISOString();
  write(lib);
  return { library: lib, diagram };
}

export function deleteDiagram(id) {
  const lib = read();
  lib.diagrams = lib.diagrams.filter((d) => d.id !== id);
  write(lib);
  return { library: lib };
}

export function readLibrary() {
  return read();
}

/** Ask the browser not to clear our storage when space runs low (Chrome/Firefox honor this). */
export function requestPersistentStorage() {
  try {
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    /* not supported */
  }
}
