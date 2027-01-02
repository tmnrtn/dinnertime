/* Documents shared with the server, usable offline.
 *
 * Every edit is an op ({p: path, v: value} or {p: path, del: true}). It's applied here at once, kept in a
 * queue in localStorage, and sent when the server can be reached. The server answers with its own copy, and
 * whatever is still queued is applied on top, so another device's edits and ours both survive.
 *
 * Two tabs share the queue: it's read from localStorage before each change to it, and an edit is known by its `k`.
 */
const DOC = "dt:doc:";
const QUEUE = "dt:queue";
const LIST = "dt:list";
const WHO = "dt:who";

const read = (k, fallback) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; }
};
let cleared = false;          // everything here has been forgotten, and the page is about to start again: write nothing more
const write = (k, v) => {
  if (cleared) return true;
  const s = JSON.stringify(v);
  do { try { localStorage.setItem(k, s); return true; } catch { /* full, or blocked: still works online */ } } while (makeRoom(k));
  return false;
};
/** Who this device is signed in as, as far as it knows: {id, name, admin, claude, first}, or null. */
export const signedInAs = () => read(WHO, null);
export const signInAs = (user) => write(WHO, user);
/** Forget everything kept on this device, which belongs to whoever was signed in, before the page starts again as `user` or as nobody. */
export function wipe(user = null) {
  for (const k of Object.keys(localStorage)) if (k.startsWith("dt:")) localStorage.removeItem(k);
  if (user) signInAs(user);
  cleared = true;
}
/** Let go of the oldest stored meal that nothing here still needs: not cooking, nothing waiting to be sent, and not the one being
 *  written. It's on the server, and downloads again when it's opened. False if there's nothing to let go of. */
function makeRoom(writing) {
  const waiting = new Set(read(QUEUE, []).map((q) => DOC + q.id));
  const old = Object.keys(localStorage).filter((k) => k.startsWith(DOC) && k !== writing && !waiting.has(k)).map((k) => ({ k, doc: read(k, null)?.doc }))
    .filter((x) => x.doc?.kind === "meal" && !x.doc.live && !x.doc.paused && Date.parse(x.doc.serveAt) < Date.now() - 864e5).sort((a, b) => (a.doc.serveAt < b.doc.serveAt ? -1 : 1))[0];
  if (!old) return false;
  localStorage.removeItem(old.k);
  return true;
}

const key = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

/** Whether an `idle` or `soon` op has been overtaken by what's happened to the meal since (see applyOp()). */
const overtaken = (doc, op) => (op.idle && doc?.live) || (op.soon && !doc?.asap);

/** `new` on an op for a whole document starts it only if there isn't one: a device that hasn't seen it can't replace it. `init` does the
 *  same for part of one, such as the first tick on a list. `idle` is part of planning: from a phone that was offline, it mustn't
 *  replace the times of a meal that somebody has started cooking since. `soon` is the soonest a meal could be, worked out again as
 *  time goes by: it mustn't replace a time that somebody has chosen since. */
export function applyOp(doc, op) {
  if (overtaken(doc, op)) return doc;
  if (!op.p.length) return op.new && Object.keys(doc || {}).length ? doc : structuredClone(op.v);
  let node = doc;
  for (const k of op.p.slice(0, -1)) {
    node = Object.hasOwn(node, k) ? node[k] : null;
    if (!node || typeof node !== "object" || Array.isArray(node)) return doc;
  }
  const last = op.p.at(-1);
  if (op.init && node[last] !== undefined && node[last] !== null) return doc;
  if (op.del) delete node[last]; else node[last] = structuredClone(op.v);
  return doc;
}

export class HttpError extends Error {
  constructor(status, message, data = null) { super(message); this.status = status; this.data = data; }
}

export async function api(path, { method = "GET", body, timeout = 10000 } = {}) {
  const user = signedInAs()?.id;          // so that the server refuses it if somebody else has signed in here since
  const res = await fetch("api/" + path, {
    method, signal: AbortSignal.timeout(timeout),
    headers: { ...(user ? { "X-Dinnertime-User": user } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let data = null;
  try { data = await res.json(); } catch { /* a proxy's error page */ }
  if (!res.ok || data === null) throw new HttpError(res.status, data?.error || `The server answered ${res.status}`, data);
  return data;
}

export class Store {
  constructor(onChange) {
    this.onChange = onChange;
    cleared = false;
    this.stored = true;          // false while the queue can't be written down, and this copy is the only one
    this.#save(read(QUEUE, []).map((q) => (q.k ? q : { ...q, k: key() })));
    this.docs = {};
    this.gone = new Set();       // what the server has said there isn't one of
    this.online = true;
    this.signedOut = false;      // the server can be reached, but wants this device to sign in again. Nothing here is lost meanwhile
    this.sending = null;
  }

  #reached() { this.online = true; this.signedOut = false; }
  #unreached(e) {
    this.online = false;
    this.signedOut = e instanceof HttpError && e.status === 401 && !!e.data?.signin;          // a proxy can answer 401 too
  }

  get(id) {
    if (!(id in this.docs)) this.docs[id] = read(DOC + id, null);
    return this.docs[id]?.doc || null;
  }

  list() { return read(LIST, []); }
  /** Whether a document can be opened with no server. */
  here(id) { return !!this.get(id); }

  #load() {
    if (this.stored) this.queue = read(QUEUE, []);
    return this.queue;
  }
  #save(queue) {
    this.queue = queue;
    this.stored = write(QUEUE, queue);
  }

  pending(id) { return this.queue.filter((q) => q.id === id); }

  commit(id, ops) {
    let doc = this.get(id) || {};
    for (const op of ops) doc = applyOp(doc, op);
    this.docs[id] = { rev: this.docs[id]?.rev || 0, doc };
    write(DOC + id, this.docs[id]);
    this.gone.delete(id);
    if (doc.kind === "meal") {
      const { by, shared } = this.list().find((m) => m.id === id) || {};
      const row = { ...(by ? { by } : {}), ...(shared ? { shared } : {}), id, name: doc.name, serveAt: doc.serveAt, dishes: Object.keys(doc.dishes).length, live: !!doc.live, ...(doc.asap ? { asap: true } : {}) };
      write(LIST, [row, ...this.list().filter((m) => m.id !== id)].sort((a, b) => (a.serveAt < b.serveAt ? 1 : -1)));
    }
    this.#save([...this.#load(), ...ops.map((op) => ({ id, op, k: key() }))]);
    this.onChange(id);
    this.flush();
  }

  /** Send what's queued, one document at a time, in order. */
  flush() {
    this.sending ||= this.#send().finally(() => { this.sending = null; });
    return this.sending;
  }

  /** The edits at the front of the queue that are for the same document. */
  #batch() {
    const other = this.queue.findIndex((q) => q.id !== this.queue[0].id);
    return other < 0 ? [...this.queue] : this.queue.slice(0, other);
  }

  async #send() {
    while (this.#load().length) {
      const batch = this.#batch();
      const { id } = batch[0];
      const sent = new Set(batch.map((q) => q.k));
      /** Take the batch off the queue, which may have changed while it was being sent. False if the document was let go. */
      const settle = () => {
        const kept = this.docs[id] !== null;
        this.#save(this.#load().filter((q) => !sent.has(q.k)));
        return kept;
      };
      try {
        const res = await api(`docs/${id}/ops`, { method: "POST", body: { ops: batch.map((q) => q.op) } });
        this.#reached();
        if (settle()) this.#accept(id, res);
      } catch (e) {
        // A 4xx will never succeed: drop it and take the server's copy. 403 is the proxy, off the home network.
        const refused = e instanceof HttpError && [400, 404, 413].includes(e.status);
        if (!refused) { this.#unreached(e); this.onChange(null); return; }
        settle();
        if (e.status === 404) this.forget(id);
        else if (this.docs[id]) { this.docs[id].rev = -1; write(DOC + id, this.docs[id]); }
        this.onChange(id);
      }
    }
  }

  #accept(id, res) {
    let doc = res.doc;
    for (const q of this.pending(id)) doc = applyOp(doc, q.op);
    this.docs[id] = { rev: res.rev, doc };
    write(DOC + id, this.docs[id]);
    this.onChange(id);
  }

  forget(id) {
    this.docs[id] = null;
    localStorage.removeItem(DOC + id);
    localStorage.removeItem("dt:me:" + id);
    this.#save(this.#load().filter((q) => q.id !== id));
    write(LIST, this.list().filter((m) => m.id !== id));
  }

  /** Fetch a document if the server has a newer one. */
  async pull(id) {
    await this.flush();
    if (this.queue.length) return;
    const was = this.online;
    try {
      this.get(id);
      const had = this.docs[id];
      const res = await api(`docs/${id}?rev=${this.docs[id]?.rev ?? -1}`);
      this.#reached();
      // An answer from before an edit made here meanwhile is out of date. The next one won't be.
      const stale = this.docs[id] !== had || this.pending(id).length;
      const known = this.gone.has(id);
      if (res.missing) this.gone.add(id); else this.gone.delete(id);
      if (res.missing && had && !stale) { this.forget(id); this.onChange(id); }
      else if (!res.missing && !res.unchanged && !stale) this.#accept(id, res);
      else if (!was) this.onChange(null);
      else if (res.missing && !known) this.onChange(id);
    } catch (e) {
      const out = this.signedOut;
      this.#unreached(e);
      if (was || out !== this.signedOut) this.onChange(null);
    }
  }

  /** Download the meals that are coming up or being cooked, so that they're here before they're needed. */
  async stockUp(now = Date.now()) {
    if (this.stocking) return;        // the last time is still going: a long list, or a slow connection
    this.stocking = true;
    for (const row of this.list().filter((x) => x.live || Date.parse(x.serveAt) > now - 432e5)) {
      if (this.get(row.id) && (row.rev === undefined || this.docs[row.id].rev === row.rev)) continue;
      await this.pull(row.id);
      if (!this.online) break;
    }
    this.stocking = false;
  }

  async pullList() {
    await this.flush();
    if (this.queue.length) return;
    try {
      const fresh = await api("docs");
      this.#reached();
      write(LIST, fresh);
    } catch (e) { this.#unreached(e); }
    this.onChange(null);
  }

  /** Bring back something deleted. */
  async restore(id) {
    const res = await api(`deleted/${id}`, { method: "POST", body: {} });
    this.gone.delete(id);
    this.#accept(id, res);
    await this.pullList();
  }

  async remove(id) {
    await this.flush();          // an edit still on its way could bring it back
    await api(`docs/${id}`, { method: "DELETE" });
    this.forget(id);
    this.gone.add(id);
    this.onChange(id);
  }
}
