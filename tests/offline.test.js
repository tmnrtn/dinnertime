/* What sw.js keeps for offline use has to be everything the page loads: a gap only shows with no network, mid-cook. */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const site = new URL("../site/", import.meta.url);
const read = (f) => readFileSync(new URL(f, site), "utf8");
const FILES = JSON.parse(/const FILES = (\[[^\]]*\])/.exec(read("sw.js"))[1]);

test("everything the page loads is kept for offline use", () => {
  const html = [...read("index.html").matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  const icons = JSON.parse(read("manifest.json")).icons.map((i) => i.src).filter((f) => !f.includes("maskable"));
  const scripts = readdirSync(site).filter((f) => f.endsWith(".js") && f !== "sw.js");
  const imports = scripts.flatMap((f) => [...read(f).matchAll(/\bfrom\s+"\.\/([^"]+)"|\bimport\(?\s*"\.\/([^"]+)"/g)].map((m) => m[1] || m[2]));
  assert.ok(html.includes("app.js") && html.includes("style.css") && imports.includes("planner.js"));
  for (const f of new Set([...html, ...icons, ...imports])) assert.ok(FILES.includes(f), `${f} isn't in FILES in sw.js`);
});

test("everything kept for offline use exists", () => {
  for (const f of FILES) assert.ok(existsSync(new URL(f === "./" ? "index.html" : f, site)), `${f} is in FILES but not in site/`);
});
