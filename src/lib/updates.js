// "Check for updates": compares this copy of the app with the live website.
//
// Every build stamps index.html with <meta name="app-build" content="VERSION+COMMIT">.
// We fetch the live page (bypassing the offline cache and the browser cache)
// and compare its stamp with the one this copy was built with.

import { BUILD_COMMIT, VERSION } from "../version.js";

export const BUILD_ID = `${VERSION}+${BUILD_COMMIT}`;

/** Reads the build stamp out of a page's HTML. */
export function buildStamp(html) {
  const m = /<meta name="app-build" content="([^"<>]+)"/.exec(html);
  return m ? m[1] : null;
}

/**
 * Resolves to { status: "current" } or { status: "available", version }.
 * Throws if the live page can't be reached (offline, or opened from a file).
 */
export async function checkForUpdate() {
  // The query string keeps the offline worker from answering with its cached copy.
  const res = await fetch(`index.html?update-check=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const live = buildStamp(await res.text());
  if (!live) throw new Error("No build stamp on the live page");
  if (live === BUILD_ID) return { status: "current" };
  return { status: "available", version: live.split("+")[0] };
}

/** Installs the new offline copy (if any) and reloads into the new version. */
export async function installUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.update();
      const worker = reg.installing || reg.waiting;
      if (worker && worker.state !== "activated") {
        // Wait (up to 8 s) for the new offline copy to finish installing.
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 8000);
          worker.addEventListener("statechange", () => {
            if (worker.state === "activated" || worker.state === "redundant") {
              clearTimeout(t);
              resolve();
            }
          });
        });
      }
    }
  } catch {
    // Reloading still picks up the new page.
  }
  location.reload();
}
