"""Who can use this server: accounts, signing in, invitations, and who a meal is shared with. Standard library only.

Every function that takes `c` works on that open connection to the database, so that app.py decides what's one transaction.
Tokens (sessions, invitations, dashboard keys) are random, and only their hashes are stored: a copy of the database can't be used to
sign in. Passwords are hashed with scrypt, away from any lock, since that takes a moment on purpose.
"""
import base64
import hashlib
import hmac
import secrets
import threading
import time
import unicodedata
from typing import NamedTuple

STAY_SIGNED_IN = 90 * 86400  # since it was last used
INVITE_LASTS = 7 * 86400
RESET_LASTS = 86400
TRIES, TRY_WINDOW = 10, 15 * 60  # wrong passwords for one name before it has to wait
SCRYPT = (2**15, 8, 3)  # n, r, p: 32 MB, and about a tenth of a second
MIN_PASSWORD, MAX_PASSWORD = 10, 200

SCHEMA = """
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, pass TEXT NOT NULL,
        admin INTEGER NOT NULL DEFAULT 0, claude INTEGER NOT NULL DEFAULT 0, first INTEGER NOT NULL DEFAULT 0, created REAL, feed TEXT);
    CREATE TABLE IF NOT EXISTS sessions (k TEXT PRIMARY KEY, user TEXT NOT NULL, seen REAL);
    CREATE TABLE IF NOT EXISTS invites (k TEXT PRIMARY KEY, id TEXT NOT NULL, user TEXT, claude INTEGER NOT NULL DEFAULT 0, expires REAL);
    CREATE TABLE IF NOT EXISTS shares (doc TEXT, user TEXT, at REAL, PRIMARY KEY (doc, user));
    CREATE TABLE IF NOT EXISTS user_settings (user TEXT, k TEXT, v TEXT, PRIMARY KEY (user, k));
"""


class ApiError(Exception):
    """An answer to the page that isn't a success."""
    def __init__(self, status, message, **more):
        super().__init__(message)
        self.status = status
        self.more = more


class User(NamedTuple):
    id: str
    name: str
    admin: bool
    claude: bool  # may use the server's Claude key
    first: bool  # made when the server was set up: the one the settings in its environment are for
    feed: bool = False  # has a dashboard key

    def public(self):
        return {"id": self.id, "name": self.name, "admin": self.admin, "claude": self.claude or self.admin, "first": self.first, "feed": self.feed}


def user_from(row):
    return row and User(row["id"], row["name"], bool(row["admin"]), bool(row["claude"]), bool(row["first"]), bool(row["feed"]))


# --- passwords and tokens ------------------------------------------------------------------------
hashing = threading.BoundedSemaphore(2)  # each takes 32 MB, so a flood of sign-ins mustn't run all at once


def scrypt(password, salt, n, r, p):
    with hashing:
        return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=2**26, dklen=32)


def hash_password(password):
    if not isinstance(password, str) or not MIN_PASSWORD <= len(password) <= MAX_PASSWORD:
        raise ApiError(400, f"Use a password of at least {MIN_PASSWORD} characters.")
    try:
        password.encode()
    except UnicodeEncodeError:
        raise ApiError(400, "That password has characters it can't contain.") from None
    salt = secrets.token_bytes(16)
    return "$".join(["scrypt", *map(str, SCRYPT), *(base64.b64encode(x).decode() for x in (salt, scrypt(password, salt, *SCRYPT)))])


def password_matches(password, stored):
    _, n, r, p, salt, want = stored.split("$")
    try:
        got = scrypt(password, base64.b64decode(salt), int(n), int(r), int(p))
    except UnicodeEncodeError:
        return False
    return hmac.compare_digest(got, base64.b64decode(want))


NOBODY = "scrypt$32768$8$3$AAAAAAAAAAAAAAAAAAAAAA==$" + "A" * 43 + "="  # so that an unknown name takes as long as a wrong password


def new_token():
    return secrets.token_urlsafe(32)


def digest(token):
    return hashlib.sha256(token.encode("utf-8", "replace")).hexdigest()


tries = {}  # what's being signed in to -> when it was tried lately
tries_lock = threading.Lock()


def try_once(key, now=None):
    """Count an attempt before it's checked, so that many at once can't slip through. Raises if there have been too many."""
    now = time.time() if now is None else now
    with tries_lock:
        if len(tries) > 1000:  # names somebody is making up
            for k in [k for k, v in tries.items() if now - v[-1] > TRY_WINDOW] or list(tries)[:500]:
                del tries[k]
        recent = [t for t in tries.get(key, ()) if now - t < TRY_WINDOW]
        if len(recent) >= TRIES:
            raise ApiError(429, "Too many tries. Wait a quarter of an hour, or ask the admin for a new link.")
        tries[key] = [*recent, now]


def worked(key):
    with tries_lock:
        tries.pop(key, None)


# --- people --------------------------------------------------------------------------------------
def name_key(name):
    """What makes two names the same: case, and different ways of writing the same letter, don't count."""
    return unicodedata.normalize("NFKC", name).casefold()


def checked_name(name):
    name = " ".join(name.split()) if isinstance(name, str) else ""
    if not 0 < len(name) <= 40 or not name.isprintable():
        raise ApiError(400, "Use a name of up to 40 characters.")
    return name


def anybody(c):
    """Whether the server has been set up."""
    return c.execute("SELECT 1 FROM users LIMIT 1").fetchone() is not None


def get_user(c, user_id):
    return user_from(c.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone())


def find_user(c, name):
    return c.execute("SELECT * FROM users WHERE key=?", (name_key(name),)).fetchone()


def add_user(c, name, hashed, admin=False, claude=False, first=False):
    if find_user(c, name):
        raise ApiError(409, "Somebody here has that name already. Choose another.")
    user = User(secrets.token_hex(8), name, admin, claude, first)
    c.execute("INSERT INTO users (id, name, key, pass, admin, claude, first, created) VALUES (?,?,?,?,?,?,?,?)",
              (user.id, name, name_key(name), hashed, admin, claude, first, time.time()))
    return user


def everyone(c):
    return [user_from(r) for r in c.execute("SELECT * FROM users ORDER BY created, name")]


def set_password(c, user_id, hashed):
    """A new password signs out every device: that's often why it was changed."""
    c.execute("UPDATE users SET pass=? WHERE id=?", (hashed, user_id))
    c.execute("DELETE FROM sessions WHERE user=?", (user_id,))


def remove_user(c, user_id):
    """Take away an account and what's only theirs. A meal they'd shared goes to whoever has been in it longest."""
    for r in c.execute("SELECT id FROM docs WHERE owner=? AND deleted IS NULL", (user_id,)).fetchall():
        heir = c.execute("SELECT user FROM shares WHERE doc=? ORDER BY at, user LIMIT 1", (r["id"],)).fetchone()
        if heir:
            c.execute("UPDATE docs SET owner=? WHERE id=?", (heir["user"], r["id"]))
            c.execute("DELETE FROM shares WHERE doc=? AND user=?", (r["id"], heir["user"]))
    c.execute("DELETE FROM shares WHERE user=? OR doc IN (SELECT id FROM docs WHERE owner=?)", (user_id, user_id))
    c.execute("DELETE FROM docs WHERE owner=?", (user_id,))
    for table in ("sessions", "invites", "user_settings"):
        c.execute(f"DELETE FROM {table} WHERE user=?", (user_id,))
    c.execute("DELETE FROM users WHERE id=?", (user_id,))


# --- signed-in devices ---------------------------------------------------------------------------
def start_session(c, user_id):
    token = new_token()
    c.execute("INSERT INTO sessions VALUES (?,?,?)", (digest(token), user_id, time.time()))
    return token


def session_user(c, token, now=None):
    """Whose session this is, or None. Being used keeps it going, noted once an hour at most."""
    now = time.time() if now is None else now
    r = c.execute("SELECT s.k, s.seen, u.* FROM sessions s JOIN users u ON u.id = s.user WHERE s.k=?", (digest(token),)).fetchone() if token else None
    if r is None or now - r["seen"] > STAY_SIGNED_IN:
        return None
    if now - r["seen"] > 3600:
        c.execute("UPDATE sessions SET seen=? WHERE k=?", (now, r["k"]))
    return user_from(r)


def feed_user(c, token):
    """Whose dashboard key this is, or None."""
    return user_from(c.execute("SELECT * FROM users WHERE feed=?", (digest(token),)).fetchone()) if token else None


# --- invitations, and links to choose a new password -----------------------------------------------
def invite(c, user_id=None, claude=False):
    """A link's token that works once: to make an account, or with `user_id` to choose that one a new password."""
    token = new_token()
    if user_id:
        c.execute("DELETE FROM invites WHERE user=?", (user_id,))
    c.execute("INSERT INTO invites VALUES (?,?,?,?,?)",
              (digest(token), secrets.token_hex(6), user_id, claude, time.time() + (RESET_LASTS if user_id else INVITE_LASTS)))
    return token


def invitation(c, token, now=None):
    r = c.execute("SELECT * FROM invites WHERE k=?", (digest(token),)).fetchone() if isinstance(token, str) else None
    if r is None or r["expires"] < (time.time() if now is None else now):
        raise ApiError(410, "This link has been used already, or it's too old. Ask for a new one.")
    return r


def tidy(c, now):
    c.execute("DELETE FROM sessions WHERE seen < ?", (now - STAY_SIGNED_IN,))
    c.execute("DELETE FROM invites WHERE expires < ?", (now,))
    c.execute("DELETE FROM shares WHERE doc NOT IN (SELECT id FROM docs)")
