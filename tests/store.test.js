/* Syncing: what happens when answers arrive late, out of order or not at all. A stand-in for the server and localStorage. */
import test from "node:test";
import assert from "node:assert/strict";
import { Store, applyOp, signInAs, wipe } from "../site/store.js";

const disk = new Map();
let room = Infinity;            // how many characters fit
class Disk {
  getItem(k) { return disk.get(k) ?? null; }
  removeItem(k) { disk.delete(k); }
  setItem(k, v) {
    let used = String(v).length;
    for (const [x, y] of disk) if (x !== k) used += y.length;
    if (used > room) throw new Error("QuotaExceededError");
    disk.set(k, String(v));
  }
}
// Object.keys(localStorage) lists what's stored, as in a browser
globalThis.localStorage = new Proxy(new Disk(), { ownKeys: () => [...disk.keys()], getOwnPropertyDescriptor: (o, k) => Object.getOwnPropertyDescriptor(o, k) || (disk.has(k) ? { enumerable: true, configurable: true } : undefined) });
let server, offline, hold, out, asked;
const reset = (docs = {}) => { disk.clear(); room = Infinity; server = docs; offline = false; out = false; hold = () => null; };
globalThis.fetch = async (url, { method, body, headers }) => {
  asked = headers;
  if (offline) throw new TypeError("no network");
  const id = /^api\/docs\/([^/?]+)/.exec(url)[1];
  if (out) return { ok: false, status: 401, json: async () => out };
  let status = 200, answer = { ok: true };
  if (method === "POST") {
    const { ops } = JSON.parse(body);
    if (!server[id] && ops[0].p.length) [status, answer] = [404, { error: "no such document" }];
    else answer = server[id] = { rev: (server[id]?.rev || 0) + 1, doc: ops.reduce(applyOp, structuredClone(server[id]?.doc || {})) };
  } else if (method === "DELETE") delete server[id];
  else answer = !server[id] ? { missing: true } : url.endsWith(`rev=${server[id].rev}`) ? { unchanged: true } : server[id];
  const text = JSON.stringify(answer);
  await hold(method, id);                                      // the answer is on its way
  return { ok: status < 400, status, json: async () => JSON.parse(text) };
};
const soon = () => new Promise((r) => setTimeout(r, 5));
const meal = (o) => ({ kind: "meal", name: "Dinner", serveAt: "2026-12-25T14:00", dishes: {}, ...o });
const store = () => new Store(() => {});
/** Keep back answers of one kind until the function returned is called. */
const holding = (method, id) => { let go; const p = new Promise((r) => { go = r; }); hold = (m, i) => (m === method && i === id ? p : null); return () => { hold = () => null; go(); }; };

test("a slow answer from before an edit doesn't undo it", async () => {
  reset({ a: { rev: 5, doc: meal() } });
  const s = store();
  await s.pull("a");
  server.a = { rev: 6, doc: meal({ name: "Changed elsewhere" }) };
  const go = holding("GET", "a");
  const pulling = s.pull("a");
  await soon();
  s.commit("a", [{ p: ["guests"], v: 9 }]);
  await soon();
  go();
  await pulling;
  assert.deepEqual([s.get("a").guests, s.get("a").name], [9, "Changed elsewhere"]);
});

test("'there isn't one' doesn't throw away one made meanwhile, or anything else waiting", async () => {
  reset();
  const s = store();
  const go = holding("GET", "mine");
  const pulling = s.pull("mine");
  await soon();
  offline = true;
  s.commit("mine", [{ p: [], v: { dishes: { a: 1 } } }]);
  s.commit("other", [{ p: [], v: meal() }]);
  go();
  await pulling;
  offline = false;
  await s.flush();
  assert.deepEqual([server.mine.doc, server.other.doc.name, s.queue], [{ dishes: { a: 1 } }, "Dinner", []]);
});

test("deleting a meal while an edit to it is being sent leaves the others' edits alone", async () => {
  reset({ a: { rev: 1, doc: meal() }, b: { rev: 1, doc: meal() } });
  const s = store();
  await s.pull("a");
  await s.pull("b");
  const go = holding("POST", "a");
  s.commit("a", [{ p: ["name"], v: "Going" }]);
  s.commit("b", [{ p: ["name"], v: "Staying" }]);
  const removing = s.remove("a");
  await soon();
  go();
  await removing;
  assert.deepEqual([server.a, s.get("a"), server.b.doc.name, s.get("b").name], [undefined, null, "Staying", "Staying"]);
});

test("a device that hasn't seen a document adds to it, and doesn't replace it", async () => {
  reset({ mine: { rev: 9, doc: { kind: "library", dishes: { a: "Trifle" } } } });
  const s = store();
  offline = true;
  await s.pull("mine");
  const ops = [{ p: [], v: { kind: "library", dishes: {} }, new: true }, { p: ["dishes", "b"], v: "Ham" }];
  s.commit("mine", ops);
  assert.deepEqual(s.get("mine").dishes, { b: "Ham" });
  await soon();
  offline = false;
  await s.flush();
  assert.deepEqual(server.mine.doc.dishes, { a: "Trifle", b: "Ham" });
  assert.deepEqual(s.get("mine").dishes, { a: "Trifle", b: "Ham" });
});

test("two tabs with no signal both keep their edits", async () => {
  reset({ a: { rev: 1, doc: meal() } });
  const [one, two] = [store(), store()];
  await one.pull("a");
  await two.pull("a");
  offline = true;
  one.commit("a", [{ p: ["name"], v: "One" }]);
  two.commit("a", [{ p: ["guests"], v: 2 }]);
  await soon();
  offline = false;
  await store().flush();                                       // both closed, and the app opened again
  assert.deepEqual([server.a.doc.name, server.a.doc.guests], ["One", 2]);
});

test("a refused edit is replaced by the server's copy, even after a reload", async () => {
  reset({ a: { rev: 3, doc: meal() } });
  const s = store();
  await s.pull("a");
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => (o.method === "POST" ? { ok: false, status: 413, json: async () => ({ error: "too large" }) } : real(url, o));
  s.commit("a", [{ p: ["name"], v: "Refused" }]);
  await soon();
  globalThis.fetch = real;
  const again = store();
  await again.pull("a");
  assert.equal(again.get("a").name, "Dinner");
});

test("edits queued by an older version are sent, and it works when nothing can be stored", async () => {
  reset({ a: { rev: 1, doc: meal() } });
  disk.set("dt:queue", JSON.stringify([{ id: "a", op: { p: ["name"], v: "Old" } }]));
  await store().flush();
  assert.equal(server.a.doc.name, "Old");
  const { setItem } = localStorage;
  localStorage.setItem = () => { throw new Error("full"); };
  const s = store();
  s.commit("a", [{ p: ["name"], v: "New" }]);
  await soon();
  localStorage.setItem = setItem;
  assert.deepEqual([server.a.doc.name, s.queue], ["New", []]);
});

test("coming meals are downloaded before they're opened, and old ones aren't", async () => {
  const now = Date.parse("2026-12-24T12:00");
  reset({ soon: { rev: 2, doc: meal() }, old: { rev: 2, doc: meal({ serveAt: "2025-12-25T14:00" }) }, on: { rev: 1, doc: meal({ serveAt: "2026-12-20T14:00", live: { stages: {} } }) } });
  disk.set("dt:list", JSON.stringify(Object.entries(server).map(([id, d]) => ({ id, rev: d.rev, name: "Dinner", serveAt: d.doc.serveAt, live: !!d.doc.live }))));
  const s = store();
  await s.stockUp(now);
  offline = true;
  const again = store();
  assert.deepEqual([again.here("soon"), again.here("on"), again.here("old")], [true, true, false]);
});

test("not here yet isn't the same as deleted", async () => {
  reset({ a: { rev: 1, doc: meal() } });
  offline = true;
  const s = store();
  await s.pull("a");
  await s.pull("b");
  assert.deepEqual([...s.gone], []);
  offline = false;
  await s.pull("b");
  await s.pull("a");
  assert.deepEqual([[...s.gone], s.here("a")], [["b"], true]);
});

test("with no room left, an old meal goes before an edit does", async () => {
  const big = (at) => meal({ serveAt: at, notes: "x".repeat(1000) });
  reset({ y1: { rev: 1, doc: big("2024-12-25T14:00") }, y2: { rev: 1, doc: big("2025-12-25T14:00") }, now: { rev: 1, doc: meal({ serveAt: "2099-12-25T14:00" }) } });
  const s = store();
  for (const id of ["y1", "y2", "now"]) await s.pull(id);
  offline = true;
  room = [...disk.values()].reduce((a, v) => a + v.length, 0) + 20;
  s.commit("now", [{ p: ["notes"], v: "y".repeat(200) }]);
  assert.deepEqual([disk.has("dt:doc:y1"), disk.has("dt:doc:y2"), s.stored, JSON.parse(disk.get("dt:queue")).length], [false, true, true, 1]);
  // nothing left to let go of: it says so, and still has the edit
  room = 10;
  s.commit("now", [{ p: ["notes"], v: "z".repeat(500) }]);
  assert.equal(s.stored, false);
  await soon();
  room = Infinity; offline = false;
  await s.flush();
  assert.deepEqual([server.now.doc.notes[0], s.stored], ["z", true]);
});

test("signed out by the server, everything's kept until somebody signs in again", async () => {
  reset({ a: { rev: 1, doc: meal() } });
  signInAs({ id: "u1", name: "Tom" });
  const s = store();
  await s.pull("a");
  assert.equal(asked["X-Dinnertime-User"], "u1");
  out = { error: "Sign in first.", signin: true };
  s.commit("a", [{ p: ["name"], v: "Edited" }]);
  await soon();
  await s.pull("a");
  assert.deepEqual([s.signedOut, s.online, s.get("a").name, s.queue.length, server.a.doc.name], [true, false, "Edited", 1, "Dinner"]);
  out = { error: "a proxy's own sign-in" };
  await s.flush();
  assert.deepEqual([s.signedOut, s.queue.length], [false, 1]);
  out = false;
  await s.flush();
  assert.deepEqual([s.signedOut, s.online, server.a.doc.name], [false, true, "Edited"]);
});

test("whose a meal is stays with it when it's edited, and nothing's left for the next person", async () => {
  reset({ a: { rev: 1, doc: meal() } });
  disk.set("dt:list", JSON.stringify([{ id: "a", rev: 1, name: "Dinner", serveAt: "2026-12-25T14:00", by: "Sam" }]));
  disk.set("other-app", "1");
  const s = store();
  await s.pull("a");
  s.commit("a", [{ p: ["name"], v: "New" }]);
  await soon();
  assert.deepEqual([s.list()[0].by, s.list()[0].name], ["Sam", "New"]);
  wipe({ id: "u2" });
  s.commit("a", [{ p: ["name"], v: "Too late" }]);
  await soon();
  assert.deepEqual([...disk.keys()].sort(), ["dt:who", "other-app"]);
});
