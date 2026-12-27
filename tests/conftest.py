"""What the server's tests share: a server with a first user signed in, a stand-in for the other servers it calls, and ways to ask it things."""
import json
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import accounts
import app

MEAL = {"kind": "meal", "name": "Test", "serveAt": "2026-12-25T14:00", "dishes": {"a": {"id": "a", "name": "A"}}, "live": None}


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setattr(app, "DB", str(tmp_path / "t.db"))
    for name, _, _ in app.SETTINGS.values():
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(accounts, "SCRYPT", (2, 8, 1))  # quick
    accounts.tries.clear()
    app.jobs.clear()
    app.init()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_port}"
    cookies[""] = ""
    sign_up(url, "Tom")
    cookies[""] = cookies["Tom"]  # who `call` is, unless it's told
    yield url
    cookies.clear()
    srv.shutdown()
    srv.server_close()


@pytest.fixture
def stub(monkeypatch):
    """A stand-in HTTP server: records requests, answers with `reply` (status, content type, bytes).
    With `hold` set, it sends the first half and waits for that event before the rest."""
    class Stub(BaseHTTPRequestHandler):
        seen = []
        reply = (200, "application/json", b"{}")
        hold = None

        def log_message(self, *a):
            pass

        def do_GET(self):
            Stub.seen.append((self.path, dict(self.headers), None))
            status, ctype, data = Stub.reply
            self.send_response(status)
            if status == 302:
                self.send_header("Location", Stub.url + "/elsewhere")
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            Stub.seen.append((self.path, dict(self.headers), body))
            status, ctype, data = Stub.reply
            self.send_response(status)
            if status == 302:
                self.send_header("Location", Stub.url + "/elsewhere")
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            half = data.index(b"event: content_block_stop") if Stub.hold else 0
            self.wfile.write(data[:half])
            self.wfile.flush()
            if Stub.hold:
                Stub.hold.wait(10)
            self.wfile.write(data[half:])

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Stub)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    Stub.url = f"http://127.0.0.1:{srv.server_port}"
    monkeypatch.setattr(app, "NTFY_URL", Stub.url + "/")
    monkeypatch.setattr(app, "NIMBLIST_URL", Stub.url)
    monkeypatch.setenv("ANTHROPIC_BASE_URL", Stub.url)
    yield Stub
    srv.shutdown()
    srv.server_close()


cookies = {}  # name -> Cookie header of somebody who's signed in; "" for the one who is by default


def call(url, body=None, method=None, ctype="application/json", headers=None, who=""):
    data = None if body is None else json.dumps(body).encode()
    sent = {**({"Content-Type": ctype} if data is not None else {}), "Cookie": cookies.get(who, ""), **(headers or {})}
    req = urllib.request.Request(url, data, sent, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def ops(server, doc, *items, who=""):
    return call(f"{server}/api/docs/{doc}/ops", {"ops": list(items)}, who=who)


PASSWORD = "correct horse"


def enter(url, name, path, body):
    """Sign in one way or another, and keep the cookie under `name`."""
    req = urllib.request.Request(f"{url}/api/{path}", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        cookies[name] = r.headers["Set-Cookie"].partition(";")[0]
        return json.loads(r.read())["user"]


def sign_up(url, name, claude=False):
    """The first account, or one made with an invitation from it."""
    if not cookies[""]:
        return enter(url, name, "setup", {"name": name, "password": PASSWORD, "code": app.SETUP_CODE})
    token = call(f"{url}/api/users", {"claude": claude})[1]["token"]
    return enter(url, name, "join", {"token": token, "name": name, "password": PASSWORD})


def first():
    with app.db() as c:
        return accounts.everyone(c)[0]
