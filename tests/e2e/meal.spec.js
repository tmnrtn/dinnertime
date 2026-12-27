import { test, expect, tab, act, newMeal, addDish, synced, doc, aiStage, runSettled } from "./helpers.js";

test("suggested timings fill in, can be edited, and are kept", async ({ page }) => {
  await newMeal(page, { name: "Sunday" });
  await act(page, "add-dish").click();
  await page.fill("#find", "turkey");
  await page.getByRole("button", { name: "Roast turkey", exact: true }).click();
  const roast = page.locator('[data-s="1"][data-f="min"]');
  await expect(roast).toHaveValue("200");                    // 5 kg at 40 min/kg
  await page.fill('[data-d="kg"]', "7");
  await act(page, "resuggest").click();
  await expect(roast).toHaveValue("245");                    // 7 kg at 35 min/kg
  await roast.fill("230");
  await act(page, "save-dish").click();
  await expect(page.locator(".dish")).toContainText("3 h 50 min");
  await synced(page);
  await page.reload();
  await expect(page.locator(".dish")).toContainText("3 h 50 min");
  await page.locator(".dish").click();
  await expect(roast).toHaveValue("230");
});

test("a dish that isn't in the library, saved for next time", async ({ page }) => {
  await newMeal(page, { name: "Odd" });
  await act(page, "add-dish").click();
  await page.fill("#find", "Zebra pie");
  await page.getByRole("button", { name: "Oven", exact: true }).click();
  await act(page, "save-mine").click();
  await act(page, "save-dish").click();
  await expect(page.locator(".dish")).toContainText("Zebra pie");
  await act(page, "add-dish").click();
  await expect(page.locator("#found")).toContainText("Your dishes");
});

test("a whole Christmas dinner plans, fits the screen, and prints a run sheet", async ({ page }) => {
  await newMeal(page, { name: "Christmas", starter: true });
  for (const t of ["Dishes", "Kitchen", "Plan", "Cook"]) {
    await tab(page, t);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), t).toBeLessThanOrEqual(0);
  }
  await tab(page, "Plan");
  await expect(page.locator(".runsheet")).toContainText("Turn Main oven on to 160°C");
  await page.getByRole("button", { name: "By equipment" }).click();
  await expect(page.locator(".gantt")).toContainText("Hob");
  // a conventional oven's dial reads 20 higher
  await tab(page, "Kitchen");
  await page.locator('[data-f="fan"]').selectOption({ label: "Conventional" });
  await page.locator("h1").click();
  await tab(page, "Plan");
  await expect(page.locator(".runsheet")).toContainText("Turn Main oven on to 180°C");
});

test("cooking: steps come up, timers run and ring, and a delay can be re-planned", async ({ page, context }) => {
  await page.clock.install({ time: new Date("2026-12-25T12:20:00Z") });
  await newMeal(page, { name: "Live" });
  await addDish(page, "parsnip", "Roast parsnips");          // 10 prep, 40 roast, 10 to dish up, for 14:00
  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await expect(page.locator(".calm")).toContainText("Next at 12:55");
  await page.clock.runFor("35:30");                           // 12:55:30
  const now = page.getByRole("region", { name: "Do now" });
  await expect(now).toContainText("Turn Main oven on to 180°C");
  await expect(now).toContainText("Peel and cut");
  await now.locator(".do", { hasText: "Turn Main oven" }).getByRole("button", { name: "Done" }).click();
  await now.locator(".do", { hasText: "Peel and cut" }).getByRole("button", { name: "Start" }).click();
  await expect(page.locator(".run .count")).toHaveText(/^(10:00|9:5\d)$/);
  await expect(now).not.toContainText("Turn Main oven");

  await page.clock.runFor("30:00");                           // 13:25: should have gone in at 13:10
  await expect(page.locator(".run")).toHaveClass(/over/);
  await expect(page.locator(".behind")).toContainText("behind");
  // an overdue timer mustn't redraw the page every second, or taps get lost. Offline, because at this speed requests
  // time out now and then, and the page redraws to say so
  await context.setOffline(true);
  await page.clock.runFor(5000);
  await expect(page.locator(".offline")).toBeVisible();
  await runSettled(page, 61_000 - (await page.evaluate(() => Date.now() % 60000)));
  await page.locator(".run").evaluate((el) => { el.dataset.same = "1"; });
  await runSettled(page, 20_000);
  await expect(page.locator(".run")).toHaveAttribute("data-same", "1");
  await context.setOffline(false);
  await now.locator(".do", { hasText: "Roast parsnips: Roast" }).getByRole("button", { name: "Start" }).click();
  await expect(page.locator(".run")).toHaveCount(1);          // starting the roast finished the prep
  await page.clock.runFor("39:50");
  await page.clock.runFor("00:20");
  await expect(page.locator("#toast")).toContainText("Roast parsnips: Roast time is up");
  await act(page, "ext").click();
  await expect(page.locator(".run .count")).toHaveText(/^4:|^5:00/);
  await page.locator(".run").getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();     // oven off
  await act(page, "served").click();
  await expect(page.locator("main")).toContainText("Everything's done");
});

test("running late: the adjusted plan moves dinner and is applied only when accepted", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-25T13:20:00Z") });
  await newMeal(page, { name: "Late" });
  await addDish(page, "parsnip", "Roast parsnips");
  await tab(page, "Plan");
  await expect(page.locator("main")).toContainText("could be ready at 14:25");
  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await act(page, "replan").click();
  await expect(page.locator("#sheet")).toContainText("Dinner moves 25 min later, to 14:25");
  await act(page, "close").last().click();
  await expect(page.locator(".cookhead")).toContainText("14:00");
  await act(page, "replan").click();
  await act(page, "accept-plan").click();
  await expect(page.locator(".cookhead")).toContainText("14:25");
  await expect(page.locator(".behind")).toHaveCount(0);
});

test("two devices share a meal, and offline edits sync later", async ({ page, context, browser, browserName }) => {
  test.skip(browserName === "webkit", "Playwright's WebKit can't serve a page from its service worker while offline");
  await newMeal(page, { name: "Shared" });
  await addDish(page, "peas", "Peas");
  await synced(page);
  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await expect(other.locator(".dish")).toHaveCount(1);

  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("dinnertime-v1")).keys()).length)).toBeGreaterThan(9);
  await context.setOffline(true);
  await page.reload();                                        // from the service worker
  await addDish(page, "gravy", "Gravy");
  await expect(page.locator(".offline")).toContainText("will sync");
  await other.locator('[data-act="add-dish"]').click();
  await other.fill("#find", "mash");
  await other.getByRole("button", { name: "Mashed potato" }).click();
  await other.locator('[data-act="save-dish"]').click();
  await context.setOffline(false);
  await expect(page.locator(".dish")).toHaveCount(3, { timeout: 15_000 });
  await expect(other.locator(".dish")).toHaveCount(3, { timeout: 15_000 });
  await expect(page.locator(".offline")).toHaveCount(0);
  // the merged plan has every stage of every dish, on both
  for (const p of [page, other]) await expect.poll(async () => { const m = await doc(p); return Object.values(m.dishes).flatMap((d) => d.stages).filter((st) => !m.schedule.items[st.id]).length; }, { timeout: 15_000 }).toBe(0);
  await other.context().close();
});

test("Claude: timings for a dish, and plan changes applied only when accepted", async ({ page }) => {
  let result;
  await page.route("**/api/settings", async (r) => { const res = await r.fetch(); r.fulfill({ response: res, json: { ...(await res.json()), ai_key: { set: true, source: "app" } } }); });
  await page.route("**/api/ai/**", (r) => r.fulfill({ json: r.request().method() === "POST" ? { job: "j" } : { state: "done", result } }));
  await newMeal(page, { name: "Clever" });
  await act(page, "add-dish").click();
  result = { name: "Venison <b>haunch</b>", ready_before: 0, comment: "Assumed medium.", stages: [aiStage("Roast", 70, { uses: "oven", space: 1, temp_fan_c: 170 }), aiStage("Rest", 20)] };
  await page.fill("#ai-dish", "venison");
  await act(page, "ai-dish").click();
  await expect(page.locator(".aside")).toContainText("Assumed medium");
  await expect(page.locator('[data-s="0"][data-f="temp"]')).toHaveValue("170");
  await act(page, "save-dish").click();
  await expect(page.locator(".dish b")).toHaveText("Venison <b>haunch</b>");

  await tab(page, "Plan");
  const id = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("dt:doc:" + location.hash.split("/")[2])).doc.dishes)[0]);
  result = { reply: "Rest it longer.", changes: [{ dish_id: id, reason: "Juicier.", name: "Venison", ready_before: 0, stages: [aiStage("Roast", 70, { uses: "oven", space: 1, temp_fan_c: 170 }), aiStage("Rest", 40)] }] };
  await act(page, "ask").click();
  await page.fill("#ask-text", "Improve it");
  await act(page, "send-ask").click();
  await expect(page.locator(".chat")).toContainText("Rest it longer.");
  await expect(page.locator(".gantt")).toContainText("haunch");
  await act(page, "apply-change").click();
  await expect(page.locator(".change")).toContainText("Applied");
  await act(page, "close").first().click();
  await expect(page.locator(".gantt .gr")).toHaveText(["Venison", "Dish up"].map((t) => new RegExp("^" + t)));
  await expect(page.locator(".gantt")).not.toContainText("haunch");
});
