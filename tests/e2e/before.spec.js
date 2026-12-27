/* Before the day: weights, defrosting, early jobs, shopping, who can't eat what, and copies of a meal. */
import { test, expect, act, tab, newMeal, seed, stage, oven, dishes, doc, op, synced } from "./helpers.js";

const at = (day, hm) => new Date(`2026-12-${day}T${hm}:00Z`);
const roast = (d) => d.stages.find((s) => s.name === "Roast").min;
const first = async (page) => Object.values((await doc(page)).dishes)[0];
const add = async (page, q, name) => { await act(page, "add-dish").click(); await page.fill("#find", q); await page.locator("#found").getByRole("button", { name, exact: true }).first().click(); };

test("a joint's time follows its weight without being asked, and the cook's own time is only questioned", async ({ page }) => {
  await newMeal(page);
  await add(page, "turkey", "Roast turkey");
  await expect(page.locator('[data-d="kg"]')).toHaveValue("4");         // for 8
  await page.locator('[data-d="kg"]').fill("8");
  await expect(page.locator('[data-s="1"][data-f="min"]')).toHaveValue("280");
  await expect(page.locator("#retimed")).toContainText("roast 200 → 280 min");
  await act(page, "save-dish").click();
  await expect.poll(async () => { const d = await first(page); return d && [d.kg, roast(d)]; }).toEqual([8, 280]);
  await page.locator(".dish").click();
  await page.locator('[data-s="1"][data-f="min"]').fill("300");
  await page.locator('[data-d="kg"]').fill("5");
  await expect(page.locator('[data-s="1"][data-f="min"]')).toHaveValue("300");
  await expect(page.locator("#retimed")).toContainText("Roast is your own 5 h; for 5 kg the suggestion is 3 h 20 min");
  await act(page, "resuggest").click();
  await expect(page.locator('[data-s="1"][data-f="min"]')).toHaveValue("200");
});

test("saved for next time with its weight, looked after on its own page, and a mistake there undone", async ({ page }) => {
  await newMeal(page);
  const name = `Bird ${test.info().project.name} ${Date.now()}`;
  await add(page, "turkey", "Roast turkey");
  await page.locator('[data-d="name"]').fill(name);
  await page.locator('[data-d="kg"]').fill("5");
  await act(page, "save-mine").click();
  await act(page, "close").first().click();
  await add(page, name, `${name} 5 kg`);
  await expect(page.locator('[data-d="kg"]')).toHaveValue("5");
  await page.locator('[data-d="kg"]').fill("7");
  await expect(page.locator('[data-s="1"][data-f="min"]')).toHaveValue("245");
  await act(page, "save-dish").click();
  await page.goto("/#/dishes");
  const row = page.locator(".card", { hasText: name });
  await expect(row).toContainText("5 kg");
  await row.locator('[data-act="edit-mine"]').click();
  await page.locator('[data-s="2"][data-f="min"]').fill("60");
  await act(page, "save-dish").click();
  await row.locator('[data-act="edit-mine"]').click();
  await expect(page.locator('[data-s="2"][data-f="min"]')).toHaveValue("60");
  await act(page, "close").first().click();
  await row.locator('[data-act="forget-dish"]').click();
  await expect(row).toHaveCount(0);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(row).toHaveCount(1);
});

test("a frozen turkey: the first job is days ahead, ticked off before cooking, and too late is said plainly", async ({ page }) => {
  await page.clock.install({ time: at(22, "10:00") });
  await newMeal(page);
  await add(page, "turkey", "Roast turkey");
  await page.locator('[data-d="kg"]').fill("5");
  await page.locator('[data-d="frozen"]').check();
  await expect(page.locator(".stage")).toHaveCount(6);
  await act(page, "save-dish").click();
  await tab(page, "Cook");
  const early = page.locator(".early");
  await expect(early).toContainText("Move it from the freezer to the fridge");
  await expect(early.locator("time")).toHaveText(/^(Tue )?(19|20|21):\d\d$/);
  await page.goto("/#/");
  await expect(page.locator(".meal", { hasText: "Dinner" }).first()).toContainText("move it from the freezer");
  await page.goBack();
  await page.clock.setFixedTime(at(22, "23:45"));
  await page.reload();
  await expect(page.locator("main")).toContainText("needs to go in the fridge now");
  await expect(act(page, "thaw-now")).toBeVisible();
  await page.clock.setFixedTime(at(23, "20:00"));
  await page.reload();
  await expect(page.locator("main")).toContainText("won't defrost in time");
  await expect(page.locator("main")).toContainText("Never defrost it at room temperature");
  await act(page, "is-thawed").click();
  await page.locator("[name=at]").fill("2026-12-22T19:00");
  await act(page, "thawed-at").click();
  await expect(page.locator("main")).not.toContainText("won't defrost");
  await expect(early.locator(".done")).toHaveCount(1);
  expect((await doc(page)).schedule.serve).toBe(at(25, "14:00").getTime() / 60000);
});

test("jobs done the evening before stay done, with reminders until they are", async ({ page }) => {
  await page.clock.install({ time: at(24, "17:30") });
  const list = dishes(["c", "Cabbage", [stage("c1", "Shred", 15, { hands: true, maxWait: 1440, ahead: "eve" }), stage("c2", "Braise", 60, { uses: "hob", space: 1, maxWait: 20 })]],
    ["w", "Wrap", [stage("w1", "Wrap pigs", 10, { hands: true, maxWait: 1440, ahead: "eve" })]]);
  await seed(page, { dishes: list }, "cook");
  await expect.poll(async () => (await doc(page)).alerts.filter((a) => a.plan).map((a) => a.id)).toEqual(expect.arrayContaining(["c1-ahead", "w1-ahead", "first-soon"]));
  await page.locator(".early li", { hasText: "Shred" }).getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".early .done")).toHaveCount(1);
  expect((await doc(page)).alerts.some((a) => a.id.startsWith("c1"))).toBe(false);
  await page.clock.setFixedTime(at(25, "12:30"));
  await act(page, "start-cooking").click();
  // only the one that wasn't ticked off is asked about
  await expect(page.locator("[data-missed]")).toHaveCount(1);
  await act(page, "begin").click();
  await expect.poll(async () => Object.keys((await doc(page)).live?.stages || {}).sort()).toEqual(["c1", "w1"]);
  await expect(page.locator(".behind")).toHaveCount(0);
});

test("copying a meal asks when it is, and moves it on", async ({ page }) => {
  await page.clock.install({ time: at(20, "10:00") });
  await seed(page, { name: "Christmas dinner", serveAt: "2025-12-25T13:30", notes: "Smaller bird", busy: { b: { id: "b", name: "Church", from: "10:00", to: "11:00", who: "", order: 1 } }, cooked: { stages: {} }, dishes: dishes(["r", "Roast potatoes", [stage("r1", "Peel", 15, { hands: true })]]) });
  await act(page, "meal-menu").click();
  await act(page, "copy-meal").click();
  await expect(page.locator("[name=serveAt]")).toHaveValue("2026-12-25T13:30");
  await expect(page.locator("[name=name]")).toHaveValue("Christmas dinner");
  await act(page, "make-copy").click();
  await expect(page.locator(".aside")).toContainText("Smaller bird");
  const m = await doc(page);
  expect([m.serveAt, m.busy, m.cooked]).toEqual(["2026-12-25T13:30", undefined, null]);
});

test("shopping: scaled, ticked on every device, and sent to Nimblist once it's been looked at", async ({ page }) => {
  await page.request.post("/api/settings", { data: { nimblist_key: "nbl_test" } });
  const list = dishes(["p", "Leek pie", [oven("p1", "Bake", 30, 180)], { recipe: { yields: "Serves 4", ingredients: ["2 leeks", "400g pastry", "a pinch of salt"], method: ["Bake it."] } }]);
  const id = await seed(page, { guests: 8, dishes: list });
  await page.reload();
  await page.getByRole("link", { name: "Shopping list" }).click();
  await expect(page.locator(".shop li")).toHaveText([/4 leeks/, /800 g pastry/, /a pinch of salt/]);
  await page.locator("[name=item]").fill("Foil");
  await page.keyboard.press("Enter");
  await expect(page.locator(".shop li")).toHaveCount(4);
  await page.getByRole("checkbox", { name: /leeks/ }).click();
  await expect(page.locator("summary", { hasText: "Got it (1)" })).toBeVisible();
  await synced(page);
  expect((await (await page.request.get(`/api/docs/${id}`)).json()).doc.shop.ticked).toEqual({ "leek-count": true });
  await act(page, "to-nimblist").click();
  await expect(page.locator("#sheet")).toContainText("800 g pastry");
  await act(page, "send-list").click();
  await expect(page.locator("#sheet")).toContainText("3 things added");
});

test("somebody can't eat it: the gap shows, and what's in a dish can be said", async ({ page }) => {
  await seed(page, { dishes: dishes(["t", "Turkey", [oven("t1", "Roast", 100, 160)], { main: true, contains: ["meat"] }], ["n", "Loaf", [oven("n1", "Bake", 40, 160)], { main: true }]) });
  await act(page, "add-diet").click();
  await page.locator('[data-f="name"][data-diet]').fill("Ann");
  await page.locator('[data-f="name"][data-diet]').blur();
  const card = page.locator(".card", { has: page.locator("[data-diet]") });
  await expect(card).toContainText("There may be no main for Ann: say what's in Loaf.");
  await page.locator(".dish", { hasText: "Loaf" }).click();
  await page.locator("summary", { hasText: "Contains: not said" }).click();
  await page.locator('[data-contains="none"]').check();
  await act(page, "save-dish").click();
  await expect(card).not.toContainText("main for Ann");
  await expect(card).toContainText("Not for them: Turkey (meat)");
});

test("a recipe that's pasted in is read on the phone, with no server", async ({ page, context, browserName }) => {
  await seed(page, { guests: 4 });
  if (browserName === "chromium") await context.setOffline(true);
  await act(page, "add-dish").click();
  await act(page, "paste").click();
  await page.locator('[name="text"]').fill("Leek pie\nServes 4\nIngredients\n3 leeks\n500g pastry\nMethod\nHeat the oven to 200C/180C fan.\nFry the leeks for 10 minutes.\nBake for 35-40 minutes.");
  await act(page, "read-paste").click();
  await expect(page.locator('[data-d="name"]')).toHaveValue("Leek pie");
  await expect(page.locator(".stage")).toHaveCount(3);
  await act(page, "save-dish").click();
  await expect(page.locator(".dish")).toContainText("Bake");
  await context.setOffline(false);
});

test("what would help is tried here, and used only when it's pressed", async ({ page }) => {
  const list = dishes(...["A", "B"].map((n) => [n, `Job ${n}`, [stage(n + "1", "Mix", 30, { hands: true, maxWait: 0 })]]));
  await seed(page, { dishes: list }, "plan");
  await act(page, "what-helps").click();
  const idea = page.locator("#sheet .card", { hasText: "One more person" });
  await expect(idea).toContainText("From 1 compromise to none");
  expect((await doc(page)).cooks).toBe(1);
  await idea.getByRole("button", { name: "Use this" }).click();
  await expect.poll(async () => (await doc(page)).cooks).toBe(2);
  await expect(page.locator(".issues")).toHaveCount(0);
});

test("a deleted meal can come back, and one can be kept in a file", async ({ page }) => {
  const name = `Keep ${test.info().project.name} ${Date.now()}`;
  await seed(page, { name, dishes: dishes(["r", "Soup <b>", [stage("r1", "Stir", 15, { hands: true })]]) });
  await act(page, "meal-menu").click();
  const [file] = await Promise.all([page.waitForEvent("download"), act(page, "export-meal").click()]);
  const path = await file.path();
  await act(page, "meal-menu").click();
  await act(page, "delete-meal").click();
  await expect(page.locator(".meal", { hasText: name })).toHaveCount(0);
  await page.locator("summary", { hasText: "Recently deleted" }).click();
  await page.locator(".donelist li", { hasText: name }).getByRole("button", { name: "Bring back" }).click();
  await expect(page.locator(".meal", { hasText: name })).toHaveCount(1);
  await page.locator("[data-import]").setInputFiles(path);
  await expect(page.locator(".dish")).toContainText("Soup <b>");
  await page.goto("/#/");
  await expect(page.locator(".meal", { hasText: name })).toHaveCount(2);
  await page.locator("[data-import]").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.locator("#toast")).toContainText("isn't a file from Dinnertime");
});

test("the calendar file has the early jobs and dinner", async ({ page }) => {
  await page.clock.install({ time: at(23, "10:00") });
  await seed(page, { dishes: dishes(["w", "Pigs", [stage("w1", "Wrap", 10, { hands: true, maxWait: 1440, ahead: "eve" })]]) });
  await expect.poll(async () => !!(await doc(page)).schedule).toBe(true);
  await act(page, "meal-menu").click();
  await act(page, "calendar").click();
  const [file] = await Promise.all([page.waitForEvent("download"), act(page, "save-calendar").click()]);
  expect(file.suggestedFilename()).toBe("dinner.ics");
  const { readFileSync } = await import("node:fs");
  const text = readFileSync(await file.path(), "utf8");
  expect(text).toContain("SUMMARY:Pigs: Wrap");
  expect(text).toContain("DTSTART:20261225T140000Z");
});

test("a meal is there offline before it's been opened, and a slow start isn't a deletion", async ({ page, browser, browserName }) => {
  const id = await seed(page, { name: `Soon ${browserName}`, serveAt: "2099-12-25T14:00", dishes: dishes(["r", "Soup", [stage("r1", "Stir", 15, { hands: true })]]) });
  const context = await browser.newContext({ serviceWorkers: browserName === "webkit" ? "block" : "allow" });
  const other = await context.newPage();
  await other.route(`**/api/docs/${id}*`, async (r) => { await new Promise((go) => setTimeout(go, 700)); await r.continue(); });
  await other.goto(`/#/m/${id}/cook`);
  await expect(other.locator(".empty")).toHaveText("Getting this meal…");
  await expect(other.locator("h1")).toHaveText(`Soon ${browserName}`);
  await other.evaluate(() => localStorage.clear());
  await other.goto("/#/");
  await other.reload();
  await expect.poll(() => other.evaluate((k) => !!localStorage.getItem(k), "dt:doc:" + id), { timeout: 15000 }).toBe(true);
  await context.setOffline(true);
  await other.locator(".meal", { hasText: `Soon ${browserName}` }).click();
  await expect(other.locator("h1")).toHaveText(`Soon ${browserName}`);
  await other.goto("/#/m/nosuchmeal/cook");
  await expect(other.locator(".empty")).toContainText("isn't on this phone yet");
  await context.setOffline(false);
  await context.close();
  await op(page, id, { p: ["name"], v: "Done with" });
  await page.request.delete(`/api/docs/${id}`);
});
