"""Accounts: who gets in, who sees what, and what happens to a server from before there were any."""
import json
import sqlite3
import threading
import time
import urllib.request
from http.server import ThreadingHTTPServer

import pytest
from conftest import MEAL, PASSWORD, call, cookies, enter, first, ops, sign_up

import accounts
import ai
import app


@pytest.fixture
def empty(tmp_path, monkeypatch):
    """A server from before there were accounts, with a meal, a kitchen and settings, that nobody has set up."""
    monkeypatch.setattr(app, "DB", str(tmp_path / "old.db"))
    monkeypatch.setattr(accounts, "SCRYPT", (2, 8, 1))
    accounts.tries.clear()
    cookies.clear()
    with sqlite3.connect(app.DB) as c:
        c.execute("CREATE TABLE docs (id TEXT PRIMARY KEY, rev INTEGER, updated REAL, body TEXT, deleted REAL)")
        c.execute("CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT)")
        c.execute("INSERT INTO docs VALUES ('m1', 7, 1, ?, NULL)", (json.dumps(MEAL),))
        c.execute("INSERT INTO docs VALUES ('my-kitchen', 3, 1, ?, NULL)", (json.dumps({"kind": "kitchen", "cooks": 2}),))
        c.executemany("INSERT INTO settings VALUES (?,?)", [("ai_key", "sk-old"), ("nimblist_key", "nbl_old"), ("ntfy_topic", "dinner")])
    app.init()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    cookies.clear()
    srv.shutdown()
    srv.server_close()


def ids(server, who, path="docs"):
    return [m["id"] for m in call(f"{server}/api/{path}", who=who)[1]]


def test_nothing_is_answered_without_an_account(server):
    ops(server, "m1", {"p": [], "v": MEAL})
    asked = [("GET", x) for x in ("docs", "docs/m1", "docs/m1/shares", "deleted", "settings", "now", "people", "users", "recipes", "recipes/x", "lists",
                                  "ai/jobs/x", "nope")]
    asked += [("DELETE", x) for x in ("docs/m1", "docs/m1/shares/x", "users/x", "invites/x", "ai/jobs/x")]
    asked += [("POST", x) for x in ("docs/m1/ops", "docs/m1/shares", "deleted/m1", "settings", "settings/test-ntfy", "settings/test-ai", "lists", "ai/plan",
                                    "users", "users/x", "users/x/reset", "logout", "me/password", "me/feed")]
    for cookie in ("", f"{app.COOKIE}=nope", f"{app.COOKIE}="):
        for method, path in asked:
            status, body = call(f"{server}/api/{path}", {} if method == "POST" else None, method=method, headers={"Cookie": cookie})
            assert (status, body.get("signin")) == (401, True), (method, path)
        assert call(f"{server}/api/me", headers={"Cookie": cookie})[1] == {"user": None, "setup": False}
    assert call(f"{server}/api/docs/m1")[1]["doc"] == MEAL


def test_the_first_account_needs_the_code_and_gets_what_was_here(empty, monkeypatch):
    monkeypatch.setenv("NTFY_TOKEN", "tk_env")
    assert call(f"{empty}/api/me")[1] == {"user": None, "setup": True}
    assert call(f"{empty}/api/docs/m1")[0] == 401
    body = {"name": "Tom", "password": PASSWORD}
    for code in ("", "nope", None, 3):
        assert call(f"{empty}/api/setup", {**body, "code": code})[0] == 403
    assert call(f"{empty}/api/setup", {**body, "code": app.SETUP_CODE, "password": "short"})[0] == 400
    user = enter(empty, "Tom", "setup", {**body, "code": app.SETUP_CODE})
    assert user == {"id": user["id"], "name": "Tom", "admin": True, "claude": True, "first": True, "feed": False}
    assert call(f"{empty}/api/setup", {**body, "name": "Eve", "code": app.SETUP_CODE})[0] == 409
    assert call(f"{empty}/api/docs/m1?rev=7", who="Tom")[1]["unchanged"]
    d = call(f"{empty}/api/docs/my-kitchen", who="Tom")[1]
    assert (d["id"], d["rev"], d["doc"]["cooks"]) == ("my-kitchen", 3, 2)
    assert (app.setting("ai_key"), app.setting("nimblist_key", user["id"]), app.setting("ntfy_topic", user["id"])) == ("sk-old", "nbl_old", "dinner")
    # what's in the server's environment for one person is only for the first
    assert app.setting("ntfy_token", user["id"]) == "tk_env"
    cookies[""] = cookies["Tom"]
    sam = sign_up(empty, "Sam")
    s = call(f"{empty}/api/settings", who="Sam")[1]
    assert (s["ntfy_topic"], s["ntfy_token"]["set"], s["nimblist_key"]["set"], s["ai_key"]["set"]) == ("", False, False, False)
    assert app.setting("ntfy_token", sam["id"]) == ""


def test_signing_in_and_out(server):
    status, body = call(f"{server}/api/login", {"name": "tom", "password": "wrong password"}, headers={"Cookie": ""})
    unknown = call(f"{server}/api/login", {"name": "nobody", "password": "wrong password"}, headers={"Cookie": ""})
    assert unknown == (status, body)
    assert status == 403
    assert enter(server, "phone", "login", {"name": " TOM ", "password": PASSWORD})["name"] == "Tom"
    enter(server, "laptop", "login", {"name": "Tom", "password": PASSWORD})
    assert call(f"{server}/api/logout", {}, who="phone")[0] == 200
    assert [call(f"{server}/api/docs", who=x)[0] for x in ("phone", "laptop", "")] == [401, 200, 200]
    enter(server, "phone", "login", {"name": "Tom", "password": PASSWORD})
    assert call(f"{server}/api/logout", {"others": True}, who="phone")[0] == 200
    assert [call(f"{server}/api/docs", who=x)[0] for x in ("phone", "laptop", "")] == [200, 401, 401]
    for bad in ({}, {"name": 3, "password": PASSWORD}, {"name": "Tom"}, {"name": "Tom", "password": "x" * 1000}):
        assert call(f"{server}/api/login", bad)[0] == 400


def test_the_cookie_is_kept_from_scripts_and_other_sites(server, monkeypatch):
    def cookie(headers):
        body = json.dumps({"name": "Tom", "password": PASSWORD}).encode()
        req = urllib.request.Request(f"{server}/api/login", body, {"Content-Type": "application/json", **headers})
        with urllib.request.urlopen(req) as r:
            return r.headers["Set-Cookie"]
    plain = cookie({})
    assert "HttpOnly" in plain
    assert "SameSite=Strict" in plain
    assert "Secure" not in plain             # http://192.168.x.x at home: a browser would throw a Secure one away
    assert "Secure" in cookie({"X-Forwarded-Proto": "https"})
    monkeypatch.setattr(app, "APP_URL", "https://dinner.example.com")
    assert "Secure" in cookie({"Host": "dinner.example.com"})
    assert "Secure" not in cookie({})
    # nothing that could be used to sign in is in the database
    token = plain.split("=", 1)[1].split(";")[0]
    with app.db() as c:
        dump = "\n".join(c.iterdump())
    assert token not in dump
    assert PASSWORD not in dump


def test_guessing_a_password_is_slow_work(server):
    wrong = {"name": "Tom", "password": "wrong password"}
    assert [call(f"{server}/api/login", wrong)[0] for _ in range(accounts.TRIES)] == [403] * accounts.TRIES
    assert call(f"{server}/api/login", {"name": "ＴＯＭ", "password": PASSWORD})[0] == 429       # however it's written
    assert call(f"{server}/api/docs")[0] == 200                                                # who's signed in stays signed in
    token = call(f"{server}/api/users/{first().id}/reset", {})[1]["token"]
    enter(server, "Tom", "join", {"token": token, "password": "a new password"})
    assert enter(server, "Tom", "login", {"name": "Tom", "password": "a new password"})
    now = time.time()
    for _ in range(accounts.TRIES):
        accounts.try_once("x", now)
    with pytest.raises(accounts.ApiError):
        accounts.try_once("x", now + 60)
    accounts.try_once("x", now + accounts.TRY_WINDOW + 1)
    for k in range(3000):
        accounts.try_once(f"made up {k}", now)
    assert len(accounts.tries) <= 1001


def test_passwords_are_hashed_properly():
    stored = accounts.hash_password(PASSWORD)            # with the real cost, unlike the other tests
    assert stored.startswith("scrypt$32768$8$3$")
    assert accounts.password_matches(PASSWORD, stored)
    assert not accounts.password_matches(PASSWORD + "x", stored)
    assert stored != accounts.hash_password(PASSWORD)
    assert not accounts.password_matches(PASSWORD, accounts.NOBODY)
    for bad in ("short", "x" * 201, None, 3, "\ud800" * 12):
        with pytest.raises(accounts.ApiError):
            accounts.hash_password(bad)


def test_a_session_ends_when_it_isnt_used(server):
    now = time.time()
    token = cookies[""].partition("=")[2]
    with app.db() as c:
        assert accounts.session_user(c, token, now + accounts.STAY_SIGNED_IN - 60).name == "Tom"     # and that keeps it going
        assert accounts.session_user(c, token, now + accounts.STAY_SIGNED_IN + 60).name == "Tom"
        assert accounts.session_user(c, token, now + 3 * accounts.STAY_SIGNED_IN) is None
    app.tidy(now + 3 * accounts.STAY_SIGNED_IN)
    assert call(f"{server}/api/docs")[0] == 401


def test_an_invitation_works_once_and_not_for_long(server):
    token = call(f"{server}/api/users", {"claude": True})[1]["token"]
    assert call(f"{server}/api/invite", {"token": token}, headers={"Cookie": ""}) == (200, {"name": None})
    # a name that's taken doesn't use it up
    assert call(f"{server}/api/join", {"token": token, "name": "TOM", "password": PASSWORD})[0] == 409
    for name in ("", "   ", "x" * 41, "a\nb\u0000", 3):
        assert call(f"{server}/api/join", {"token": token, "name": name, "password": PASSWORD})[0] == 400, name
    sam = enter(server, "Sam", "join", {"token": token, "name": "  Sam  Smith ", "password": PASSWORD})
    assert (sam["name"], sam["admin"], sam["claude"], sam["first"]) == ("Sam Smith", False, True, False)
    assert call(f"{server}/api/join", {"token": token, "name": "Eve", "password": PASSWORD})[0] == 410
    for bad in ("nope", None, 3, ""):
        assert call(f"{server}/api/join", {"token": bad, "name": "Eve", "password": PASSWORD})[0] == 410
    # one that's taken back, and one that's too old
    gone = call(f"{server}/api/users", {})[1]["token"]
    links = call(f"{server}/api/users")[1]["links"]
    assert [x["name"] for x in links] == [None]
    assert gone not in json.dumps(links)
    assert call(f"{server}/api/invites/{links[0]['id']}", method="DELETE")[1]["links"] == []
    assert call(f"{server}/api/invite", {"token": gone})[0] == 410
    old = call(f"{server}/api/users", {})[1]["token"]
    with app.db() as c:
        c.execute("UPDATE invites SET expires=?", (time.time() - 1,))
    assert call(f"{server}/api/invite", {"token": old})[0] == 410


def test_a_new_password_signs_out_every_other_device(server):
    enter(server, "laptop", "login", {"name": "Tom", "password": PASSWORD})
    assert call(f"{server}/api/me/password", {"old": "wrong password", "new": "a new password"})[0] == 403
    assert call(f"{server}/api/me/password", {"old": PASSWORD, "new": "short"})[0] == 400
    assert call(f"{server}/api/docs")[0] == 200
    assert call(f"{server}/api/me/password", {"old": PASSWORD, "new": "a new password"})[0] == 200
    assert [call(f"{server}/api/docs", who=x)[0] for x in ("", "laptop")] == [401, 401]          # this device has a new cookie
    assert call(f"{server}/api/login", {"name": "Tom", "password": PASSWORD})[0] == 403
    assert call(f"{server}/api/login", {"name": "Tom", "password": "a new password"})[0] == 200


def test_everybody_has_their_own_meals_kitchen_and_settings(server):
    sign_up(server, "Sam")
    ops(server, "m1", {"p": [], "v": MEAL})
    for who, cooks in (("", 1), ("Sam", 2)):
        assert ops(server, "my-kitchen", {"p": [], "v": {"kind": "kitchen", "cooks": cooks}}, who=who)[1]["rev"] == 1
    assert [call(f"{server}/api/docs/my-kitchen", who=x)[1]["doc"]["cooks"] for x in ("", "Sam")] == [1, 2]
    assert (ids(server, ""), ids(server, "Sam")) == (["m1"], [])
    # somebody else's meal is the same as none at all, whatever's tried
    assert call(f"{server}/api/docs/m1", who="Sam")[1] == {"id": "m1", "missing": True}
    assert ops(server, "m1", {"p": ["name"], "v": "Mine"}, who="Sam")[0] == 404
    assert ops(server, "m1", {"p": [], "v": {**MEAL, "name": "Mine"}}, who="Sam")[0] == 404
    assert call(f"{server}/api/docs/m1/shares", who="Sam")[0] == 404
    assert call(f"{server}/api/docs/m1/shares", {"user": first().id}, who="Sam")[0] == 404
    call(f"{server}/api/docs/m1", method="DELETE", who="Sam")
    assert call(f"{server}/api/docs/m1")[1]["doc"]["name"] == "Test"
    # nor once it's been deleted
    call(f"{server}/api/docs/m1", method="DELETE")
    assert ids(server, "Sam", "deleted") == []
    assert call(f"{server}/api/deleted/m1", {}, who="Sam")[0] == 404
    assert ops(server, "m1", {"p": [], "v": MEAL}, who="Sam")[0] == 404
    assert call(f"{server}/api/docs/my-kitchen~{first().id}", who="Sam")[0] == 400
    call(f"{server}/api/settings", {"ntfy_topic": "dinner", "nimblist_key": "nbl_tom", "ntfy_people": {"Sam": "s"}})
    s = call(f"{server}/api/settings", who="Sam")[1]
    assert (s["ntfy_topic"], s["nimblist_key"]["set"], s["ntfy_people"]) == ("", False, {})


def test_a_shared_meal_is_edited_together(server):
    sam, _ = sign_up(server, "Sam"), sign_up(server, "Alex")
    ops(server, "m1", {"p": [], "v": MEAL})
    assert [p["name"] for p in call(f"{server}/api/people")[1]] == ["Sam", "Alex"]
    status, s = call(f"{server}/api/docs/m1/shares", {"user": sam["id"]})
    assert (status, s["owner"]["name"], [p["name"] for p in s["with"]]) == (200, "Tom", ["Sam"])
    assert call(f"{server}/api/docs/m1/shares", who="Sam")[1] == s
    row = call(f"{server}/api/docs", who="Sam")[1][0]
    assert (row["id"], row["by"], call(f"{server}/api/docs")[1][0].get("by"), call(f"{server}/api/docs")[1][0]["shared"]) == ("m1", "Tom", None, True)
    assert ops(server, "m1", {"p": ["name"], "v": "Ours"}, who="Sam")[1]["doc"]["name"] == "Ours"
    assert call(f"{server}/api/docs/m1")[1]["doc"]["name"] == "Ours"
    assert first().id == call(f"{server}/api/docs/m1/shares")[1]["owner"]["id"]           # an edit doesn't take it over
    # what a guest can't do
    assert call(f"{server}/api/docs/m1", method="DELETE", who="Sam")[0] == 403
    with app.db() as c:
        alex = accounts.find_user(c, "alex")["id"]
    assert call(f"{server}/api/docs/m1/shares", {"user": alex}, who="Sam")[0] == 403
    assert call(f"{server}/api/docs/m1/shares/{alex}", method="DELETE", who="Sam")[0] == 403
    assert call(f"{server}/api/docs/m1", who="Alex")[1]["missing"]
    # deleted, it's gone for both, and comes back for both
    call(f"{server}/api/docs/m1", method="DELETE")
    assert ids(server, "Sam") == []
    assert ops(server, "m1", {"p": [], "v": MEAL}, who="Sam")[0] == 404
    call(f"{server}/api/deleted/m1", {})
    assert ids(server, "Sam") == ["m1"]
    # leaving, and being left out
    assert call(f"{server}/api/docs/m1/shares/{sam['id']}", method="DELETE", who="Sam")[0] == 200
    assert ids(server, "Sam") == []
    call(f"{server}/api/docs/m1/shares", {"user": sam["id"]})
    call(f"{server}/api/docs/m1/shares/{sam['id']}", method="DELETE")
    assert ops(server, "m1", {"p": ["name"], "v": "x"}, who="Sam")[0] == 404
    for bad in ("nope", None, 3, first().id):
        assert call(f"{server}/api/docs/m1/shares", {"user": bad})[0] == 404
    ops(server, "my-kitchen", {"p": [], "v": {"kind": "kitchen"}})
    assert call(f"{server}/api/docs/my-kitchen/shares", {"user": sam["id"]})[0] == 404


def test_edits_made_as_one_person_arent_sent_as_another(server):
    sam = sign_up(server, "Sam")
    mine = {"X-Dinnertime-User": first().id}
    assert call(f"{server}/api/docs", headers=mine)[0] == 200
    status, body = call(f"{server}/api/docs/m9/ops", {"ops": [{"p": [], "v": MEAL}]}, headers=mine, who="Sam")
    assert (status, body["signin"]) == (401, True)
    assert ids(server, "Sam") == []
    assert call(f"{server}/api/me", headers=mine, who="Sam")[1]["user"]["id"] == sam["id"]        # which is how the page finds out


def test_alerts_go_to_everybody_a_meal_is_shared_with(server, stub):
    sam, alex = sign_up(server, "Sam"), sign_up(server, "Alex")
    call(f"{server}/api/settings", {"ntfy_topic": "tom", "ntfy_token": "tk_tom", "ntfy_people": {"Sam": "sam"}})
    call(f"{server}/api/settings", {"ntfy_topic": "sam", "ntfy_token": "tk_sam"}, who="Sam")
    now = time.time()
    alerts = [{"id": "a", "at": (now - 5) * 1000, "title": "Anyone's"}, {"id": "b", "at": (now - 5) * 1000, "title": "Sam's", "cook": 2}]
    ops(server, "m1", {"p": [], "v": {**MEAL, "names": {"2": "Sam"}, "live": {"stages": {}}, "alerts": alerts}})
    for who in (sam, alex):
        call(f"{server}/api/docs/m1/shares", {"user": who["id"]})
    stub.seen.clear()
    app.send_due(now)
    app.send_due(now)
    # Sam's topic is both Sam's own and the one Tom gave them: once is enough. Alex has none.
    assert [(b["title"], b["topic"], h["Authorization"]) for _, h, b in stub.seen] == [
        ("Anyone's", "tom", "Bearer tk_tom"), ("Anyone's", "sam", "Bearer tk_sam"), ("Sam's", "sam", "Bearer tk_tom")]
    # nobody else's phone hears about it
    call(f"{server}/api/docs/m1/shares/{sam['id']}", method="DELETE")
    ops(server, "m1", {"p": ["alerts"], "v": [{"id": "c", "at": (now - 4) * 1000, "title": "Later"}]})
    assert [d.topic for d in app.due_alerts(now)] == ["tom"]


def test_only_an_admin_looks_after_accounts_and_the_servers_settings(server, stub):
    sam = sign_up(server, "Sam")
    for path, body, method in (("users", None, "GET"), ("users", {}, "POST"), (f"users/{sam['id']}", {"admin": True}, "POST"),
                               (f"users/{first().id}/reset", {}, "POST"),
                               (f"users/{first().id}", None, "DELETE"), ("invites/x", None, "DELETE"), ("settings", {"ai_key": "sk-sam"}, "POST"),
                               ("settings", {"ai_model": ai.DEFAULT_MODEL}, "POST"), ("settings/test-ai", {}, "POST")):
        assert call(f"{server}/api/{path}", body, method=method, who="Sam")[0] == 403, (method, path)
    # Claude costs the admin money, so it's off until it's turned on
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    assert call(f"{server}/api/settings", who="Sam")[1]["ai_key"] == {"set": False, "source": "admin"}
    assert call(f"{server}/api/ai/plan", {"question": "?"}, who="Sam")[0] == 403
    assert stub.seen == []
    users = call(f"{server}/api/users/{sam['id']}", {"claude": True})[1]["users"]
    assert [(u["name"], u["claude"]) for u in users] == [("Tom", True), ("Sam", True)]
    assert call(f"{server}/api/settings", who="Sam")[1]["ai_key"]["set"]
    assert call(f"{server}/api/ai/plan", {"question": "?", "meal": "x"}, who="Sam")[0] == 200
    # there's always an admin
    assert call(f"{server}/api/users/{first().id}", {"admin": False})[0] == 409
    assert call(f"{server}/api/users/{first().id}", method="DELETE")[0] == 409
    for bad in ({}, {"first": True}, {"admin": 1}, {"name": "x"}):
        assert call(f"{server}/api/users/{sam['id']}", bad)[0] == 400
    assert call(f"{server}/api/users/nope", {"admin": True})[0] == 404
    assert call(f"{server}/api/users/nope/reset", {})[0] == 404


def test_removing_somebody_leaves_what_they_shared(server):
    sam = sign_up(server, "Sam")
    ops(server, "alone", {"p": [], "v": MEAL}, who="Sam")
    ops(server, "ours", {"p": [], "v": {**MEAL, "live": {"stages": {}}}}, who="Sam")
    ops(server, "mine", {"p": [], "v": MEAL})
    call(f"{server}/api/docs/ours/shares", {"user": first().id}, who="Sam")
    call(f"{server}/api/docs/mine/shares", {"user": sam["id"]})
    assert "cooking" in call(f"{server}/api/users/{sam['id']}", method="DELETE")[1]["error"]
    ops(server, "ours", {"p": ["live"], "v": None}, who="Sam")
    assert [u["name"] for u in call(f"{server}/api/users/{sam['id']}", method="DELETE")[1]["users"]] == ["Tom"]
    assert call(f"{server}/api/docs", who="Sam")[0] == 401
    assert sorted(ids(server, "")) == ["mine", "ours"]
    s = call(f"{server}/api/docs/ours/shares")[1]
    assert (s["owner"]["name"], s["with"]) == ("Tom", [])
    with app.db() as c:
        assert sam["id"] not in "\n".join(c.iterdump())


def test_a_dashboard_key_reads_whats_cooking_and_nothing_else(server):
    sign_up(server, "Sam")
    ops(server, "m1", {"p": [], "v": {**MEAL, "live": {"stages": {}}}})
    key = call(f"{server}/api/me/feed", {"on": True})[1]["key"]
    feed = {"Cookie": "", "Authorization": f"Bearer {key}"}
    assert call(f"{server}/api/now", headers=feed)[1]["meal"] == "Test"
    assert call(f"{server}/api/now", who="Sam")[1] == {"cooking": False}
    assert call(f"{server}/api/docs", headers=feed)[0] == 401
    for wrong in ("Bearer nope", "Bearer ", "", f"Basic {key}"):
        assert call(f"{server}/api/now", headers={"Cookie": "", "Authorization": wrong})[0] == 401
    call(f"{server}/api/me/feed", {"on": False})
    assert call(f"{server}/api/now", headers=feed)[0] == 401


def test_a_link_from_the_command_line_when_nobody_can_sign_in(server, capsys, monkeypatch):
    monkeypatch.setattr(app, "APP_URL", "https://dinner.example.com")
    app.reset_link("tom")
    url = capsys.readouterr().out.split()[-1]
    assert url.startswith("https://dinner.example.com/#/join/")
    token = url.rpartition("/")[2]
    assert call(f"{server}/api/invite", {"token": token})[1] == {"name": "Tom"}
    assert enter(server, "Tom", "join", {"token": token, "password": "a new password"})["name"] == "Tom"
    with pytest.raises(SystemExit, match="Accounts: Tom"):
        app.reset_link("nobody")
