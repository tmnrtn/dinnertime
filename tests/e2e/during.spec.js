/* Putting things right while cooking, stopping and carrying on, the thermometer, the display, and whether a phone's ready. */
import { test, expect, act, tab, seed, stage, oven, dishes, doc, op, synced, runSettled } from "./helpers.js";

const at = (hm, day = 25) => new Date(`2026-12-${day}T${hm}:00Z`);
const min = (hm) => at(hm).getTime() / 60000;
const live = (o = {}) => ({ startedAt: min("08:00"), stages: {}, dials: {}, timers: {}, ...o });
const joint = (o = {}) => dishes(["j", "Joint", [oven("j1", "Roast", 120, 160, { check: { temp: 75, text: "" }, ...o }), stage("j2", "Rest", 20)]]);
const undo = (page) => page.locator("#toast").getByRole("button", { name: "Undo" }).click();

test("started twenty minutes ago, and done at ten to: said without Claude", async ({ page }) => {
  await page.clock.install({ time: at("12:00") });
  await seed(page, { live: live({ dials: { oven: { t: 160, at: 1 } } }), dishes: joint() }, "cook");
  await act(page, "start").first().click();
  await page.locator("#toast").getByRole("button", { name: "Earlier?" }).click();
  await page.getByRole("button", { name: "Started 20 min earlier" }).click();
  await expect(page.locator(".run .count")).toHaveText(/^1:(40:00|39:5\d)$/);
  await act(page, "times").click();
  await page.locator('[name="end"]').fill("13:50");
  await act(page, "save-times").click();
  await expect(page.locator(".run")).toContainText("until 13:50");
  expect((await doc(page)).alerts.find((a) => a.id === "j1-end").at / 60000).toBe(min("13:50"));
  await page.locator('[data-act="set-oven"]').click();
  await page.locator('[name="t"]').fill("190");
  await act(page, "oven-on").click();
  await expect(page.locator("main")).toContainText("Main oven: 190°C");
  await page.locator("summary", { hasText: "Done (" }).click();
  await page.clock.runFor("02:00");
  await act(page, "undo-dial").click();                  // it stays open while the page moves on
  await expect(page.locator("main")).toContainText("Main oven: 160°C");
});

test("served, an oven step and a timer can each be taken back", async ({ page }) => {
  await page.clock.install({ time: at("13:40") });
  await seed(page, { dishUp: 10, live: live({ timers: { t: { id: "t", name: "Eggs", s: min("13:35"), min: 10 } } }), dishes: dishes(["p", "Peas", [oven("p1", "Bake", 5, 180)]]) }, "cook");
  const alarms = async () => (await doc(page)).alerts.map((a) => a.id).sort();
  await expect.poll(alarms).toContain("dish-up");
  const before = await alarms();
  await act(page, "served").first().click();
  await expect.poll(alarms).not.toContain("dish-up");
  await undo(page);
  await expect.poll(alarms).toEqual(before);
  await act(page, "del-timer").click();
  await expect(page.locator(".run", { hasText: "Eggs" })).toHaveCount(0);
  await undo(page);
  await expect(page.locator(".run", { hasText: "Eggs" })).toHaveCount(1);
  await page.locator('[data-act="dial"]').first().click();
  await expect.poll(async () => (await doc(page)).live.dials.oven?.t).toBe(180);
  await undo(page);
  await expect.poll(async () => (await doc(page)).live.dials.oven).toBeUndefined();
});

test("stopped for now, and carried on with the roast still going", async ({ page }) => {
  await page.clock.install({ time: at("11:40") });
  await seed(page, { live: live({ dials: { oven: { t: 160, at: 1 } }, stages: { j1: { s: min("11:35"), res: "oven" } } }), dishes: joint() }, "cook");
  const before = (await doc(page)).schedule;
  await act(page, "end-cooking").click();
  await act(page, "pause").click();
  await expect(page.locator(".hero")).toContainText("Stopped for now");
  expect((await doc(page)).live).toBeNull();
  await page.clock.runFor("20:00");
  await act(page, "resume").click();
  await expect(page.locator(".run")).toContainText("until 13:35");
  expect((await doc(page)).schedule.serve).toBe(before.serve);
  expect((await doc(page)).live.dials.oven.t).toBe(160);
  // stopped by mistake
  await act(page, "end-cooking").click();
  await act(page, "finish").click();
  await expect(page.locator(".after")).toBeVisible();
  await undo(page);
  await expect(page.locator(".run")).toContainText("until 13:35");
  expect((await doc(page)).cooked).toBeFalsy();
});

test("the thermometer: not yet, by as much as it says, and never done on its say-so", async ({ page }) => {
  await page.clock.install({ time: at("13:00") });
  await seed(page, { live: live({ dials: { oven: { t: 160, at: 1 } }, stages: { j1: { s: min("11:35"), res: "oven" } } }), dishes: joint() }, "cook");
  await act(page, "times").click();
  await page.locator("#reading").fill("40");
  await act(page, "log-reading").click();
  await expect(page.locator("[data-estimate]")).toContainText("Not enough to go on yet");
  await act(page, "close").first().click();
  await page.clock.runFor("30:00");
  await page.locator(".run").getByRole("button", { name: "Done" }).click();
  await page.locator("#reading").fill("58");
  await expect(act(page, "not-yet")).toHaveText("Not yet, +40 min");         // from now
  await act(page, "not-yet").click();
  await expect(page.locator(".run")).toContainText("58°C at 13:30, so about 14:00 to 14:10");
  await expect(page.locator(".run")).toContainText("until 14:10");
  await expect(page.locator(".behind")).toBeVisible();
  expect(Object.values((await doc(page)).live.temps.j1).map((x) => x.t)).toEqual([40, 58]);
});

test("a reminder partway through a stage waits on the Plan and Cook tabs until it's done", async ({ page }) => {
  await page.clock.install({ time: at("12:04") });
  const id = await seed(page, { live: live({ dials: { oven: { t: 160, at: 1 } }, stages: { j1: { s: min("11:35"), res: "oven" } } }), dishes: joint({ once: [{ at: 30, text: "take the <foil> off" }] }) }, "plan");
  const card = page.locator(".do", { hasText: "Take the <foil> off" }), row = page.locator(".rs-remind", { hasText: "take the <foil> off" });
  await expect(row).toBeVisible();
  await expect(card).toHaveCount(0);
  await runSettled(page, 65_000);          // measured below, so the page mustn't be going on and offline
  await expect(page.locator("#toast")).toContainText("Joint: take the <foil> off");
  await expect(card).toContainText("Due now");
  await runSettled(page, 240_000);                      // the message has gone, and this hasn't
  await expect(page.locator("#toast")).not.toHaveClass(/(^| )on( |$)/);
  await expect(card).toContainText("Due 4 min ago");
  await expect(card).toBeInViewport({ ratio: 1 });
  expect((await card.getByRole("button", { name: "Done" }).boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await tab(page, "Cook");
  await expect(card).toHaveCount(1);
  await page.goto(`/#/m/${id}/display`);
  await expect(page.locator(".job", { hasText: "take the <foil> off" }).getByRole("button", { name: "Done" })).toBeVisible();
  await page.goto(`/#/m/${id}/plan`);
  const before = (await doc(page)).schedule;
  await card.getByRole("button", { name: "Done" }).click();
  await expect(card).toHaveCount(0);
  await expect(row).toHaveClass(/done/);
  await undo(page);
  await expect(card).toHaveCount(1);
  await expect(row).not.toHaveClass(/done/);
  await card.getByRole("button", { name: "Done" }).click();
  await tab(page, "Cook");
  await expect(page.locator(".run")).toContainText("Roast");
  await expect(card).toHaveCount(0);
  await synced(page);
  await page.reload();                                   // and the server has it, for the other phones
  await expect(page.locator(".run")).toContainText("Roast");
  await expect(card).toHaveCount(0);
  expect((await doc(page)).schedule).toEqual(before);
});

test("a pending job's instructions can be read, and put away, without starting it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 664 });
  await page.clock.install({ time: at("12:00") });
  const list = { ...joint(), ...dishes(["s", "Sprouts", [stage("s1", "Fry", 15, { uses: "hob", space: 1, note: "Hot pan.", how: ["Melt the <butter>.", "Toss them."], once: [{ at: 5, text: "add the nuts" }] })], { recipe: { feeds: 3, yields: "Serves 3", ingredients: ["100g butter"], method: ["Fry."] } }]) };
  const id = await seed(page, { live: live({ dials: { oven: { t: 160, at: 1 } }, stages: { j1: { s: min("11:35"), res: "oven" } } }), dishes: list }, "plan");
  const before = await doc(page), sheet = page.locator("#sheet");
  const read = async () => {
    await expect(sheet).toContainText("Sprouts: Fry");
    await expect(sheet.locator(".steps").first()).toContainText("Melt the <butter>.");
    await expect(sheet).toContainText("5 min in: add the nuts");
  };
  await page.locator('.gb[data-id="s1"]').click();
  await page.locator(".picked").getByRole("button", { name: "Instructions" }).click();
  await read();
  await sheet.locator("summary", { hasText: "Recipe" }).click();
  await expect(sheet.locator(".ingredients")).toContainText("200g butter");
  await act(page, "as-written").click();                 // it changes where it is, and stays open
  await expect(sheet.locator(".ingredients")).toContainText("100g butter");
  await act(page, "as-written").click();
  await expect(sheet.locator(".ingredients")).toContainText("200g butter");
  await act(page, "close").first().click();
  await expect(sheet).toBeHidden();
  await page.locator(".rs-start", { hasText: "Sprouts" }).getByRole("button", { name: "Instructions" }).click();
  await read();
  await page.keyboard.press("Escape");
  await tab(page, "Cook");
  await page.locator(".next li", { hasText: "Sprouts: Fry" }).getByRole("button", { name: "Instructions" }).click();
  await read();
  await act(page, "close").first().click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const after = await doc(page);
  expect([after.live.stages, after.schedule]).toEqual([before.live.stages, before.schedule]);
  expect(page.url()).toContain(id);
});

test("the kitchen display: what to do, every timer and the time, all in view", async ({ page }) => {
  await page.clock.install({ time: at("12:30") });
  const timers = Object.fromEntries([1, 2, 3].map((k) => [`t${k}`, { id: `t${k}`, name: `Timer ${k}`, s: min("12:25"), min: 10 * k }]));
  const list = { ...joint(), ...dishes(["p", "Potatoes", [stage("p1", "Peel", 90, { hands: true })]], ["q", "Peas", [stage("q1", "Boil", 60, { uses: "hob", space: 1 })]]) };
  const id = await seed(page, { live: live({ dials: { oven: { t: 160, at: 1 } }, stages: { j1: { s: min("11:35"), res: "oven" }, q1: { s: min("12:20"), res: "hob" } }, timers }), dishes: list }, "cook");
  await page.getByRole("link", { name: "Kitchen display" }).click();
  for (const size of [{ width: 1180, height: 820 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(size);
    await expect(page.locator(".job b").first()).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".going li")).toHaveCount(5);
    for (const li of await page.locator(".going li").all()) await expect(li).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".display header .time").nth(1)).toHaveText("14:00");
    expect((await page.locator(".display header").boundingBox()).y).toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.clock.runFor("05:10");
  await expect(page.locator(".going li", { hasText: "Timer 1" })).toHaveClass(/over/);
  await page.locator(".job").getByRole("button", { name: "Start" }).first().click();
  await expect.poll(async () => !!(await doc(page)).live.stages.p1).toBe(true);
  await page.getByRole("link", { name: "Back to the Cook tab" }).click();
  await expect(page).toHaveURL(new RegExp(`${id}/cook$`));
});

test("is this phone ready? What's missing is listed, and then it's one line", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "Notification", { value: { permission: window.name === "granted" ? "granted" : "denied" }, configurable: true });
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => ({ addEventListener() {}, release() {} }) }, configurable: true });
    Object.defineProperty(window, "caches", { value: { match: async () => ({}) }, configurable: true });
  });
  await page.request.post("/api/settings", { data: { ntfy_topic: "dinner" } });
  await page.clock.install({ time: at("08:00") });
  await seed(page, { dishes: joint() }, "cook");
  await expect(page.locator(".readybox")).toContainText("Notifications are blocked");
  await expect(page.locator(".readybox")).toContainText("Play the alarm");
  await act(page, "hear").click();
  await act(page, "try-ntfy").click();
  await act(page, "arrived").click();
  await page.evaluate(() => { window.name = "granted"; });
  await page.reload();
  await expect(page.locator(".ready")).toHaveText("This phone is ready.");
  await expect(page.locator(".readybox")).toHaveCount(0);
  await page.request.post("/api/settings", { data: { ntfy_topic: "" } });
});

test("pressing Done moves on to what's next, and says so to a screen reader", async ({ page }) => {
  await page.clock.install({ time: at("13:40") });
  await seed(page, { live: live(), dishes: dishes(["p", "Peas", [stage("p1", "Shell", 10, { hands: true }), stage("p2", "Boil", 10, { uses: "hob", space: 1 })]]) }, "cook");
  await expect(page.locator("#say")).toHaveText("Do now: Peas: Shell");
  await page.locator(".do").getByRole("button", { name: "Already done" }).press("Enter");
  await expect(page.locator("#say")).not.toHaveText("Do now: Peas: Shell");
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  await tab(page, "Plan");
  // the chart is one stop, and the arrows move inside it
  await expect(page.locator('.gb[tabindex="0"]')).toHaveCount(1);
  await page.locator('.gb[tabindex="0"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".gb").nth(1)).toBeFocused();
  await synced(page);
});

test("an alarm going off doesn't take away an Undo", async ({ page }) => {
  await page.clock.install({ time: at("13:40") });
  await seed(page, { live: live({ timers: { a: { id: "a", name: "Eggs", s: min("13:35"), min: 20 }, b: { id: "b", name: "Plates", s: min("13:35"), min: 5.05 } } }), dishes: joint() }, "cook");
  await page.locator(".run", { hasText: "Eggs" }).getByRole("button", { name: "Done" }).click();
  await page.clock.runFor("00:05");
  await expect(page.locator("#toast")).toContainText("Plates: time is up. Eggs: done");
  await undo(page);
  await expect(page.locator(".run", { hasText: "Eggs" })).toHaveCount(1);
});

test("a tap that's slow to arrive isn't lost to a redraw", async ({ page }) => {
  await page.clock.install({ time: at("12:00") });
  const id = await seed(page, { live: live({ dials: { oven: { t: 160, at: 1 } } }), dishes: joint() }, "cook");
  const start = page.locator('.do [data-act="start"], .next [data-act="start"]').first();
  await expect(start).toBeVisible();
  // the finger has lifted, something changes on another phone, and only then does the click come
  await page.evaluate(() => { window.tapped = document.querySelector('.do [data-act="start"], .next [data-act="start"]'); for (const t of ["pointerdown", "pointerup"]) window.tapped.dispatchEvent(new PointerEvent(t, { bubbles: true })); });
  await op(page, id, { p: ["name"], v: "Renamed" });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.clock.runFor(200);
  await page.evaluate(() => { window.held = window.tapped.isConnected; window.tapped.click(); });
  expect(await page.evaluate(() => window.held)).toBe(true);
  await expect.poll(async () => !!(await doc(page)).live.stages.j1).toBe(true);
  await expect(page.locator("h1")).toHaveText("Renamed");
});
