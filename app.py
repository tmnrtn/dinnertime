#!/usr/bin/env python3
"""dinnertime: plan and cook a big meal so everything is ready together.

Serves the page (site/) and a small JSON store that phones and desktops share. All scheduling
happens in the browser (site/planner.js), so cooking keeps working if this server is unreachable.

  GET    /api/me                   {"user": {...} | null, "setup": true if there are no accounts yet}
  POST   /api/setup                {"name", "password", "code"}: the first account, which gets everything that's here already
  POST   /api/login                {"name", "password"}
  POST   /api/invite               {"token"}: what a link is for
  POST   /api/join                 {"token", "name", "password"}: make an account, or choose a new password, with a link
  POST   /api/logout               {"others": true} for every device but this one
  POST   /api/me/password          {"old", "new"}
  POST   /api/me/feed              {"on": true} makes a key for GET /api/now, returned once; false takes it away
  GET    /api/people               everybody else here: [{"id", "name"}]
  GET    /api/users                for an admin: accounts, and links that haven't been used
  POST   /api/users                {"claude": true}: a link that makes an account
  POST   /api/users/<id>           {"admin": true, "claude": false}
  POST   /api/users/<id>/reset     a link to choose a new password
  DELETE /api/users/<id>, /api/invites/<id>
  GET    /api/docs                 summaries of the meals you own or that are shared with you
  GET    /api/docs/<id>[?rev=N]    one document; {"rev": N, "unchanged": true} if N is current;
                                   {"missing": true} if there is none
  POST   /api/docs/<id>/ops        {"ops": [{"p": [path...], "v": value} | {"p": [...], "del": true}]}
                                   {"p": [], "v": {...}, "new": true} starts a document only if there isn't one; "init": true does that
                                   for part of one, and "idle": true is ignored if the meal is being cooked,
                                   and "soon": true unless it's to be as soon as possible
  DELETE /api/docs/<id>            kept for 30 days, so that it can come back
  GET    /api/docs/<id>/shares     {"owner": {"id", "name"}, "with": [{"id", "name"}]}
  POST   /api/docs/<id>/shares     {"user": id}
  DELETE /api/docs/<id>/shares/<user>   stop sharing it, or leave it
  GET    /api/deleted              your meals deleted in that time
  POST   /api/deleted/<id>         bring one back
  GET    /api/settings             secrets are reported as set/unset, never returned
  POST   /api/settings             {"ai_key": "...", ...}; "" clears a value
  POST   /api/settings/test-ntfy   {"who": name} for one cook's own topic
  POST   /api/settings/test-ai     a tiny request to each of the two models
  GET    /api/recipes              the cook's Nimblist recipes: [{"id", "title", "yields", "minutes"}]
  GET    /api/recipes/<id>         one of them, with "ingredients", "instructions" and "url"
  GET    /api/lists                the cook's Nimblist shopping lists: [{"id", "name"}]
  POST   /api/lists                {"list": id | "", "name": for a new one, "items": [{"name", "quantity"}], "key": "..."}
  POST   /api/act/<id>/<token>/<act>   a button on a notification: does what the page worked out it would do, once
  GET    /api/now                  what you're cooking, for a dashboard ("Authorization: Bearer <key>", from /api/me/feed): from what the
                                   page wrote, not planned here
  POST   /api/ai/<task>            start a Claude request (ai.TASKS) -> {"job": id}; "live": true uses the quick model
  GET    /api/ai/jobs/<id>[?seen=V&wait=S]   {"state": "running"|"done"|"error", "v": V, ...}. "text" is the reply so
                                   far. With seen and wait, answers when there's something newer than V, or after S seconds
  DELETE /api/ai/jobs/<id>         stop waiting for it
  GET    /health, /version.txt

Edits are path-level "set" operations, so two people tapping on different things never overwrite
each other, and a phone that was offline can replay its queue safely.

Everything in the API needs an account (accounts.py) but signing in and the buttons on notifications, which carry a token of their
own. A meal belongs to whoever made it, and they can share it: then it's edited together, but only its owner can delete it or share it.
So that a web page elsewhere can't reach the API by pointing its own host name at this address (DNS rebinding), requests must name a
host this app is known by.
"""
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import NamedTuple
from urllib.parse import parse_qs, unquote, urlparse

import accounts
import ai
from accounts import ApiError

DB = os.environ.get("DINNERTIME_DB", "/data/dinnertime.db")
SITE = Path(os.environ.get("DINNERTIME_SITE", Path(__file__).parent / "site")).resolve()
PORT = int(os.environ.get("PORT", "8102"))
APP_URL = os.environ.get("APP_URL", "")
ALLOWED_HOSTS = os.environ.get("ALLOWED_HOSTS", "")  # extra host names or addresses, separated by commas
NTFY_URL = os.environ.get("NTFY_URL", "")
NTFY_PUBLIC_URL = os.environ.get("NTFY_PUBLIC_URL", "")  # where a phone finds the same server, if that's somewhere else
NIMBLIST_URL = os.environ.get("NIMBLIST_URL", "").rstrip("/")
VERSION = os.environ.get("DINNERTIME_VERSION", "dev")
SETUP_CODE = os.environ.get("SETUP_CODE", "") or secrets.token_hex(5)  # asked for by the first account, and printed in the log
COOKIE = "dinnertime_session"
OWN_DOCS = {"my-kitchen", "my-dishes"}  # everybody has their own of these, under the same name

JSON_TYPE = "application/json"
NO_DOC = "no such document"
MAX_BODY = 3_000_000
MAX_DOC = 1_000_000
KEY_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
BAD_KEYS = {"__proto__", "constructor", "prototype"}
ALERT_WINDOW = 5 * 60  # don't push an alert more than this many seconds late
ACT_WINDOW = 3 * 3600  # how long the buttons on a notification work
KEEP_DELETED = 30 * 86400
KEEP_BACKUPS = 14

# name -> (environment default, secret?, personal?). A personal one is each user's own, and its environment default is only for the first.
SETTINGS = {
    "ai_key": ("ANTHROPIC_API_KEY", True, False),
    "ai_model": ("DINNERTIME_MODEL", False, False),
    "ai_live_model": ("DINNERTIME_LIVE_MODEL", False, False),
    "ntfy_topic": ("NTFY_TOPIC", False, True),
    "ntfy_token": ("NTFY_TOKEN", True, True),
    "ntfy_people": ("NTFY_PEOPLE", False, True),  # JSON: {cook's name: topic}
    "nimblist_key": ("NIMBLIST_KEY", True, True),
}
PERSONAL = [k for k, (_, _, personal) in SETTINGS.items() if personal]

lock = threading.RLock()


# --- storage -----------------------------------------------------------------------------------
def db():
    c = sqlite3.connect(DB, timeout=10)
    c.row_factory = sqlite3.Row
    return c


def init():
    os.makedirs(os.path.dirname(DB) or ".", exist_ok=True)
    with lock, db() as c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, rev INTEGER, updated REAL, body TEXT);
            CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
            CREATE TABLE IF NOT EXISTS sent (k TEXT PRIMARY KEY, at REAL);
            """ + accounts.SCHEMA
        )
        have = {r["name"] for r in c.execute("PRAGMA table_info(docs)")}
        for column, kind in (("deleted", "REAL"), ("owner", "TEXT")):
            if column not in have:
                c.execute(f"ALTER TABLE docs ADD COLUMN {column} {kind}")
    os.chmod(DB, 0o600)  # it holds password hashes, and can hold the API key


def backup(now=None):
    """Tonight's copy of the database, beside it in backups/, made by SQLite so that it's never half-written. True if one was needed."""
    folder = Path(DB).resolve().parent / "backups"
    to = folder / f"dinnertime-{time.strftime('%Y%m%d', time.localtime(now))}.db"
    if to.exists():
        return False
    folder.mkdir(mode=0o700, exist_ok=True)
    part = to.with_suffix(".part")
    part.unlink(missing_ok=True)
    part.touch(mode=0o600)  # it can hold the API key too
    src, dst = sqlite3.connect(DB, timeout=10), sqlite3.connect(part)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    part.rename(to)
    for old in sorted(folder.glob("dinnertime-*.db"))[:-KEEP_BACKUPS]:
        old.unlink()
    return True


def tidy(now):
    """Forget what was deleted long ago, and which alerts were sent."""
    with lock, db() as c:
        c.execute("DELETE FROM sent WHERE at < ?", (now - 7 * 86400,))
        c.execute("DELETE FROM docs WHERE deleted < ?", (now - KEEP_DELETED,))
        accounts.tidy(c, now)


def check_id(doc_id):
    if not KEY_RE.match(doc_id) or doc_id in BAD_KEYS:
        raise ApiError(400, "bad document id")
    return doc_id


def op_path(op):
    """Where an op goes, checked."""
    if not isinstance(op, dict) or not isinstance(op.get("p"), list):
        raise ApiError(400, "bad op")
    path = op["p"]
    if any(not isinstance(k, str) or not KEY_RE.match(k) or k in BAD_KEYS for k in path):
        raise ApiError(400, "bad path")
    return path


def replace_doc(doc, op):
    """Apply an op for the whole document."""
    if op.get("del") or not isinstance(op.get("v"), dict):
        raise ApiError(400, "a whole-document op needs an object")
    return doc if op.get("new") and doc else op["v"]


def parent_of(doc, path):
    """What the last part of a path is in, or None if that isn't there."""
    node = doc
    for k in path[:-1]:
        node = node.get(k) if isinstance(node, dict) else None
        if not isinstance(node, dict):
            return None
    return node


def apply_op(doc, op):
    """Apply one op and return the document. Ops whose parent has gone are ignored (a deleted dish)."""
    path = op_path(op)
    if op.get("idle") and isinstance(doc, dict) and doc.get("live"):
        return doc  # planning, from a phone that didn't know it's being cooked
    if op.get("soon") and isinstance(doc, dict) and not doc.get("asap"):
        return doc  # the soonest it could be, from one that didn't know it's been given a time
    if not path:
        return replace_doc(doc, op)
    node = parent_of(doc, path)
    if node is None:
        return doc
    if op.get("del"):
        node.pop(path[-1], None)
    elif not (op.get("init") and node.get(path[-1]) is not None):
        node[path[-1]] = op.get("v")
    return doc


def get_doc(doc_id):
    with db() as c:
        r = c.execute("SELECT * FROM docs WHERE id=? AND deleted IS NULL", (doc_id,)).fetchone()
    return None if r is None else {"id": doc_id, "rev": r["rev"], "doc": json.loads(r["body"])}


def post_ops(doc_id, ops, owner=None):
    """Apply ops to a document, by the id it's stored under. `owner` is whose it is if this starts it."""
    if not isinstance(ops, list) or not ops:
        raise ApiError(400, "no ops")
    with lock:
        cur = get_doc(doc_id)
        if cur is None:
            if not isinstance(ops[0], dict) or ops[0].get("p") != []:
                raise ApiError(404, NO_DOC)
            cur = {"rev": 0, "doc": {}}
        doc = cur["doc"]
        for op in ops:
            doc = apply_op(doc, op)
        body = json.dumps(doc, separators=(",", ":"))
        if len(body) > MAX_DOC:
            raise ApiError(413, "document too large")
        rev = cur["rev"] + 1
        with db() as c:
            c.execute("INSERT INTO docs (id, rev, updated, body, owner) VALUES (?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET "
                      "rev=excluded.rev, updated=excluded.updated, body=excluded.body, deleted=NULL", (doc_id, rev, time.time(), body, owner))
    return {"id": doc_id, "rev": rev, "doc": doc}


# --- whose a document is --------------------------------------------------------------------------
def stored_id(user, doc_id):
    """The id a document is kept under. No other can look like one of OWN_DOCS': check_id() doesn't allow a "~"."""
    check_id(doc_id)
    return f"{doc_id}~{user.id}" if doc_id in OWN_DOCS else doc_id


def role(user, doc_id):
    """What a user is to a stored document: "owner", "guest", "stranger", or "" if there isn't one. A deleted one is only its owner's."""
    with db() as c:
        r = c.execute("SELECT owner, deleted, (SELECT 1 FROM shares WHERE doc=docs.id AND user=?) AS shared FROM docs WHERE id=?",
                      (user.id, doc_id)).fetchone()
    if r is None:
        return ""
    if r["owner"] == user.id:
        return "owner"
    return "guest" if r["shared"] and r["deleted"] is None else "stranger"


def read_doc(user, doc_id, query=""):
    """A document, or only a word about it if it's the one the page has already."""
    sid = stored_id(user, doc_id)
    d = get_doc(sid) if role(user, sid) in ("owner", "guest") else None
    if d is None:  # an ordinary answer, not an error: "my dishes" doesn't exist until it's used
        return {"id": doc_id, "missing": True}
    if parse_qs(query).get("rev") == [str(d["rev"])]:
        return {"id": doc_id, "rev": d["rev"], "unchanged": True}
    return {**d, "id": doc_id}


def edit_doc(user, doc_id, ops):
    sid = stored_id(user, doc_id)
    with lock:
        if role(user, sid) == "stranger":
            raise ApiError(404, NO_DOC)
        return {**post_ops(sid, ops, user.id), "id": doc_id}


def owned(user, doc_id):
    """Check that a meal is this user's to delete or share, and return the id."""
    who = role(user, check_id(doc_id))
    if who == "guest":
        raise ApiError(403, "Only the person whose meal it is can do that.")
    if who != "owner":
        raise ApiError(404, NO_DOC)
    return doc_id


def delete_doc(user, doc_id):
    sid = stored_id(user, doc_id)
    with lock:
        if role(user, sid) in ("", "stranger"):
            return
        if sid == doc_id:
            owned(user, doc_id)
        with db() as c:
            c.execute("UPDATE docs SET deleted=? WHERE id=? AND deleted IS NULL", (time.time(), sid))


def restore_doc(user, doc_id):
    with lock, db() as c:
        # a new revision, so that no device mistakes an old copy for this one
        if not c.execute("UPDATE docs SET deleted=NULL, rev=rev+1 WHERE id=? AND owner=? AND deleted IS NOT NULL", (doc_id, user.id)).rowcount:
            raise ApiError(404, "That can't be brought back: it's been too long, or it wasn't deleted.")
    return get_doc(doc_id)


def list_docs(user, deleted=False):
    """The user's own meals and those shared with them, which say whose they are; or their own that were deleted."""
    shared = "" if deleted else "OR d.id IN (SELECT doc FROM shares WHERE user=:me)"
    out = []
    with db() as c:
        rows = c.execute(f"""SELECT d.*, u.name AS by, EXISTS (SELECT 1 FROM shares WHERE doc=d.id) AS shared FROM docs d LEFT JOIN users u ON u.id = d.owner
            WHERE d.deleted IS {'NOT ' if deleted else ''}NULL AND (d.owner=:me {shared}) ORDER BY d.updated""", {"me": user.id}).fetchall()
    for r in rows:
        d = json.loads(r["body"])
        if d.get("kind") != "meal":
            continue
        out.append({"id": r["id"], "rev": r["rev"], "updated": r["updated"], "name": d.get("name"),
                    "serveAt": d.get("serveAt"), "dishes": len(d.get("dishes") or {}), "live": bool(d.get("live")),
                    **({"asap": True} if d.get("asap") else {}),
                    **({"by": r["by"]} if r["owner"] != user.id else {}), **({"shared": True} if r["shared"] else {}),
                    **({"deleted": r["deleted"]} if deleted else {})})
    return sorted(out, key=lambda m: str(m["serveAt"] or ""), reverse=True)


def shares(user, doc_id):
    if role(user, check_id(doc_id)) not in ("owner", "guest"):
        raise ApiError(404, NO_DOC)
    with db() as c:
        owner = c.execute("SELECT u.id, u.name FROM docs d JOIN users u ON u.id = d.owner WHERE d.id=?", (doc_id,)).fetchone()
        guests = c.execute("SELECT u.id, u.name FROM shares s JOIN users u ON u.id = s.user WHERE s.doc=? ORDER BY u.name", (doc_id,)).fetchall()
    return {"owner": dict(owner), "with": [dict(r) for r in guests]}


def share(user, doc_id, who):
    with lock:
        owned(user, doc_id)
        if (get_doc(doc_id) or {"doc": {}})["doc"].get("kind") != "meal":
            raise ApiError(400, "Only a meal can be shared.")
        with db() as c:
            if not isinstance(who, str) or who == user.id or not accounts.get_user(c, who):
                raise ApiError(404, "There's nobody like that here.")
            c.execute("INSERT OR IGNORE INTO shares VALUES (?,?,?)", (doc_id, who, time.time()))
    return shares(user, doc_id)


def unshare(user, doc_id, who):
    """Its owner can stop sharing a meal with anybody, and anybody can leave one."""
    check_id(doc_id)
    with lock:
        if who != user.id:
            owned(user, doc_id)
        with db() as c:
            c.execute("DELETE FROM shares WHERE doc=? AND user=?", (doc_id, who))
    return {"ok": True}


# --- settings ----------------------------------------------------------------------------------
def setting(name, user=None):
    """A setting's value. A personal one needs `user`, an id: nobody gets anybody else's."""
    env, _, personal = SETTINGS[name]
    with db() as c:
        if personal:
            r = c.execute("SELECT v FROM user_settings WHERE user=? AND k=?", (user, name)).fetchone()
            who = accounts.get_user(c, user)
        else:
            r = c.execute("SELECT v FROM settings WHERE k=?", (name,)).fetchone()
    if r:
        return r["v"]
    return os.environ.get(env, "") if not personal or (who and who.first) else ""


def store_setting(name, v, user):
    table, keys, ids = ("user_settings", "user, k", (user.id, name)) if SETTINGS[name][2] else ("settings", "k", (name,))
    marks = ",".join("?" * len(ids))
    with lock, db() as c:
        if v:
            c.execute(f"INSERT OR REPLACE INTO {table} ({keys}, v) VALUES ({marks},?)", (*ids, v))
        else:
            c.execute(f"DELETE FROM {table} WHERE ({keys}) = ({marks})", ids)


def may_use_claude(user):
    return user.admin or user.claude


def secret_state(v, stored):
    """What the page is told about a secret setting: whether it's set, and whether by the app or the server's environment."""
    if stored:
        return {"set": bool(v), "source": "app"}
    return {"set": bool(v), "source": "server" if v else ""}


def public_settings(user):
    with db() as c:
        stored = {r["k"] for r in c.execute("SELECT k FROM settings UNION SELECT k FROM user_settings WHERE user=?", (user.id,))}
    out = {"models": ai.MODELS, "ntfy_available": bool(NTFY_URL), "nimblist_available": bool(NIMBLIST_URL), "app_url": APP_URL,
           "ntfy_server": host_of(NTFY_PUBLIC_URL or NTFY_URL), "nimblist_server": host_of(NIMBLIST_URL), "version": VERSION}
    for name, (_, secret, _) in SETTINGS.items():
        v = setting(name, user.id)
        out[name] = secret_state(v, name in stored) if secret else v
    if not user.admin:
        out["ai_key"] = {"set": out["ai_key"]["set"] and may_use_claude(user), "source": "admin"}
    out["ntfy_people"] = people_topics(user.id)
    out["ai_model"] = out["ai_model"] or ai.DEFAULT_MODEL
    out["ai_live_model"] = out["ai_live_model"] or ai.LIVE_MODEL
    return out


def people_topics(user):
    """Cooks with a topic of their own, as this user (an id) has set them: {name in lower case: topic}."""
    try:
        rows = json.loads(setting("ntfy_people", user) or "{}")
        return {str(k): str(v) for k, v in rows.items() if KEY_RE.match(str(v))}
    except (AttributeError, ValueError):
        return {}


def save_people(rows, user):
    if not isinstance(rows, dict) or len(rows) > 20 or not all(
            isinstance(v, str) and (not v or KEY_RE.match(v)) and 0 < len(k.strip()) <= 40 for k, v in rows.items()):
        raise ApiError(400, "a topic is letters, digits, - and _")
    store_setting("ntfy_people", json.dumps({k.strip().lower(): v for k, v in rows.items() if v}), user)


def checked_setting(name, v, user):
    """A setting's value as it's stored. Raises if it can't be one, or isn't this user's to change."""
    if name not in SETTINGS or not isinstance(v, str) or len(v) > 500:
        raise ApiError(400, f"bad setting {name!r}"[:80])
    if name not in PERSONAL and not user.admin:
        raise ApiError(403, "Only an admin can change that.")
    v = v.strip()
    if name in ("ai_model", "ai_live_model") and v and v not in ai.MODELS:
        raise ApiError(400, "unknown model")
    if name == "ntfy_topic" and v and not KEY_RE.match(v):
        raise ApiError(400, "a topic is letters, digits, - and _")
    if re.search(r"[^\x21-\x7e]", v):
        raise ApiError(400, f"{name} has characters it can't contain")
    return v


def save_settings(user, body):
    if "ntfy_people" in body:
        save_people(body.pop("ntfy_people"), user)
    for name, given in body.items():
        store_setting(name, checked_setting(name, given, user), user)
    return public_settings(user)


# --- calling other servers ---------------------------------------------------------------------
class NoRedirects(urllib.request.HTTPRedirectHandler):
    """urllib would send the key on to wherever a redirect points, and turn a POST into a GET that does nothing."""
    def redirect_request(self, *args):
        return None


opener = urllib.request.build_opener(NoRedirects)


# --- phone alerts through ntfy -----------------------------------------------------------------
def push(user, title, message, click="", priority=4, topic="", actions=None):
    """Send an alert as a user (an id): with their token, and to their topic unless it's given."""
    topic, token = topic or setting("ntfy_topic", user), setting("ntfy_token", user)
    if not (NTFY_URL and topic):
        return False
    body = {"topic": topic, "title": title, "message": message or title, "priority": priority, "tags": ["fork_and_knife"]}
    if click:
        body["click"] = click
    if actions:
        body["actions"] = actions
    headers = {"Content-Type": JSON_TYPE}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(NTFY_URL, json.dumps(body).encode(), headers)
    with opener.open(req, timeout=8):
        return True


class Due(NamedTuple):
    key: str
    doc: str
    title: str
    body: str
    priority: int
    topic: str
    actions: list | None
    user: str


def topic_for(doc, alert, user):
    """Where a user (an id) has this alert sent. One cook's job goes to that cook's own topic, if they've been given one. The last call goes
    to everybody: by then somebody else should know."""
    shared = setting("ntfy_topic", user)
    name = (doc.get("names") or {}).get(str(alert.get("cook") or "")) if isinstance(doc.get("names"), dict) else ""
    if not name or alert.get("priority") == 5:
        return shared
    return people_topics(user).get(str(name).strip().lower(), "") or shared


def buttons(doc_id, alert):
    """What can be pressed on the notification. The page worked out what each does (withActs in cooking.js)."""
    token = alert.get("token")
    if not (APP_URL and isinstance(token, str) and KEY_RE.match(token)):
        return None
    out = [{"action": "http", "label": str(a["label"])[:30], "url": f"{APP_URL}/api/act/{doc_id}/{token}/{a['id']}", "method": "POST", "clear": True,
            "headers": {"Content-Type": JSON_TYPE}, "body": "{}"} for a in (alert.get("acts") or [])[:2] if KEY_RE.match(str(a["id"]))]
    return [*out, {"action": "view", "label": "Open", "url": f"{APP_URL}/#/m/{doc_id}/cook"}] if out else None


def due_from(alert, doc_id, doc, now, users):
    """What to push for an alert, to each topic it goes to: nothing if it isn't due. "keep" is one that still matters once
    cooking has finished (leftovers); "plan" is a reminder for a meal that isn't being cooked yet, and the rest are for one that is."""
    if not alert.get("keep") and bool(alert.get("plan")) == bool(doc.get("live")):
        return []
    at = float(alert["at"]) / 1000
    if not now - ALERT_WINDOW <= at <= now:
        return []
    priority = max(1, min(5, int(alert.get("priority", 4))))
    # Two people sharing a meal may have the same topic, or one may have given the other's: it goes to each topic once.
    topics = {}
    for user in users:
        topics.setdefault(topic_for(doc, alert, user), user)
    return [Due(f"{doc_id}|{alert['id']}|{round(at)}|{topic}", doc_id, str(alert["title"])[:200], str(alert.get("body", ""))[:1000], priority, topic,
                buttons(doc_id, alert), user) for topic, user in topics.items() if topic]


def due_alerts(now):
    """Alerts (written into meals by the page) that are due now and haven't been sent."""
    out = []
    with db() as c:
        rows = c.execute("SELECT id, body, owner FROM docs WHERE deleted IS NULL AND owner IS NOT NULL").fetchall()
        guests = c.execute("SELECT doc, user FROM shares ORDER BY at, user").fetchall()
        sent = {r["k"] for r in c.execute("SELECT k FROM sent")}
    for r in rows:
        d = json.loads(r["body"])
        if not isinstance(d.get("alerts"), list):
            continue
        for a in d["alerts"]:
            try:
                due = due_from(a, r["id"], d, now, [r["owner"], *(g["user"] for g in guests if g["doc"] == r["id"])])
            except (AttributeError, KeyError, TypeError, ValueError):
                continue
            out += [x for x in due if x.key not in sent]
    return out


def send_due(now):
    """Push what's due. One that fails is tried again next time, inside ALERT_WINDOW, and doesn't hold up the others."""
    for a in due_alerts(now):
        try:
            if push(a.user, a.title, a.body, f"{APP_URL}/#/m/{a.doc}/cook" if APP_URL else "", a.priority, a.topic, a.actions):
                with lock, db() as c:
                    c.execute("INSERT OR IGNORE INTO sent VALUES (?,?)", (a.key, now))
        except Exception as e:
            print(f"alerts: {type(e).__name__}: {e}", flush=True)


def filled(v, now):
    """What the page left for the time a button is pressed: "$now", and {"$more": [minutes so far, end, by]} for "+5 min"."""
    if v == "$now":
        return now
    if isinstance(v, list):
        return [filled(x, now) for x in v]
    if isinstance(v, dict):
        if set(v) == {"$more"}:
            so_far, end, by = (float(x) for x in v["$more"])
            return so_far + by + max(0.0, now - end)
        return {k: filled(x, now) for k, x in v.items()}
    return v


def do_act(doc_id, token, act, now=None):
    """Do what a notification's button says: once, while it's fresh, and exactly as the page worked it out. The next page to open
    notices that the alerts aren't its own and works them out again."""
    now = time.time() if now is None else now
    gone = ApiError(410, "That's been done already, or it's too old. Open Dinnertime to see.")
    with lock:
        cur = get_doc(doc_id)
        alerts = (cur or {}).get("doc", {}).get("alerts")
        if not cur or not cur["doc"].get("live") or not isinstance(alerts, list):
            raise gone
        try:
            a = next(a for a in alerts if isinstance(a, dict) and hmac.compare_digest(str(a.get("token")).encode(), token.encode()))
            b = next(b for b in a["acts"] if b["id"] == act)
            if not -60 <= now - a["at"] / 1000 <= ACT_WINDOW:
                raise gone
            ops = [{**op, "v": filled(op.get("v"), now / 60)} for op in b["ops"]]
            if not all(op["p"][:2] == ["live", "stages"] for op in ops):
                raise gone
            drop = set(b["drop"])
            keep = [x for x in alerts if isinstance(x, dict) and x["id"] not in drop and x is not a]
            new = [{**{k: v for k, v in x.items() if k != "in"}, "at": round(now * 1000 + x["in"]) if "in" in x else x["at"]} for x in b["then"]]
        except (StopIteration, KeyError, TypeError, ValueError):
            raise gone from None
        # what it was worked out from has changed, so that a page knows to look again
        post_ops(doc_id, [*ops, {"p": ["alerts"], "v": sorted(keep + new, key=lambda x: x["at"])}, {"p": ["alertsFor"], "v": "act"}])
    return {"ok": True}


def iso(minutes):
    return time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(minutes * 60))


def running_stages(doc):
    """The stages of a meal that have been started and not finished, and when each one ends."""
    stages = {s["id"]: (dish, s) for dish in (doc.get("dishes") or {}).values() for s in dish.get("stages", [])}
    out = []
    for sid, t in (doc["live"].get("stages") or {}).items():
        if sid in stages and "e" not in t:
            dish, s = stages[sid]
            length = (s.get("alt") or {}).get("min") if t.get("alt") else s.get("min")
            out.append({"dish": dish.get("name"), "stage": s.get("name"), "ends": iso(t["s"] + (length or 0) + t.get("ext", 0))})
    return out


def cooking_now(user, now=None):
    """What a user is cooking, or somebody who shares it with them, from what the page has written. Times are ISO; `next` is the next few alerts."""
    now = time.time() if now is None else now
    with db() as c:
        rows = c.execute("SELECT id, body FROM docs WHERE deleted IS NULL AND (owner=:me OR id IN (SELECT doc FROM shares WHERE user=:me))",
                         {"me": user.id}).fetchall()
    for r in rows:
        d = json.loads(r["body"])
        if not d.get("live"):
            continue
        running = running_stages(d)
        timers = [{"dish": "Timer", "stage": t["name"], "ends": iso(t["s"] + t["min"])} for t in (d["live"].get("timers") or {}).values()]
        coming = sorted((a for a in d.get("alerts") or [] if a.get("at", 0) / 1000 > now), key=lambda a: a["at"])[:5]
        return {"cooking": True, "meal": d.get("name"), "id": r["id"], "serving": iso((d.get("schedule") or {}).get("serve") or 0),
                "served": bool(d["live"].get("served")), "running": sorted(running + timers, key=lambda x: x["ends"]),
                "next": [{"at": iso(a["at"] / 60000), "title": a.get("title"), "say": a.get("say") or a.get("title")} for a in coming]}
    return {"cooking": False}


def alert_loop():
    while True:
        try:
            now = time.time()
            send_due(now)
            tidy(now)
            if backup():
                print("backup: made today's copy", flush=True)
        except Exception as e:  # keep the loop alive whatever happens
            print(f"alerts: {type(e).__name__}: {e}", flush=True)
        time.sleep(5)


# --- recipes from Nimblist ----------------------------------------------------------------------
# With the user's own token. Recipes are read, and things are added to a shopping list the cook picks, when they press the button. Nothing's ever changed or
# removed there. The page can't ask Nimblist itself: the key stays here, and the page's CSP allows no other site.
MAX_RECIPES = 5_000_000  # bytes


def nimblist(user, path, body=None):
    key = setting("nimblist_key", user.id)
    if not (NIMBLIST_URL and key):
        raise ApiError(409, "Nimblist isn't connected. Add an API token in Settings.")
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(f"{NIMBLIST_URL}/api/{path}", data, {"X-Api-Key": key, "Accept": JSON_TYPE, "User-Agent": "dinnertime",
                                                                     **({"Content-Type": JSON_TYPE} if data else {})})
    try:
        with opener.open(req, timeout=8 if body is None else 20) as r:
            data = r.read(MAX_RECIPES + 1)
        if len(data) > MAX_RECIPES:
            raise ValueError("too long")
        return json.loads(data)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise ApiError(502, "Nimblist didn't accept the API token. Make a new one and save it in Settings.") from None
        if e.code == 404:
            raise ApiError(404, "That isn't in Nimblist any more.") from None
        raise ApiError(502, f"Nimblist answered {e.code}. Try again in a moment.") from None
    except (OSError, ValueError):
        raise ApiError(502, "Nimblist can't be reached right now.") from None


def text(v, n):
    return v.strip()[:n] if isinstance(v, str) else ""


def recipe_summary(r):
    minutes = r.get("totalTimeMinutes")
    return {"id": text(r.get("id"), 64), "title": text(r.get("title"), 300), "yields": text(r.get("yields"), 100),
            "minutes": minutes if isinstance(minutes, int) and minutes > 0 else 0}


def list_recipes(user):
    data = nimblist(user, "recipes")
    rows = [recipe_summary(r) for r in data if isinstance(r, dict)] if isinstance(data, list) else []
    return [r for r in rows if KEY_RE.match(r["id"]) and r["title"]]


def get_recipe(user, recipe_id):
    r = nimblist(user, f"recipes/{check_id(recipe_id)}")
    if not isinstance(r, dict) or not text(r.get("title"), 300):
        raise ApiError(502, "Nimblist sent something that isn't a recipe.")
    lines = [text(i.get("text"), 300) for i in r.get("ingredients") or [] if isinstance(i, dict)]
    return {**recipe_summary(r), "id": recipe_id, "ingredients": [x for x in lines if x][:100], "instructions": text(r.get("instructions"), 12000),
            "about": text(r.get("description"), 2000),
            "url": f"{NIMBLIST_URL}/recipes/{recipe_id}"}


def shopping_lists(user):
    data = nimblist(user, "ShoppingLists")
    rows = [x for x in data if isinstance(x, dict) and not x.get("isTemplate")] if isinstance(data, list) else []
    return [{"id": text(x.get("id"), 64), "name": text(x.get("name"), 100)} for x in rows if KEY_RE.match(text(x.get("id"), 64)) and text(x.get("name"), 100)]


def shopping_items(rows):
    """What the page sent to add to a list, as Nimblist takes it. Anything without a name is left out."""
    if not isinstance(rows, list):
        return []
    return [{"name": text(x.get("name"), 200), **({"quantity": text(x.get("quantity"), 50)} if text(x.get("quantity"), 50) else {})}
            for x in rows if isinstance(x, dict) and text(x.get("name"), 200)]


def send_shopping(user, body):
    items = shopping_items(body.get("items"))
    if not items or len(items) > 100:
        raise ApiError(400, "Send between 1 and 100 things.")
    to, name = text(body.get("list"), 64), text(body.get("name"), 100)
    if to:
        check_id(to)
    elif name:
        made = nimblist(user, "ShoppingLists", {"name": name})
        to = text(made.get("id"), 64) if isinstance(made, dict) else ""
    if not to:
        raise ApiError(400, "Pick a list, or give a new one a name.")
    # Nimblist remembers the key, so sending it again after a lost answer adds nothing twice
    try:
        r = nimblist(user, "Items/bulk", {"shoppingListId": to, "items": items, "idempotencyKey": text(body.get("key"), 100) or uuid.uuid4().hex})
    except ApiError as e:
        raise ApiError(e.status, str(e), list=to) from None  # so that trying again uses this one, not another new list
    r = r if isinstance(r, dict) else {}
    return {"list": to, "added": r.get("createdCount") or 0, "merged": r.get("mergedCount") or 0, "url": f"{NIMBLIST_URL}/lists/{to}"}


# --- Claude ------------------------------------------------------------------------------------
def test_ai():
    """Ask each of the two models for next to nothing, so that a bad key or a missing model is found now and not mid-cook."""
    key = setting("ai_key")
    if not key:
        raise ApiError(409, "No Claude API key is set. Add one first.")
    models = [("Planning", setting("ai_model") or ai.DEFAULT_MODEL), ("Cooking", setting("ai_live_model") or ai.LIVE_MODEL)]

    def one(row):
        what, model = row
        try:
            _, usage = ai.check(key, model)
            return {"what": what, "model": model, "ok": True, "seconds": usage["seconds"]}
        except ai.AiError as e:
            return {"what": what, "model": model, "ok": False, "error": str(e)}
        except Exception as e:
            print(f"ai: {type(e).__name__}: {e}", flush=True)
            return {"what": what, "model": model, "ok": False, "error": "Something went wrong talking to Claude."}
    with ThreadPoolExecutor(2) as pool:
        return {"results": list(pool.map(one, models))}



# Requests can outlast a proxy's timeout, so they run as jobs the page waits on. A job's id can't be guessed, and it's kept in the meal, so
# whoever shares that can read the answer too.
jobs = {}
job_changed = threading.Condition(lock)
MAX_WAIT = 20  # seconds a page may wait for news of a job: less than any proxy's timeout


def update_job(job, **new):
    """Change a job and wake whoever's waiting for it. False if it's finished already, or been cancelled."""
    with job_changed:
        j = jobs.get(job)
        if j is None or j["state"] != "running":
            return False
        jobs[job] = {**j, **new, "v": j["v"] + 1, "at": time.time()}
        job_changed.notify_all()
        return True


def new_job():
    """The id of a job that's running from now on. Raises if there are enough already."""
    with lock:
        now = time.time()
        for j in [j for j, v in jobs.items() if now - v["at"] > 900]:
            del jobs[j]
        if sum(v["state"] == "running" for v in jobs.values()) >= 4:
            raise ApiError(429, "Claude is already working on a few requests. Try again in a moment.")
        job = uuid.uuid4().hex
        jobs[job] = {"state": "running", "v": 0, "text": "", "at": now}
    return job


def progress_of(job):
    """What a job calls with its reply so far: it passes that on now and then, and gives up if the job's been cancelled."""
    told = 0.0

    def progress(text):
        nonlocal told
        if jobs.get(job, {}).get("state") != "running":
            raise ai.AiError("Cancelled.")
        if text and time.monotonic() - told > 0.25:
            told = time.monotonic()
            update_job(job, text=text)
    return progress


def start_job(user, kind, body):
    if not may_use_claude(user):
        raise ApiError(403, "Claude isn't turned on for you. Ask an admin to do it in Settings.")
    key = setting("ai_key")
    if not key:
        raise ApiError(409, "No Claude API key is set. Add one in Settings.")
    if kind not in ai.TASKS:
        raise ApiError(404, "unknown AI task")
    live = kind == "progress" or body.get("live") is True
    model = (setting("ai_live_model") or ai.LIVE_MODEL) if live else (setting("ai_model") or ai.DEFAULT_MODEL)
    job = new_job()

    def run():
        try:
            result, usage = ai.TASKS[kind](key, model, body, pace=ai.COOKING if live else ai.PLANNING, progress=progress_of(job))
            update_job(job, state="done", result=result, usage=usage)
        except ai.AiError as e:
            update_job(job, state="error", error=str(e))
        except Exception as e:
            print(f"ai: {type(e).__name__}: {e}", flush=True)
            update_job(job, state="error", error="Something went wrong talking to Claude.")

    threading.Thread(target=run, daemon=True).start()
    return {"job": job}


def read_job(job, query):
    def news():
        j = jobs.get(job)
        return j is None or j["state"] != "running" or str(j["v"]) != query.get("seen", [""])[0]
    try:
        wait = min(MAX_WAIT, max(0.0, float(query.get("wait", ["0"])[0])))
    except ValueError:
        raise ApiError(400, "bad wait") from None
    with job_changed:
        job_changed.wait_for(news, timeout=wait)
        j = jobs.get(job)
    if j is None:
        raise ApiError(404, "no such request")
    return {k: v for k, v in j.items() if k != "at"}


# --- accounts ------------------------------------------------------------------------------------
def set_up(body):
    """Make the first account, an admin. What was here before there were accounts becomes theirs."""
    accounts.try_once(":setup")
    if not hmac.compare_digest(str(body.get("code")).strip().encode("utf-8", "replace"), SETUP_CODE.encode()):
        raise ApiError(403, "That isn't the setup code. It's in the server's log.")
    name, hashed = accounts.checked_name(body.get("name")), accounts.hash_password(body.get("password"))
    with lock, db() as c:
        if accounts.anybody(c):
            raise ApiError(409, "This server has been set up already. Sign in, or ask for an invitation.")
        user = accounts.add_user(c, name, hashed, admin=True, claude=True, first=True)
        c.execute("UPDATE docs SET owner=? WHERE owner IS NULL", (user.id,))
        for doc_id in OWN_DOCS:
            c.execute("UPDATE docs SET id=? WHERE id=?", (stored_id(user, doc_id), doc_id))
        for k in PERSONAL:
            c.execute("INSERT INTO user_settings SELECT ?, k, v FROM settings WHERE k=?", (user.id, k))
            c.execute("DELETE FROM settings WHERE k=?", (k,))
        token = accounts.start_session(c, user.id)
    accounts.worked(":setup")
    return user, token


def sign_in(body):
    name, password = body.get("name"), body.get("password")
    if not isinstance(name, str) or not isinstance(password, str) or len(name) > 200 or len(password) > accounts.MAX_PASSWORD:
        raise ApiError(400, "Enter your name and password.")
    name = " ".join(name.split())
    key = accounts.name_key(name)
    accounts.try_once(key)
    with db() as c:
        r = accounts.find_user(c, name)
    if not accounts.password_matches(password, r["pass"] if r else accounts.NOBODY) or not r:
        raise ApiError(403, "That name and password don't match.")
    accounts.worked(key)
    with lock, db() as c:
        return accounts.user_from(r), accounts.start_session(c, r["id"])


def look_at_link(body):
    with db() as c:
        r = accounts.invitation(c, body.get("token"))
        user = accounts.get_user(c, r["user"]) if r["user"] else None
    return {"name": user.name if user else None}


def join(body):
    """Use a link: make an account, or choose a new password for the one it's for."""
    look_at_link(body)  # before spending time on the password
    hashed = accounts.hash_password(body.get("password"))
    with lock, db() as c:
        r = accounts.invitation(c, body.get("token"))
        if r["user"]:
            user = accounts.get_user(c, r["user"])
            accounts.set_password(c, user.id, hashed)
        else:
            user = accounts.add_user(c, accounts.checked_name(body.get("name")), hashed, claude=bool(r["claude"]))
        c.execute("DELETE FROM invites WHERE k=?", (r["k"],))
        token = accounts.start_session(c, user.id)
    accounts.worked(accounts.name_key(user.name))
    return user, token


def change_password(user, body):
    key = accounts.name_key(user.name)
    accounts.try_once(key)
    with db() as c:
        stored = accounts.find_user(c, user.name)["pass"]
    old = body.get("old")
    if not isinstance(old, str) or len(old) > accounts.MAX_PASSWORD or not accounts.password_matches(old, stored):
        raise ApiError(403, "That isn't your password now.")
    hashed = accounts.hash_password(body.get("new"))
    accounts.worked(key)
    with lock, db() as c:
        accounts.set_password(c, user.id, hashed)
        return user, accounts.start_session(c, user.id)


def set_feed(user, on):
    """A key that can read what's being cooked and nothing else, for a dashboard. Only its hash is kept."""
    key = accounts.new_token() if on else None
    with lock, db() as c:
        c.execute("UPDATE users SET feed=? WHERE id=?", (accounts.digest(key) if key else None, user.id))
    return {"key": key}


def people(user):
    with db() as c:
        return [{"id": u.id, "name": u.name} for u in accounts.everyone(c) if u.id != user.id]


def all_users():
    with db() as c:
        links = c.execute("SELECT i.id, i.expires, i.claude, u.name FROM invites i LEFT JOIN users u ON u.id = i.user WHERE i.expires > ? ORDER BY i.expires",
                          (time.time(),)).fetchall()
        return {"users": [u.public() for u in accounts.everyone(c)],
                "links": [{"id": r["id"], "expires": r["expires"], "claude": bool(r["claude"]), "name": r["name"]} for r in links]}


def the_user(c, user_id):
    found = accounts.get_user(c, user_id)
    if not found:
        raise ApiError(404, "There's nobody like that here.")
    return found


def make_link(user_id=None, claude=False):
    with lock, db() as c:
        if user_id:
            the_user(c, user_id)
        return {"token": accounts.invite(c, user_id, claude)}


def only_admin(user):
    if not user.admin:
        raise ApiError(403, "Only an admin can do that.")


def change_user(admin, user_id, body):
    if not body or not all(k in ("admin", "claude") and isinstance(v, bool) for k, v in body.items()):
        raise ApiError(400, "bad request")
    if user_id == admin.id:  # so there's always an admin
        raise ApiError(409, "You can't change this for yourself. Ask another admin.")
    with lock, db() as c:
        the_user(c, user_id)
        c.execute("UPDATE users SET admin=COALESCE(?, admin), claude=COALESCE(?, claude) WHERE id=?", (body.get("admin"), body.get("claude"), user_id))
    return all_users()


def drop_user(admin, user_id):
    if user_id == admin.id:
        raise ApiError(409, "You can't remove yourself. Ask another admin.")
    with lock, db() as c:
        found = the_user(c, user_id)
        for r in c.execute("SELECT body FROM docs WHERE owner=? AND deleted IS NULL", (user_id,)):
            if json.loads(r["body"]).get("live"):
                raise ApiError(409, f"{found.name} is cooking. Wait until they've finished.")
        accounts.remove_user(c, user_id)
    return all_users()


def reset_link(name):
    """For whoever runs the server, when nobody can sign in: `python app.py reset <name>`."""
    init()
    with lock, db() as c:
        r = accounts.find_user(c, name)
        if not r:
            sys.exit(f"There's nobody called {name!r}. Accounts: {', '.join(u.name for u in accounts.everyone(c)) or 'none yet'}")
        print(f"Choose a new password at: {APP_URL or f'http://localhost:{PORT}'}/#/join/{accounts.invite(c, r['id'])}")


# --- HTTP --------------------------------------------------------------------------------------
def test_ntfy(user, who):
    """Send a test alert to everybody's topic, or to one cook's own."""
    topic = people_topics(user.id).get(who.lower(), "") if who else ""
    if who and not topic:
        raise ApiError(409, f"{who} has no topic of their own yet.")
    try:
        ok = push(user.id, f"Dinnertime test{' for ' + who if who else ''}", "Phone alerts are working.", APP_URL, topic=topic)
    except Exception as e:
        raise ApiError(502, f"ntfy didn't accept it: {e}") from None
    if not ok:
        raise ApiError(409, "Set a topic first.")
    return {"ok": True}


CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
       "connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; "
       "frame-ancestors 'none'")


def host_of(value):
    """The host name in a Host header or an origin, without the port; "" if it can't be read."""
    try:
        return (urlparse(value if "://" in value else "//" + value).hostname or "").rstrip(".")
    except ValueError:
        return ""


def known_hosts():
    return {"localhost", "127.0.0.1", "::1", host_of(APP_URL), *(h.strip().lower() for h in ALLOWED_HOSTS.split(","))} - {""}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60

    def check_caller(self):
        host = self.headers.get("Host") or ""
        if host_of(host) not in known_hosts():
            raise ApiError(421, "This isn't an address Dinnertime is known by. Add it to ALLOWED_HOSTS.")
        origin = self.headers.get("Origin")
        if origin is None or self.command in ("GET", "HEAD"):
            return
        # A proxy may pass on its own Host, so the app's public address is as good as a match.
        if urlparse(origin).netloc.lower() != host.lower() and (not APP_URL or host_of(origin) != host_of(APP_URL)):
            raise ApiError(403, "That came from another site.")

    def log_message(self, fmt, *args):
        pass  # deliberately silent: the default prints every request to stderr

    def cookie(self):
        """The session's token, from the Cookie header."""
        for part in (self.headers.get("Cookie") or "").split(";"):
            name, _, value = part.strip().partition("=")
            if name == COOKIE:
                return value
        return ""

    def cookie_header(self, token):
        """Keep a session's token in the browser, or forget it if it's "". The server decides when it's too old."""
        # Secure whenever this came over HTTPS; the address may also be used without it at home, where a Secure cookie would be refused.
        proxied = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower() == "https"
        public = APP_URL.startswith("https://") and host_of(self.headers.get("Host") or "") == host_of(APP_URL)
        secure = "; Secure" if proxied or public else ""
        return {"Set-Cookie": f"{COOKIE}={token}; Path=/; Max-Age={400 * 86400 if token else 0}; HttpOnly; SameSite=Strict{secure}"}

    def who(self):
        """The user who's signed in, or None."""
        with db() as c:
            return accounts.session_user(c, self.cookie())

    def signed_in(self):
        """The user who's signed in. The page says who it thinks that is: edits one person made offline mustn't be sent as somebody else's,
        who has signed in on the same phone since."""
        user = self.who()
        if user is None or self.headers.get("X-Dinnertime-User", user.id) != user.id:
            raise ApiError(401, "Sign in first.", signin=True)
        return user

    def let_in(self, user_and_token):
        """Answer with the user, and a cookie that keeps them signed in."""
        user, token = user_and_token
        return self.send(200, {"user": user.public()}, headers=self.cookie_header(token))

    def send(self, status, body=b"", ctype=JSON_TYPE, headers=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Cache-Control", "no-cache" if ctype != JSON_TYPE else "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def body(self):
        # Requiring JSON makes a cross-site page's request need a CORS preflight, which never passes.
        if self.headers.get_content_type() != JSON_TYPE:
            raise ApiError(415, "send application/json")
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            self.close_connection = True
            raise ApiError(413, "That's too much to send at once.")
        try:
            data = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            raise ApiError(400, "bad JSON") from None
        if not isinstance(data, dict):
            raise ApiError(400, "send a JSON object")
        return data

    def static(self, path):
        rel = unquote(path).lstrip("/") or "index.html"
        f = (SITE / rel).resolve()
        if not f.is_relative_to(SITE) or not f.is_file():
            raise ApiError(404, "not found")
        data = f.read_bytes()
        ctype = {".js": "text/javascript", ".json": "application/manifest+json"}.get(
            f.suffix, mimetypes.guess_type(f.name)[0] or "application/octet-stream")
        if ctype.startswith("text/"):
            ctype += "; charset=utf-8"
        self.send(200, data, ctype)

    def page(self, method, path):
        """Anything that isn't the API."""
        if method != "GET":
            raise ApiError(405, "method not allowed")
        if path == "/health":
            return self.send(200, b"ok\n", "text/plain")
        if path == "/version.txt":
            return self.send(200, (VERSION + "\n").encode(), "text/plain; charset=utf-8")
        return self.static(path)

    def route(self):
        self.check_caller()
        url = urlparse(self.path)
        parts = [unquote(p) for p in url.path.strip("/").split("/")]
        m = "GET" if self.command == "HEAD" else self.command
        if parts[0] != "api":
            return self.page(m, url.path)
        what = (m, parts[1:])
        if self.open_api(what) is not NotImplemented:
            return None
        user = self.signed_in()
        for answer in (self.account_api, self.admin_api, self.meals_api, self.settings_api, self.others_api):
            if answer(what, user, url.query) is not NotImplemented:
                return None
        raise ApiError(404, "not found")

    # Each of these answers the requests it knows, and returns NotImplemented for the rest.
    def open_api(self, what):
        """What can be asked without an account."""
        match what:
            case ("GET", ["me"]):
                user = self.who()
                with db() as c:
                    setup = not accounts.anybody(c)
                return self.send(200, {"user": user and user.public(), "setup": setup})
            case ("POST", ["setup"]):
                return self.let_in(set_up(self.body()))
            case ("POST", ["login"]):
                return self.let_in(sign_in(self.body()))
            case ("POST", ["invite"]):
                return self.send(200, look_at_link(self.body()))
            case ("POST", ["join"]):
                return self.let_in(join(self.body()))
            case ("POST", ["act", doc_id, token, act]):  # pressed in the ntfy app, which isn't signed in: the token is what allows it
                self.body()
                return self.send(200, do_act(check_id(doc_id), check_id(token), check_id(act)))
            case ("GET", ["now"]):
                scheme, _, key = (self.headers.get("Authorization") or "").partition(" ")
                with db() as c:
                    user = accounts.feed_user(c, key.strip()) if scheme.lower() == "bearer" else None
                return self.send(200, cooking_now(user or self.signed_in()))
        return NotImplemented

    def account_api(self, what, user, _query):
        match what:
            case ("POST", ["logout"]):
                others, mine = self.body().get("others") is True, accounts.digest(self.cookie())
                with lock, db() as c:
                    c.execute(f"DELETE FROM sessions WHERE user=? AND k{'!=' if others else '='}?", (user.id, mine))
                return self.send(200, {"ok": True}, headers=None if others else self.cookie_header(""))
            case ("POST", ["me", "password"]):
                return self.let_in(change_password(user, self.body()))
            case ("POST", ["me", "feed"]):
                return self.send(200, set_feed(user, self.body().get("on") is True))
            case ("GET", ["people"]):
                return self.send(200, people(user))
        return NotImplemented

    def admin_api(self, what, user, _query):
        """Accounts, for an admin."""
        if what[1][0] not in ("users", "invites"):
            return NotImplemented
        only_admin(user)
        match what:
            case ("GET", ["users"]):
                return self.send(200, all_users())
            case ("POST", ["users"]):
                return self.send(200, make_link(claude=self.body().get("claude") is True))
            case ("POST", ["users", user_id]):
                return self.send(200, change_user(user, user_id, self.body()))
            case ("POST", ["users", user_id, "reset"]):
                self.body()
                return self.send(200, make_link(user_id))
            case ("DELETE", ["users", user_id]):
                return self.send(200, drop_user(user, user_id))
            case ("DELETE", ["invites", link]):
                with lock, db() as c:
                    c.execute("DELETE FROM invites WHERE id=?", (link,))
                return self.send(200, all_users())
        return NotImplemented

    def meals_api(self, what, user, query):
        match what:
            case ("GET", ["docs"]):
                return self.send(200, list_docs(user))
            case ("GET", ["docs", doc_id]):
                return self.send(200, read_doc(user, doc_id, query))
            case ("POST", ["docs", doc_id, "ops"]):
                return self.send(200, edit_doc(user, doc_id, self.body().get("ops")))
            case ("DELETE", ["docs", doc_id]):
                delete_doc(user, doc_id)
                return self.send(200, {"ok": True})
            case ("GET", ["docs", doc_id, "shares"]):
                return self.send(200, shares(user, doc_id))
            case ("POST", ["docs", doc_id, "shares"]):
                return self.send(200, share(user, doc_id, self.body().get("user")))
            case ("DELETE", ["docs", doc_id, "shares", who]):
                return self.send(200, unshare(user, doc_id, who))
            case ("GET", ["deleted"]):
                return self.send(200, list_docs(user, deleted=True))
            case ("POST", ["deleted", doc_id]):
                self.body()
                return self.send(200, restore_doc(user, check_id(doc_id)))
        return NotImplemented

    def settings_api(self, what, user, _query):
        match what:
            case ("GET", ["settings"]):
                return self.send(200, public_settings(user))
            case ("POST", ["settings"]):
                return self.send(200, save_settings(user, self.body()))
            case ("POST", ["settings", "test-ntfy"]):
                return self.send(200, test_ntfy(user, text(self.body().get("who"), 40)))
            case ("POST", ["settings", "test-ai"]):
                only_admin(user)
                self.body()
                return self.send(200, test_ai())
        return NotImplemented

    def others_api(self, what, user, query):
        """Nimblist and Claude."""
        match what:
            case ("GET", ["lists"]):
                return self.send(200, shopping_lists(user))
            case ("POST", ["lists"]):
                return self.send(200, send_shopping(user, self.body()))
            case ("GET", ["recipes"]):
                return self.send(200, list_recipes(user))
            case ("GET", ["recipes", recipe_id]):
                return self.send(200, get_recipe(user, recipe_id))
            case ("POST", ["ai", kind]):
                return self.send(200, start_job(user, kind, self.body()))
            case ("GET", ["ai", "jobs", job]):
                return self.send(200, read_job(job, parse_qs(query)))
            case ("DELETE", ["ai", "jobs", job]):
                update_job(job, state="error", error="Cancelled.")
                return self.send(200, {"ok": True})
        return NotImplemented

    def handle_method(self):
        try:
            self.route()
        except ApiError as e:
            # the request body may be unread; don't reuse the connection
            self.close_connection = True
            self.send(e.status, {"error": str(e), **e.more}, headers={"Connection": "close"})
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except Exception as e:
            print(f"{self.command} {self.path}: {type(e).__name__}: {e}", flush=True)
            self.close_connection = True
            self.send(500, {"error": "server error"}, headers={"Connection": "close"})

    do_GET = do_HEAD = do_POST = do_DELETE = handle_method


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # phones drop idle connections all the time; that isn't worth a traceback
        if not isinstance(sys.exc_info()[1], ConnectionError):
            super().handle_error(request, client_address)


def main():
    if sys.argv[1:2] == ["reset"]:
        reset_link(" ".join(sys.argv[2:]))
        return
    init()
    with db() as c:
        if not accounts.anybody(c):
            print(f"No accounts yet. Open {APP_URL or f'http://localhost:{PORT}'} and make the first one with the setup code: {SETUP_CODE}", flush=True)
    threading.Thread(target=alert_loop, daemon=True).start()
    print(f"dinnertime {VERSION} on :{PORT}", flush=True)
    Server(("", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
