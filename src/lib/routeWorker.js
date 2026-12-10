// Runs wire routing on a background thread so the screen never freezes,
// even on big diagrams. Bundled into the page by scripts/build.mjs.
import { routeAll } from "./router.js";

self.onmessage = (e) => {
  const { id, doc, prior } = e.data;
  // Word that the job arrived, then a word after each wire. The page has no
  // other way to tell this thread working from this thread gone: while routing
  // runs, nothing else here gets a turn, so a question would go unanswered too.
  self.postMessage({ id, done: 0, total: doc.wires.length });
  const { routes, usage } = routeAll(doc, prior, (done, total) => self.postMessage({ id, done, total }));
  self.postMessage({ id, routes, usage });
};
