// Builds the app into one self-contained index.html at the repo root
// (plus sw.js for offline use). Run with: npm run build
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { compile } from "tailwindcss";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
const require = createRequire(import.meta.url);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// ---- Version shown in the app (version from package.json) ----
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
let commit = (process.env.GITHUB_SHA || "").slice(0, 7);
if (!commit) {
  try {
    commit = execSync("git rev-parse --short HEAD", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    commit = "";
  }
}
const buildInfo = {
  __APP_VERSION__: JSON.stringify(pkg.version),
  __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  __BUILD_COMMIT__: JSON.stringify(commit),
};

// ---- JavaScript ----
// The wire-routing worker is built first and embedded in the page as text.
const common = {
  bundle: true,
  write: false,
  format: "iife",
  minify: true,
  target: ["es2020", "safari15"],
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', ...buildInfo },
  legalComments: "none",
  logLevel: "warning",
};
const worker = await esbuild.build({ ...common, entryPoints: [join(src, "lib", "routeWorker.js")] });
const workerPlugin = {
  name: "route-worker",
  setup(b) {
    b.onResolve({ filter: /^virtual:route-worker$/ }, () => ({ path: "route-worker", namespace: "virtual" }));
    b.onLoad({ filter: /.*/, namespace: "virtual" }, () => ({ contents: worker.outputFiles[0].text, loader: "text" }));
  },
};
const js = await esbuild.build({
  ...common,
  plugins: [workerPlugin],
  entryPoints: [join(src, "main.jsx")],
});
const jsCode = js.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

// ---- CSS (Tailwind) ----
// Every token in the source files is offered to Tailwind as a possible class
// name; Tailwind ignores anything that isn't one.
const candidates = new Set();
for (const file of walk(src)) {
  if (!/\.(jsx?|html)$/.test(file)) continue;
  for (const tok of readFileSync(file, "utf8").split(/[\s"'`{}<>;=]+/)) if (tok) candidates.add(tok);
}
const cssSource = readFileSync(join(src, "styles.css"), "utf8");
const compiler = await compile(cssSource, {
  base: src,
  async loadStylesheet(id, base) {
    const file =
      id === "tailwindcss" ? require.resolve("tailwindcss/index.css")
      : id.startsWith("tailwindcss/") ? require.resolve(id.endsWith(".css") ? id : `${id}.css`)
      : resolve(base, id);
    return { path: file, base: dirname(file), content: readFileSync(file, "utf8") };
  },
});
const css = (await esbuild.transform(compiler.build([...candidates]), { loader: "css", minify: true, target: ["safari15"] })).code;

// ---- HTML ----
const html = readFileSync(join(src, "index.html"), "utf8")
  .replace("__APP_BUILD__", () => `${pkg.version}+${commit}`) // checked by "Check for updates"
  .replace("/*__CSS__*/", () => css)
  .replace("/*__JS__*/", () => jsCode);
writeFileSync(join(root, "index.html"), html);

const build = createHash("sha256").update(html).digest("hex").slice(0, 12);
const sw = readFileSync(join(src, "sw.js"), "utf8").replace("__BUILD__", build);
writeFileSync(join(root, "sw.js"), sw);

console.log(`Built index.html v${pkg.version} (${(html.length / 1024).toFixed(0)} KB, build ${build})`);
