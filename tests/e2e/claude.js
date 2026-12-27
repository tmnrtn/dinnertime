/* A stand-in for the Claude API, so the browser tests go through the real server and SDK without a key.
 *   POST /reply     {json, hold}: what to answer next, to every request until it's changed. With hold, the answer stops
 *                   after its "reply" field until POST /release
 *   GET  /seen      the requests so far
 *   POST /v1/messages   what the SDK calls
 * and for Nimblist, for the token "nbl_test": GET /api/recipes and /api/recipes/<id>, GET /api/ShoppingLists, POST /api/Items/bulk */
import { createServer } from "node:http";

let answer = { json: {} }, seen = [], waiting = [];
const PIE = { id: "11111111-aaaa-bbbb-cccc-000000000001", title: "Leek <b>pie</b>", yields: "4 servings", totalTimeMinutes: 90, description: "Better <i>cold</i>." };
const RECIPES = [PIE, ...Array.from({ length: 8 }, (_, k) => ({ ...PIE, id: `22222222-aaaa-bbbb-cccc-00000000000${k}`, title: `Soup ${k + 1}` }))];
const recipe = (id) => ({ ...RECIPES.find((r) => r.id === id), ingredients: [{ text: "3 leeks" }, { text: "500g <pastry>" }], instructions: "1. Fry the leeks for 10 minutes.\n2. Bake at 200C/180C fan for 35-40 minutes." });
const body = async (req) => { let s = ""; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; };

createServer(async (req, res) => {
  const data = await body(req);
  const ok = (v = {}) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(v)); };
  if (req.url === "/reply") { answer = data; seen = []; return ok(); }
  if (req.url === "/release") { waiting.forEach((go) => go()); waiting = []; return ok(); }
  if (req.url === "/seen") return ok(seen);
  if (req.url === "/api/ShoppingLists" || req.url === "/api/Items/bulk") {
    if (req.headers["x-api-key"] !== "nbl_test") { res.statusCode = 401; return ok(); }
    if (req.url.endsWith("Lists")) return ok([{ id: "33333333-aaaa-bbbb-cccc-000000000001", name: "Weekly shop" }]);
    seen.push(data);
    return ok({ createdCount: data.items.length, mergedCount: 0 });
  }
  if (req.url.startsWith("/api/recipes")) {
    if (req.headers["x-api-key"] !== "nbl_test") { res.statusCode = 401; return ok(); }
    const id = req.url.split("/")[3];
    return ok(id ? recipe(id) : RECIPES);
  }
  if (!req.url.startsWith("/v1/messages")) return ok();
  seen.push(data);
  const send = (type, v = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...v })}\n\n`);
  const say = (text) => send("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
  const text = JSON.stringify(answer.json);
  const cut = answer.hold ? text.indexOf('","') : 0;
  res.setHeader("Content-Type", "text/event-stream");
  send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: data.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1 } } });
  send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  if (cut > 0) { say(text.slice(0, cut)); await new Promise((go) => waiting.push(go)); }
  say(text.slice(Math.max(0, cut)));
  send("content_block_stop", { index: 0 });
  send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 100 } });
  send("message_stop");
  res.end();
}).listen(Number(process.env.PORT));
