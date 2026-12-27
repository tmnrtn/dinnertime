import { test as base, expect } from "@playwright/test";

import { plan } from "../../site/planner.js";

export { expect };

export const PASSWORD = "correct horse";

// Every test is signed in as Tom, the server's first user, and fails on a script error or anything the Content-Security-Policy blocked.
export const test = base.extend({
  tom: [async ({ playwright }, use) => {
    const request = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    const { setup } = await (await request.get("/api/me")).json();
    const r = await request.post(setup ? "/api/setup" : "/api/login", { data: { name: "Tom", password: PASSWORD, code: "e2e" } });
    expect(r.ok()).toBe(true);
    await use(await request.storageState());
    await request.dispose();
  }, { scope: "worker" }],
  storageState: ({ tom }, use) => use(tom),
  page: async ({ page, tom }, use) => {
    const problems = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_INTERNET/.test(m.text())) problems.push(m.text()); });
    page.on("dialog", (d) => d.accept());
    await use(page);
    await page.context().addCookies(tom.cookies);          // the test may have signed out
    // The server is shared, so nothing set on it may reach the next test. Here because a hook in this file would only
    // run for the first spec that imports it.
    await page.request.post("/api/settings", { data: { ai_key: "", nimblist_key: "" } });
    for (const { id } of [{ id: "my-kitchen" }, ...await (await page.request.get("/api/docs")).json()]) await page.request.delete(`/api/docs/${id}`);
    expect(problems).toEqual([]);
  },
});

export const tab = (page, name) => page.getByRole("navigation").getByRole("link", { name }).click();
export const act = (page, name) => page.locator(`[data-act="${name}"]`);

export async function newMeal(page, { name = "Dinner", starter = false, at = "2026-12-25T14:00" } = {}) {
  await page.goto("/");
  await act(page, "new-meal").click();
  await page.fill("[name=name]", name);
  await page.fill("[name=serveAt]", at);
  await page.fill("[name=guests]", "8");
  await page.locator("[name=starter]").setChecked(starter);
  await act(page, "create-meal").click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

export async function addDish(page, search, name) {
  await act(page, "add-dish").click();
  await page.fill("#find", search);
  await page.getByRole("button", { name, exact: true }).click();
  await act(page, "save-dish").click();
  await expect(page.locator("#sheet")).toBeHidden();
}

export const synced = (page) => expect.poll(() => page.evaluate(() => localStorage.getItem("dt:queue"))).toBe("[]");

/** Put a meal straight on the server and open it. One that isn't being cooked has no plan yet: the page works it out. */
export async function seed(page, meal, at = "dishes") {
  const id = "m" + Math.random().toString(36).slice(2, 12);
  const doc = { kind: "meal", name: "Dinner", serveAt: "2026-12-25T14:00", guests: 6, cooks: 1, dishUp: 0, live: null, alerts: [], schedule: null, dishes: {},
    resources: { oven: { id: "oven", name: "Main oven", kind: "oven", capacity: 3, fan: true, preheat: 15, order: 1 }, hob: { id: "hob", name: "Hob", kind: "hob", capacity: 4, order: 2 } }, ...meal };
  if (doc.live) doc.schedule = plan({ ...doc, live: null });
  const r = await page.request.post(`/api/docs/${id}/ops`, { data: { ops: [{ p: [], v: doc }] } });
  expect(r.ok()).toBe(true);
  await page.goto(`/#/m/${id}/${at}`);
  await expect(page.getByRole("heading", { name: doc.name, level: 1, exact: true })).toBeVisible();          // not "Dinnertime", while it loads
  return id;
}
export const stage = (id, name, min, o = {}) => ({ id, name, min, hands: false, uses: "", space: 0, temp: 0, maxWait: 60, ...o });
export const oven = (id, name, min, temp, o = {}) => stage(id, name, min, { uses: "oven", space: 1, temp, ...o });
export const dishes = (...list) => Object.fromEntries(list.map(([id, name, stages, o], k) => [id, { id, name, order: k, readyBefore: 0, stages, ...o }]));

/** The meal as this device has it. */
export const doc = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("dt:doc:" + location.hash.split("/")[2])).doc);
/** An edit from somewhere else. */
export const op = async (page, id, ...ops) => expect((await page.request.post(`/api/docs/${id}/ops`, { data: { ops } })).ok()).toBe(true);

/** The page's list of changes -> the way Claude is asked to give them (ai.py, PLAN_SCHEMA). */
function asGiven({ reply, changes }) {
  const of = (type) => changes.filter((c) => c.type === type).map(({ type: _, ...c }) => c);
  const flat = ({ recipe: r, ...c }) => ({ ...c, given: !!r?.given, yields: r?.yields || "", ingredients: (r?.ingredients || []).join("\n"), method: (r?.method || []).map((x, k) => `${k + 1}. ${x}`).join("\n") });
  return { reply, dishes: of("dish").map(flat), recipes: of("recipe").map(flat), notes: of("notes").flatMap((c) => c.notes.map((n) => ({ dish_id: c.dish_id, stage_id: n.stage_id, steps: n.steps.join("\n"), reminders: n.reminders || "", made_for: c.made_for }))),
    shopping: of("shopping").flatMap((c) => c.items), remove_dishes: of("remove_dish"), serve_at: of("serve_at")[0] || { time: "", reason: "" }, kitchen: of("kitchen")[0] || { reason: "", cooks: 0, equipment: [] } };
}

/** Turn Claude on, answered by claude.js. `reply` sets what it says; `seen` is what it was asked. */
export async function claude(page) {
  const url = test.info().config.metadata.claude;
  await page.request.post("/api/settings", { data: { ai_key: "sk-stand-in" } });
  return {
    reply: (json, hold = false) => page.request.post(`${url}/reply`, { data: { json: json.changes ? asGiven(json) : json, hold } }),
    release: () => page.request.post(`${url}/release`),
    seen: async () => (await page.request.get(`${url}/seen`)).json(),
  };
}

export const aiStage = (name, minutes, o = {}) => ({ id: "", name, minutes, hands: false, uses: "none", space: 0, temp_fan_c: 0, max_wait: 5, remind_every: 0, remind_text: "", remind_once: "", note: "", check_temp_c: 0, check_text: "", ...o });

/** Playwright's clock fakes AbortSignal.timeout too (since 1.66), so one long runFor aborts every fetch still in
 *  flight and the page shows itself offline. Where that matters, go a second at a time and let requests finish. */
export async function runSettled(page, ms) {
  const open = new Set();
  const start = (r) => open.add(r), end = (r) => open.delete(r);
  page.on("request", start); page.on("requestfinished", end); page.on("requestfailed", end);
  try {
    for (let t = 0; t < ms; t += 1000) {
      await page.clock.runFor(Math.min(1000, ms - t));
      await expect.poll(() => open.size).toBe(0);
    }
  } finally {
    page.off("request", start); page.off("requestfinished", end); page.off("requestfailed", end);
  }
}
