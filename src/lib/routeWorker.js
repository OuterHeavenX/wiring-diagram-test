// Runs wire routing on a background thread so the screen never freezes,
// even on big diagrams. Bundled into the page by scripts/build.mjs.
import { routeAll } from "./router.js";

self.onmessage = (e) => {
  const { id, doc } = e.data;
  const { routes, usage } = routeAll(doc);
  self.postMessage({ id, routes, usage });
};
