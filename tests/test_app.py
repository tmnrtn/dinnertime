"""The server: storage, settings, alerts, and what's sent to Claude (against stand-ins, never the real APIs)."""
import base64
import json
import sqlite3
import threading
import time
import urllib.request

import pytest
from conftest import MEAL, call, first, ops

import ai
import app


def test_edits_from_two_devices_both_survive(server):
    assert ops(server, "m1", {"p": [], "v": MEAL})[1]["rev"] == 1
    ops(server, "m1", {"p": ["dishes", "b"], "v": {"id": "b", "name": "B"}})
    _, d = ops(server, "m1", {"p": ["dishes", "a", "name"], "v": "A2"})
    assert d["rev"] == 3
    assert {x["name"] for x in d["doc"]["dishes"].values()} == {"A2", "B"}
    assert call(f"{server}/api/docs/m1?rev=3")[1] == {"id": "m1", "rev": 3, "unchanged": True}
    assert call(f"{server}/api/docs/m1?rev=2")[1]["doc"]["name"] == "Test"
    assert [m["dishes"] for m in call(f"{server}/api/docs")[1]] == [2]


def test_ops_on_things_that_have_gone_are_ignored(server):
    ops(server, "m1", {"p": [], "v": MEAL})
    status, d = ops(server, "m1", {"p": ["dishes", "zz", "name"], "v": "x"}, {"p": ["live", "stages", "s"], "v": {}},
                    {"p": ["dishes", "zz"], "del": True})
    assert status == 200
    assert d["doc"] == MEAL


def test_bad_requests(server):
    assert ops(server, "nope", {"p": ["name"], "v": "x"})[0] == 404
    ops(server, "m1", {"p": [], "v": MEAL})
    for bad in ({"p": ["__proto__", "x"], "v": 1}, {"p": "name", "v": 1}, {"p": [1], "v": 1}, {"p": [], "v": 3}, "x"):
        assert ops(server, "m1", bad)[0] == 400
    assert call(f"{server}/api/docs/m1/ops", {"ops": []})[0] == 400
    assert call(f"{server}/api/docs/b%20d")[0] == 400
    assert call(f"{server}/api/settings", {"ai_key": "x"}, ctype="text/plain")[0] == 415
    assert call(f"{server}/api/nope")[0] == 404
    assert ops(server, "m1", {"p": ["name"], "v": "x" * 1_100_000})[0] == 413


def test_only_known_hosts_are_answered(server, monkeypatch):
    monkeypatch.setattr(app, "APP_URL", "https://dinner.example.com")
    monkeypatch.setattr(app, "ALLOWED_HOSTS", "192.168.0.9, kitchen.lan")
    for host in ("evil.example", "evil.example:80", "dinner.example.com.evil.example", "localhost.evil.example", "", "["):
        for path in ("/", "/api/docs", "/api/settings", "/version.txt"):
            assert call(server + path, headers={"Host": host})[0] == 421, (host, path)
    for host in ("dinner.example.com", "DINNER.example.com:443", "192.168.0.9:8102", "kitchen.lan", "localhost:1", "127.0.0.1", "[::1]:8102"):
        assert call(f"{server}/api/docs", headers={"Host": host}) == (200, []), host


def test_changes_from_another_site_are_refused(server, monkeypatch):
    monkeypatch.setattr(app, "APP_URL", "https://dinner.example.com")
    own = server.removeprefix("http://")
    ops(server, "m1", {"p": [], "v": MEAL})
    body = {"ops": [{"p": ["name"], "v": "x"}]}
    for origin in ("https://evil.example", "http://localhost:1", "null", "https://dinner.example.com.evil.example"):
        assert call(f"{server}/api/docs/m1/ops", body, headers={"Origin": origin})[0] == 403, origin
        assert call(f"{server}/api/docs/m1", method="DELETE", headers={"Origin": origin})[0] == 403, origin
    assert call(f"{server}/api/docs/m1")[1]["doc"]["name"] == "Test"
    for origin in (f"http://{own}", "https://dinner.example.com"):
        assert call(f"{server}/api/docs/m1/ops", body, headers={"Origin": origin})[0] == 200, origin


def test_delete_and_missing(server):
    ops(server, "m1", {"p": [], "v": MEAL})
    call(f"{server}/api/docs/m1", method="DELETE")
    assert call(f"{server}/api/docs/m1")[1] == {"id": "m1", "missing": True}


def test_static_files_stay_inside_the_site(server):
    with urllib.request.urlopen(server + "/") as r:
        assert "script-src 'self'" in r.headers["Content-Security-Policy"]
        assert b"Dinnertime" in r.read()
    for path in ("/../app.py", "/%2e%2e/app.py", "/..%2fapp.py", "/nope"):
        assert call(server + path)[0] == 404


def test_secrets_are_never_returned(server, monkeypatch):
    _, s = call(f"{server}/api/settings", {"ai_key": "sk-test-secret", "ntfy_token": "tk_secret", "ntfy_topic": "dinner"})
    assert s["ai_key"] == {"set": True, "source": "app"}
    assert s["ntfy_topic"] == "dinner"
    assert "secret" not in json.dumps(call(f"{server}/api/settings")[1])
    assert app.setting("ai_key") == "sk-test-secret"
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-from-env")
    assert call(f"{server}/api/settings", {"ai_key": ""})[1]["ai_key"] == {"set": True, "source": "server"}
    for bad in ({"ai_model": "gpt"}, {"nope": "x"}, {"ai_key": 3}, {"ntfy_topic": "a/b"}, {"ai_key": "a\r\nb"}):
        assert call(f"{server}/api/settings", bad)[0] == 400


def test_alerts_are_pushed_once_and_only_when_due(server, stub):
    call(f"{server}/api/settings", {"ntfy_topic": "dinner", "ntfy_token": "tk_x"})
    now = time.time()
    alerts = [{"id": "due", "at": (now - 5) * 1000, "title": "Turkey: Roast"}, {"id": "old", "at": (now - 900) * 1000, "title": "Old"},
              {"id": "later", "at": (now + 60) * 1000, "title": "Later"}, {"bad": 1}]
    ops(server, "m1", {"p": [], "v": {**MEAL, "live": {"stages": {}}, "alerts": alerts}})
    ops(server, "m2", {"p": [], "v": {**MEAL, "alerts": alerts}})   # not cooking
    due = app.due_alerts(now)
    assert [d[1:3] for d in due] == [("m1", "Turkey: Roast")]
    assert app.push(first().id, due[0].title, due[0].body, priority=due[0].priority)
    _, headers, body = stub.seen.pop()
    assert body["topic"] == "dinner"
    assert headers["Authorization"] == "Bearer tk_x"
    with app.db() as c:
        c.execute("INSERT INTO sent VALUES (?,?)", (due[0][0], now))
    assert app.due_alerts(now) == []


def test_one_alert_failing_doesnt_hold_up_the_rest(server, monkeypatch):
    call(f"{server}/api/settings", {"ntfy_topic": "dinner"})
    now = time.time()
    alerts = [{"id": x, "at": (now - 5) * 1000, "title": x} for x in ("bad", "good")]
    ops(server, "m1", {"p": [], "v": {**MEAL, "live": {"stages": {}}, "alerts": alerts}})
    tried = []

    def push(_user, title, *_):
        tried.append(title)
        if title == "bad":
            raise OSError("ntfy said no")
        return True
    monkeypatch.setattr(app, "push", push)
    app.send_due(now)
    app.send_due(now)
    assert tried == ["bad", "good", "bad"]     # the one that failed is tried again, the other isn't sent twice


def test_ntfy_isnt_followed_somewhere_else(server, stub):
    call(f"{server}/api/settings", {"ntfy_topic": "dinner", "ntfy_token": "tk_secret"})
    stub.reply = (302, "text/plain", b"")
    status, body = call(f"{server}/api/settings/test-ntfy", {})
    assert status == 502
    assert "302" in body["error"]
    assert [path for path, _, _ in stub.seen] == ["/"]


def test_starting_a_document_doesnt_replace_one(server):
    new = [{"p": [], "v": {"kind": "library", "dishes": {}}, "new": True}, {"p": ["dishes", "a"], "v": 1}]
    ops(server, "mine", *new)
    ops(server, "mine", new[0], {"p": ["dishes", "b"], "v": 2})
    assert app.get_doc("mine")["doc"]["dishes"] == {"a": 1, "b": 2}


def test_a_chased_alert_is_louder_and_the_leftovers_outlast_the_cooking(server, stub):
    call(f"{server}/api/settings", {"ntfy_topic": "dinner"})
    now = time.time()
    at = (now - 5) * 1000
    alerts = [{"id": "a", "at": at, "title": "Start"}, {"id": "b", "at": at, "title": "Still waiting", "priority": 5},
              {"id": "c", "at": at, "title": "Odd", "priority": 99},
              {"id": "left", "at": at, "title": "Leftovers", "keep": True}, "junk"]
    ops(server, "m1", {"p": [], "v": {**MEAL, "live": {"stages": {}}, "alerts": alerts}})
    assert [d[4] for d in app.due_alerts(now)] == [4, 5, 5, 4]
    for a in app.due_alerts(now):
        app.push(a.user, a.title, a.body, priority=a.priority)
    assert [b["priority"] for _, _, b in stub.seen[-4:]] == [4, 5, 5, 4]
    ops(server, "m1", {"p": ["live"], "v": None})
    assert [d[2] for d in app.due_alerts(now)] == ["Leftovers"]


def message(text, stop="end_turn"):
    events = [
        {"type": "message_start", "message": {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
                                              "content": [], "stop_reason": None, "stop_sequence": None,
                                              "usage": {"input_tokens": 1, "output_tokens": 1}}},
        {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
        {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text}},
        {"type": "content_block_stop", "index": 0},
        {"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 5}},
        {"type": "message_stop"},
    ]
    return 200, "text/event-stream", "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()


def ask(server, kind, body):
    status, r = call(f"{server}/api/ai/{kind}", body)
    if status != 200:
        return status, r
    for _ in range(100):
        j = call(f"{server}/api/ai/jobs/{r['job']}")[1]
        if j["state"] != "running":
            return status, j
        time.sleep(0.05)
    raise AssertionError("the job never finished")


def test_claude_needs_a_key(server):
    assert call(f"{server}/api/ai/dish", {"dish": "x", "kitchen": "y"})[0] == 409


def test_claude_dish(server, stub):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    dish = {"name": "Pie", "ready_before": 0, "stages": [], "comment": "ok"}
    stub.reply = message(json.dumps(dish))
    stub.seen.clear()
    j = ask(server, "dish", {"dish": "Fish pie", "kitchen": "Oven"})[1]
    assert (j["state"], j["result"]) == ("done", dish)
    assert j["usage"]["model"] == "claude-opus-5-5"
    assert j["usage"]["output"] == 5
    path, headers, body = stub.seen[0]
    assert path.startswith("/v1/messages")
    assert "sk-test" in str(headers)
    assert body["model"] == "claude-opus-5-5"
    assert body["fallbacks"] == "default"
    assert body["output_config"]["format"]["schema"] == ai.DISH_SCHEMA
    assert body["output_config"]["effort"] == "medium"
    assert "Fish pie" in body["messages"][-1]["content"]
    assert "word for word" in body["messages"][-1]["content"]
    assert ask(server, "nope", {})[0] == 404


def test_claude_plan_keeps_the_conversation(server, stub):
    call(f"{server}/api/settings", {"ai_key": "sk-test", "ai_model": "claude-haiku-5-5"})
    stub.reply = message(json.dumps({"reply": "Yes", "changes": []}))
    stub.seen.clear()
    history = [{"role": "assistant", "text": "stray"}, {"role": "user", "text": "Q1"}, {"role": "assistant", "text": "A1"}, {"role": "system", "text": "x"}]
    assert ask(server, "plan", {"meal": "M", "question": "Q2", "history": history})[1]["result"]["reply"] == "Yes"
    body = stub.seen[0][2]
    assert [m["role"] for m in body["messages"]] == ["user", "assistant", "user"]
    assert "fallbacks" not in body


def test_a_question_can_have_a_photo_and_a_meal_all_its_recipes(server, stub):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = message(json.dumps({"reply": "Yes", "changes": []}))
    stub.seen.clear()
    meal = "Recipe for Pie\n" + "x" * 200_000
    assert ask(server, "plan", {"meal": meal, "question": "Has it split?", "images": [{"type": "image/jpeg", "data": JPEG}]})[1]["state"] == "done"
    photo, words = stub.seen[0][2]["messages"][-1]["content"]
    assert photo["source"]["data"] == JPEG
    assert meal in words["text"]
    assert "Has it split?" in words["text"]
    assert "Never judge from a photo that meat" in stub.seen[0][2]["system"]
    assert "isn't a photo" in ask(server, "plan", {"meal": "M", "question": "Q", "images": [3]})[1]["error"]


@pytest.mark.parametrize("reply, says", [
    ((401, "application/json", b'{"type":"error","error":{"type":"authentication_error","message":"bad"}}'), "rejected the API key"),
    ((400, "application/json", b'{"type":"error","error":{"type":"invalid_request_error","message":"credit balance is too low"}}'), "credit balance"),
    (message("", stop="refusal"), "declined"),
    (message("{", stop="max_tokens"), "too long"),
    (message("not json"), "couldn't be read"),
])
def test_claude_errors_are_explained(server, stub, reply, says):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = reply
    j = ask(server, "dish", {"dish": "Pie", "kitchen": "Oven"})[1]
    assert j["state"] == "error"
    assert says in j["error"]


def test_while_cooking_the_quick_model_answers(server, stub):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    assert call(f"{server}/api/settings")[1]["ai_live_model"] == ai.LIVE_MODEL
    stub.reply = message(json.dumps({"reply": "Yes", "changes": []}))
    stub.seen.clear()
    ask(server, "plan", {"meal": "M", "question": "Q"})
    ask(server, "plan", {"meal": "M", "question": "Q", "live": True})
    call(f"{server}/api/settings", {"ai_live_model": "claude-sonnet-5-5"})
    ask(server, "plan", {"meal": "M", "question": "Q", "live": True})
    sent = [b for _, _, b in stub.seen]
    assert [b["model"] for b in sent] == ["claude-opus-5-5", "claude-haiku-5-5", "claude-sonnet-5-5"]
    assert sent[1]["output_config"]["effort"] == "low"
    assert sent[1]["max_tokens"] < sent[0]["max_tokens"]
    assert call(f"{server}/api/settings", {"ai_live_model": "gpt"})[0] == 400


def test_the_reply_can_be_read_as_its_written(server, stub):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = message('{"reply": "Cut the \\"bread sauce\\"", "changes": []}')
    stub.hold = threading.Event()
    job = f"{server}/api/ai/jobs/" + call(f"{server}/api/ai/plan", {"meal": "M", "question": "Q"})[1]["job"]
    j = call(f"{job}?seen=0&wait=10")[1]
    assert (j["state"], j["text"]) == ("running", 'Cut the "bread sauce"')
    started = time.monotonic()
    assert call(f"{job}?seen={j['v']}&wait=0.3")[1]["state"] == "running"
    assert time.monotonic() - started >= 0.3
    stub.hold.set()
    j = call(f"{job}?seen={j['v']}&wait=10")[1]
    assert (j["state"], j["result"]["reply"]) == ("done", 'Cut the "bread sauce"')
    assert call(f"{job}?seen=0&wait=x")[0] == 400


def test_a_request_can_be_cancelled(server, stub):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = message(json.dumps({"reply": "Yes", "changes": []}))
    stub.hold = threading.Event()
    job = f"{server}/api/ai/jobs/" + call(f"{server}/api/ai/plan", {"meal": "M", "question": "Q"})[1]["job"]
    assert call(job, method="DELETE")[0] == 200
    stub.hold.set()
    time.sleep(0.3)
    j = call(job)[1]
    assert (j["state"], j["error"]) == ("error", "Cancelled.")


def test_a_slow_answer_fails_clearly(server, stub, monkeypatch):
    monkeypatch.setitem(ai.COOKING, "limit", 0)
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = message(json.dumps({"reply": "Yes", "changes": []}))
    assert "took too long" in ask(server, "plan", {"meal": "M", "question": "Q", "live": True})[1]["error"]


JPEG = base64.b64encode(b"\xff\xd8\xff\xe0 a small picture").decode()


def test_photos_of_a_packet_reach_claude(server, stub):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = message(json.dumps({"name": "Pie", "ready_before": 0, "stages": [], "comment": "ok"}))
    stub.seen.clear()
    photo = {"type": "image/jpeg", "data": JPEG}
    assert ask(server, "dish", {"kitchen": "Oven", "dish": "", "images": [photo, photo]})[1]["state"] == "done"
    content = stub.seen[0][2]["messages"][-1]["content"]
    assert [c["type"] for c in content] == ["image", "image", "text"]
    assert content[0]["source"] == {"type": "base64", "media_type": "image/jpeg", "data": JPEG}
    big = base64.b64encode(b"\xff\xd8\xff" + b"x" * ai.MAX_IMAGE).decode()
    stub.seen.clear()
    for bad, says in (([photo] * 5, "at most 4"), ("x", "at most 4"), ([3], "isn't a photo"), ([{"type": "text/html", "data": JPEG}], "isn't a photo"),
                      ([{"type": "image/png", "data": JPEG}], "isn't really a picture"), ([{"type": "image/jpeg", "data": "%%%"}], "one piece"),
                      ([{"type": "image/jpeg", "data": big}], "too big")):
        j = ask(server, "dish", {"kitchen": "Oven", "images": bad})[1]
        assert j["state"] == "error", says
        assert says in j["error"], says
    assert "Missing dish" in ask(server, "dish", {"kitchen": "Oven"})[1]["error"]
    assert not stub.seen


@pytest.mark.parametrize("kind, body, schema, reply", [
    ("progress", {"meal": "M", "said": "The turkey's in"}, ai.PROGRESS_SCHEMA, {"reply": "ok", "actions": []}),
    ("menu", {"kitchen": "K", "library": "turkey: Roast turkey", "description": "Boxing Day for 10"}, ai.MENU_SCHEMA, {"reply": "ok", "dishes": []}),
    ("notes", {"meal": "M"}, ai.NOTES_SCHEMA, {"notes": []}),
])
def test_the_other_tasks(server, stub, kind, body, schema, reply):
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = message(json.dumps(reply))
    stub.seen.clear()
    assert ask(server, kind, body)[1]["result"] == reply
    sent = stub.seen[0][2]
    assert sent["output_config"]["format"]["schema"] == schema
    assert sent["model"] == (ai.LIVE_MODEL if kind == "progress" else ai.DEFAULT_MODEL)
    assert all(v in sent["messages"][-1]["content"] for v in body.values())
    assert ask(server, kind, {})[1]["error"].startswith("Missing")


def test_what_the_chat_proposes_is_put_together():
    recipe = {"given": False, "yields": "Serves 4", "ingredients": "2 leeks\n- 1.5 l stock\n", "method": "1. Fry.\n2) Add 2 eggs.\n\n"}
    got = ai.changes_from({
        "reply": "Ok", "dishes": [{"dish_id": "", "name": "Soup", "stages": [], **recipe}], "recipes": [{"dish_id": "p", "contains": [], **recipe}],
        "notes": [{"dish_id": "p", "stage_id": "p1", "steps": "Melt 20g butter.\nStir.", "reminders": "5: Stir", "made_for": 6},
                  {"dish_id": "p", "stage_id": "p2", "steps": "Bake.", "made_for": 0},
                  {"dish_id": "q", "stage_id": "q1", "steps": "x", "made_for": 4}, {"dish_id": "q", "stage_id": "q2", "steps": "y", "made_for": 6}],
        "shopping": ["foil"], "remove_dishes": [{"dish_id": "t", "reason": "r"}], "serve_at": {"time": "2026-12-25T15:00", "reason": "r"},
        "kitchen": {"cooks": 2, "equipment": [], "reason": "r"}})
    assert [c["type"] for c in got["changes"]] == ["dish", "recipe", "notes", "notes", "shopping", "remove_dish", "serve_at", "kitchen"]
    whole = {"given": False, "yields": "Serves 4", "ingredients": ["2 leeks", "1.5 l stock"], "method": ["Fry.", "Add 2 eggs."]}
    assert got["changes"][0]["recipe"] == got["changes"][1]["recipe"] == whole
    assert "method" not in got["changes"][1]
    assert got["changes"][2]["made_for"] == 6
    assert got["changes"][2]["notes"][0]["steps"] == ["Melt 20g butter.", "Stir."]
    assert [n["reminders"] for n in got["changes"][2]["notes"]] == ["5: Stir", ""]
    assert got["changes"][3]["made_for"] == 0  # they don't agree, so nobody's told a number
    none = {"reply": "Ok", "dishes": [], "recipes": [], "notes": [], "shopping": [], "remove_dishes": [], "serve_at": {"time": "", "reason": ""},
            "kitchen": {"cooks": 0, "equipment": [], "reason": ""}}
    assert set(none) == set(ai.PLAN_SCHEMA["properties"])
    assert ai.changes_from(none) == {"reply": "Ok", "changes": []}


def test_schemas_are_strict():
    def walk(s):
        if s.get("type") == "object":
            assert s["additionalProperties"] is False
            assert set(s["required"]) == set(s["properties"])
            for v in s["properties"].values():
                walk(v)
        if s.get("type") == "array":
            walk(s["items"])
        for v in s.get("anyOf", []):
            walk(v)
    for schema in (ai.DISH_SCHEMA, ai.PLAN_SCHEMA, ai.MENU_SCHEMA, ai.NOTES_SCHEMA, ai.PROGRESS_SCHEMA):
        walk(schema)
    # the API turned down one that had a union of seven: only scripts/check-claude.py can say for certain
    assert "anyOf" not in json.dumps([ai.PLAN_SCHEMA, ai.DISH_SCHEMA, ai.MENU_SCHEMA])
    # the reply comes first so that it can be shown as it's written
    assert all(next(iter(x["properties"])) == "reply" for x in (ai.PLAN_SCHEMA, ai.PROGRESS_SCHEMA))


def test_recipes_come_from_nimblist_and_the_token_goes_nowhere_else(server, stub):
    assert call(f"{server}/api/recipes")[0] == 409  # no token yet
    _, s = call(f"{server}/api/settings", {"nimblist_key": "nbl_secret"})
    assert s["nimblist_key"] == {"set": True, "source": "app"}
    assert s["nimblist_available"]
    assert s["nimblist_server"] == "127.0.0.1"
    assert "nbl_secret" not in json.dumps(s)

    rid = "0b6f8c1e-7a55-4e0e-9b7c-2f1f2f3f4f5f"
    row = {"id": rid, "title": "Pie", "yields": "4", "totalTimeMinutes": 60, "imageUrl": "x", "isOwned": True}
    stub.reply = (200, "application/json", json.dumps([row, {"id": "../admin", "title": "Bad"}, {"id": rid, "title": None}, 3]).encode())
    assert call(f"{server}/api/recipes") == (200, [{"id": rid, "title": "Pie", "yields": "4", "minutes": 60}])
    assert stub.seen[-1][0] == "/api/recipes"
    assert stub.seen[-1][1]["X-Api-Key"] == "nbl_secret"

    stub.reply = (200, "application/json", json.dumps({**row, "instructions": "Bake.", "ingredients": [{"text": "1 onion"}, {"text": None}, 4]}).encode())
    status, r = call(f"{server}/api/recipes/{rid}")
    assert status == 200
    assert r["ingredients"] == ["1 onion"]
    assert r["instructions"] == "Bake."
    assert r["url"] == f"{stub.url}/recipes/{rid}"

    before = len(stub.seen)
    assert call(f"{server}/api/recipes/..%2Flists")[0] == 400
    assert len(stub.seen) == before
    stub.reply = (302, "text/plain", b"")
    assert call(f"{server}/api/recipes")[0] == 502
    assert [p for p, _, _ in stub.seen[before:]] == ["/api/recipes"]  # the redirect wasn't followed
    for theirs, ours in ((401, 502), (404, 404), (500, 502)):
        stub.reply = (theirs, "text/plain", b"nbl_secret")
        status, body = call(f"{server}/api/recipes")
        assert status == ours
        assert "nbl_secret" not in body["error"]
    stub.reply = (200, "text/html", b"<html>")
    assert call(f"{server}/api/recipes")[0] == 502


def test_settings_say_which_servers_are_used(server, monkeypatch):
    monkeypatch.setattr(app, "NTFY_URL", "http://10.0.0.1/")
    monkeypatch.setattr(app, "NTFY_PUBLIC_URL", "https://ntfy.home")
    monkeypatch.setattr(app, "NIMBLIST_URL", "")
    _, s = call(f"{server}/api/settings")
    assert (s["ntfy_available"], s["ntfy_server"], s["nimblist_available"], s["nimblist_server"]) == (True, "ntfy.home", False, "")
    monkeypatch.setattr(app, "NTFY_PUBLIC_URL", "")
    assert call(f"{server}/api/settings")[1]["ntfy_server"] == "10.0.0.1"


def test_a_deleted_meal_can_come_back_for_a_while(server):
    ops(server, "m1", {"p": [], "v": MEAL})
    call(f"{server}/api/docs/m1", method="DELETE")
    assert call(f"{server}/api/docs")[1] == []
    assert [(d["id"], d["name"]) for d in call(f"{server}/api/deleted")[1]] == [("m1", "Test")]
    # an edit still on its way from an offline phone doesn't bring it back
    assert ops(server, "m1", {"p": ["name"], "v": "Zombie"})[0] == 404
    status, d = call(f"{server}/api/deleted/m1", {})
    assert status == 200
    assert (d["doc"]["name"], d["rev"]) == ("Test", 2)
    assert call(f"{server}/api/deleted")[1] == []
    assert call(f"{server}/api/deleted/m1", {})[0] == 404
    call(f"{server}/api/docs/m1", method="DELETE")
    app.tidy(time.time() + app.KEEP_DELETED - 60)
    assert len(call(f"{server}/api/deleted")[1]) == 1
    app.tidy(time.time() + app.KEEP_DELETED + 60)
    assert call(f"{server}/api/deleted")[1] == []


def test_a_database_from_before_undelete_still_opens(tmp_path, monkeypatch):
    monkeypatch.setattr(app, "DB", str(tmp_path / "old.db"))
    with sqlite3.connect(app.DB) as c:
        c.execute("CREATE TABLE docs (id TEXT PRIMARY KEY, rev INTEGER, updated REAL, body TEXT)")
        c.execute("INSERT INTO docs VALUES ('m1', 7, 1, ?)", (json.dumps(MEAL),))
    app.init()
    app.init()
    assert app.get_doc("m1")["rev"] == 7
    assert app.post_ops("m1", [{"p": ["name"], "v": "New"}])["rev"] == 8


def test_a_copy_is_made_each_night_and_the_old_ones_go(server, tmp_path):
    ops(server, "m1", {"p": [], "v": MEAL})
    day = 86400
    assert app.backup(time.time())
    assert not app.backup(time.time())
    for k in range(1, 20):
        app.backup(time.time() + k * day)
    files = sorted((tmp_path / "backups").iterdir())
    assert len(files) == app.KEEP_BACKUPS
    assert all(f.stat().st_mode & 0o777 == 0o600 for f in files)
    with sqlite3.connect(files[0]) as c:
        assert json.loads(c.execute("SELECT body FROM docs").fetchone()[0])["name"] == "Test"


def test_reminders_are_sent_for_a_planned_meal_and_not_once_its_cooking(server, stub):
    call(f"{server}/api/settings", {"ntfy_topic": "dinner"})
    now = time.time()
    at = (now - 5) * 1000
    alerts = [{"id": "a", "at": at, "title": "Shred the cabbage", "plan": True, "priority": 3}, {"id": "b", "at": at, "title": "Roast"}]
    ops(server, "m1", {"p": [], "v": {**MEAL, "alerts": alerts}})
    assert [(d.title, d.priority) for d in app.due_alerts(now)] == [("Shred the cabbage", 3)]
    ops(server, "m1", {"p": ["live"], "v": {"stages": {}}})
    assert [d.title for d in app.due_alerts(now)] == ["Roast"]
    call(f"{server}/api/docs/m1", method="DELETE")
    assert app.due_alerts(now) == []


def test_each_cook_gets_their_own_alerts(server, stub):
    call(f"{server}/api/settings", {"ntfy_topic": "dinner", "ntfy_people": {" Sam ": "dinner-sam", "Alex": ""}})
    assert call(f"{server}/api/settings")[1]["ntfy_people"] == {"sam": "dinner-sam"}
    now = time.time()
    at = (now - 5) * 1000
    alerts = [{"id": "a", "at": at, "title": "Sam's", "cook": 2}, {"id": "b", "at": at, "title": "Tom's", "cook": 1},
              {"id": "c", "at": at, "title": "Anyone's"}, {"id": "d", "at": at, "title": "Last call", "cook": 2, "priority": 5}]
    ops(server, "m1", {"p": [], "v": {**MEAL, "names": {"1": "Tom", "2": "SAM"}, "live": {"stages": {}}, "alerts": alerts}})
    stub.seen.clear()
    app.send_due(now)
    assert [(b["title"], b["topic"]) for _, _, b in stub.seen] == [
        ("Sam's", "dinner-sam"), ("Tom's", "dinner"), ("Anyone's", "dinner"), ("Last call", "dinner")]
    assert call(f"{server}/api/settings/test-ntfy", {"who": "Sam"})[0] == 200
    assert stub.seen[-1][2]["topic"] == "dinner-sam"
    assert call(f"{server}/api/settings/test-ntfy", {"who": "Alex"})[0] == 409
    for bad in ("x", {"Sam": "a/b"}, {"Sam": 3}, {"": "ok"}):
        assert call(f"{server}/api/settings", {"ntfy_people": bad})[0] == 400


def test_a_button_on_a_notification_works_once(server, stub, monkeypatch):
    monkeypatch.setattr(app, "APP_URL", "https://dinner.example.com")
    call(f"{server}/api/settings", {"ntfy_topic": "dinner"})
    now = time.time()
    acts = [{"id": "start", "label": "Started", "ops": [{"p": ["live", "stages", "s1"], "v": {"s": "$now", "res": "oven"}}], "drop": ["s1-start", "s1-start-2"],
             "then": [{"id": "s1-end", "in": 600000, "title": "Time's up"}, {"id": "fixed", "at": 5, "title": "Fixed"}]}]
    alerts = [{"id": "s1-start", "at": (now - 5) * 1000, "title": "Roast", "token": "tok1", "acts": acts},
              {"id": "s1-start-2", "at": (now + 300) * 1000, "title": "Still waiting"}, {"id": "other", "at": (now + 900) * 1000, "title": "Other"}]
    ops(server, "m1", {"p": [], "v": {**MEAL, "live": {"stages": {}}, "alerts": alerts}})
    app.send_due(now)
    sent = stub.seen[-1][2]["actions"]
    assert [a["label"] for a in sent] == ["Started", "Open"]
    assert sent[0]["url"] == "https://dinner.example.com/api/act/m1/tok1/start"
    # ntfy's app sends no Origin; the address is the app's own
    assert call(f"{server}/api/act/m1/nope/start", {})[0] == 410
    assert call(f"{server}/api/act/m1/tok1/nope", {})[0] == 410
    assert call(f"{server}/api/act/m1/tok1/start", {})[0] == 200
    d = app.get_doc("m1")["doc"]
    assert abs(d["live"]["stages"]["s1"]["s"] - time.time() / 60) < 1
    assert d["live"]["stages"]["s1"]["res"] == "oven"
    assert [a["id"] for a in d["alerts"]] == ["fixed", "s1-end", "other"]
    assert abs(d["alerts"][1]["at"] / 1000 - time.time() - 600) < 5
    assert "in" not in d["alerts"][1]
    assert d["alertsFor"] == "act"
    assert call(f"{server}/api/act/m1/tok1/start", {})[0] == 410      # twice is the same as once
    # too old, or a meal that's finished
    ops(server, "m1", {"p": ["alerts"], "v": [{**alerts[0], "at": (now - app.ACT_WINDOW - 60) * 1000}]})
    assert call(f"{server}/api/act/m1/tok1/start", {})[0] == 410
    ops(server, "m1", {"p": ["alerts"], "v": alerts}, {"p": ["live"], "v": None})
    assert call(f"{server}/api/act/m1/tok1/start", {})[0] == 410
    # nothing but what's been cooked can be changed this way
    ops(server, "m1", {"p": ["live"], "v": {"stages": {}}}, {"p": ["alerts"], "v": [{**alerts[0], "acts": [{**acts[0], "ops": [{"p": ["name"], "v": "x"}]}]}]})
    assert call(f"{server}/api/act/m1/tok1/start", {})[0] == 410
    assert app.get_doc("m1")["doc"]["name"] == "Test"


def test_more_time_from_a_notification_counts_from_when_its_pressed():
    assert app.filled({"s": 1, "ext": {"$more": [2, 100, 5]}}, 103) == {"s": 1, "ext": 10}
    assert app.filled({"ext": {"$more": [2, 100, 5]}}, 90) == {"ext": 7}


def test_whats_cooking_now(server):
    assert call(f"{server}/api/now")[1] == {"cooking": False}
    now = time.time()
    m = now / 60
    dish = {"id": "a", "name": "Turkey", "stages": [{"id": "s1", "name": "Roast", "min": 200}, {"id": "s2", "name": "Rest", "min": 45}]}
    alerts = [{"id": "x", "at": (now + 60) * 1000, "title": "Next", "say": "Next, spoken"}, {"id": "y", "at": 5, "title": "Gone"}]
    live = {"stages": {"s1": {"s": m - 10}, "s2": {"s": 1, "e": 2}}, "timers": {"t": {"id": "t", "name": "Eggs", "s": m, "min": 5}}}
    ops(server, "m1", {"p": [], "v": {**MEAL, "dishes": {"a": dish}, "schedule": {"serve": round(m + 300)}, "alerts": alerts, "live": live}})
    d = call(f"{server}/api/now")[1]
    assert d["cooking"]
    assert d["meal"] == "Test"
    assert [x["stage"] for x in d["running"]] == ["Eggs", "Roast"]
    assert [x["say"] for x in d["next"]] == ["Next, spoken"]


def test_both_models_are_checked_from_settings(server, stub):
    assert call(f"{server}/api/settings/test-ai", {})[0] == 409
    call(f"{server}/api/settings", {"ai_key": "sk-test"})
    stub.reply = message(json.dumps({"reply": "ok", "ok": True}))
    stub.seen.clear()
    r = call(f"{server}/api/settings/test-ai", {})[1]["results"]
    assert [(x["what"], x["ok"]) for x in r] == [("Planning", True), ("Cooking", True)]
    assert {b["model"] for _, _, b in stub.seen} == {ai.DEFAULT_MODEL, ai.LIVE_MODEL}
    assert all(b["max_tokens"] <= 1000 for _, _, b in stub.seen)
    stub.reply = (401, "application/json", b'{"type":"error","error":{"type":"authentication_error","message":"bad"}}')
    r = call(f"{server}/api/settings/test-ai", {})[1]["results"]
    assert not any(x["ok"] for x in r)
    assert "rejected the API key" in r[0]["error"]


def test_a_shopping_list_goes_to_nimblist_once(server, stub):
    call(f"{server}/api/settings", {"nimblist_key": "nbl_secret"})
    lid = "0b6f8c1e-7a55-4e0e-9b7c-2f1f2f3f4f5f"
    rows = [{"id": lid, "name": "Weekly", "items": [{"name": "secret"}]}, {"id": lid, "name": "T", "isTemplate": True}, {"id": "../x", "name": "Bad"}]
    stub.reply = (200, "application/json", json.dumps(rows).encode())
    assert call(f"{server}/api/lists") == (200, [{"id": lid, "name": "Weekly"}])
    stub.reply = (200, "application/json", json.dumps({"id": lid, "createdCount": 2, "mergedCount": 1}).encode())
    stub.seen.clear()
    items = [{"name": "leeks", "quantity": "6"}, {"name": "x" * 300}, {"name": ""}, 3]
    status, r = call(f"{server}/api/lists", {"list": lid, "items": items, "key": "k1"})
    assert status == 200
    assert (r["added"], r["merged"]) == (2, 1)
    path, headers, body = stub.seen[0]
    assert path == "/api/Items/bulk"
    assert headers["X-Api-Key"] == "nbl_secret"
    assert body == {"shoppingListId": lid, "items": [{"name": "leeks", "quantity": "6"}, {"name": "x" * 200}], "idempotencyKey": "k1"}
    stub.seen.clear()
    assert call(f"{server}/api/lists", {"list": "", "name": "Christmas", "items": items})[0] == 200
    assert [p for p, _, _ in stub.seen] == ["/api/ShoppingLists", "/api/Items/bulk"]
    assert stub.seen[0][2] == {"name": "Christmas"}
    before = len(stub.seen)
    for bad in ({"items": items}, {"list": lid, "items": []}, {"list": lid, "items": [{"name": "x"}] * 101}, {"list": "../x", "items": items}):
        assert call(f"{server}/api/lists", bad)[0] == 400
    assert len(stub.seen) == before


def test_a_first_tick_and_late_planning_are_careful(server):
    ops(server, "m1", {"p": [], "v": MEAL})
    ops(server, "m1", {"p": ["early"], "v": {}, "init": True}, {"p": ["early", "a"], "v": 1})
    _, d = ops(server, "m1", {"p": ["early"], "v": {}, "init": True}, {"p": ["early", "b"], "v": 2}, {"p": ["schedule"], "v": {"serve": 5}, "idle": True})
    assert d["doc"]["early"] == {"a": 1, "b": 2}
    assert d["doc"]["schedule"] == {"serve": 5}
    _, d = ops(server, "m1", {"p": ["live"], "v": {"stages": {}}}, {"p": ["schedule"], "v": {"serve": 9}}, {"p": ["schedule"], "v": {"serve": 5}, "idle": True})
    assert d["doc"]["schedule"] == {"serve": 9}


def test_a_new_list_that_was_made_before_it_failed_is_used_again(server, stub, monkeypatch):
    call(f"{server}/api/settings", {"nimblist_key": "nbl_secret"})
    real = app.nimblist

    def half(user, path, body=None):
        if path == "Items/bulk":
            raise app.ApiError(502, "Nimblist can't be reached right now.")
        return real(user, path, body)
    monkeypatch.setattr(app, "nimblist", half)
    stub.reply = (200, "application/json", json.dumps({"id": "abc-1"}).encode())
    status, body = call(f"{server}/api/lists", {"name": "Christmas", "items": [{"name": "leeks"}]})
    assert status == 502
    assert body["list"] == "abc-1"


def test_meals_at_the_same_time_are_listed_in_the_order_they_were_last_edited(server):
    for m in ("m1", "m2", "m3"):
        ops(server, m, {"p": [], "v": MEAL})
    ops(server, "m1", {"p": ["name"], "v": "Edited"})
    assert [m["id"] for m in call(f"{server}/api/docs")[1]] == ["m2", "m3", "m1"]


def test_the_soonest_a_meal_could_be_never_replaces_a_time_somebody_chose(server):
    ops(server, "m1", {"p": [], "v": {**MEAL, "asap": 100}})
    assert call(f"{server}/api/docs")[1][0]["asap"] is True
    soon = [{"p": ["asap"], "v": 200, "soon": True}, {"p": ["serveAt"], "v": "2026-12-25T19:00", "soon": True}]
    _, d = ops(server, "m1", *soon)
    assert (d["doc"]["asap"], d["doc"]["serveAt"]) == (200, "2026-12-25T19:00")
    _, d = ops(server, "m1", {"p": ["serveAt"], "v": "2026-12-25T20:00"}, {"p": ["asap"], "del": True}, *soon)
    assert (d["doc"].get("asap"), d["doc"]["serveAt"]) == (None, "2026-12-25T20:00")
    assert "asap" not in call(f"{server}/api/docs")[1][0]
