// Runs wire routing on a background thread so the screen never freezes,
// even on big diagrams. Bundled into the page by scripts/build.mjs.
import { routeAll } from "./router.js";

self.onmessage = (e) => {
  const { id, doc, prior } = e.data;
  const { routes, usage } = routeAll(doc, prior);
  self.postMessage({ id, routes, usage });
};
