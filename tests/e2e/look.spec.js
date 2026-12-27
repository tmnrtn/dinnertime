/* What the design review of December 2026 settled: what comes first, what's in reach, and nothing lost or hidden. */
import { test, expect, act, tab, newMeal, addDish, seed, stage, oven, dishes, doc, claude } from "./helpers.js";

const at = (hm) => new Date(`2026-12-25T${hm}:00Z`);
const min = (hm) => at(hm).getTime() / 60000;
const live = (o = {}) => ({ startedAt: min("08:00"), stages: {}, dials: {}, timers: {}, ...o });
const peas = () => dishes(["p", "Peas", [stage("p1", "Shell", 10, { hands: true, note: "Into cold water as you go, or they dry out while they wait." }), stage("p2", "Boil", 10, { uses: "hob", space: 1 })]]);

test("running late, the first job is on the screen, with the time still in view after scrolling", async ({ page }) => {
  await claude(page);
  await page.clock.install({ time: at("13:50") });
  await seed(page, { live: live(), cooks: 2, dishes: peas() }, "cook");
  await expect(page.locator(".behind")).toBeVisible();
  await expect(page.locator(".cookhead")).toHaveClass(/late/);
  await expect(page.locator(".do .overdue")).toContainText("Due 15 min ago");
  const start = page.locator('.do [data-act="start"]').first();
  const clear = () => page.evaluate(() => { const b = document.querySelector('.do [data-act="start"]').getBoundingClientRect(); return document.querySelector(".dock").getBoundingClientRect().top - b.bottom; });
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect.poll(clear).toBeGreaterThan(0);
  await expect(page.locator("#unlock")).toBeVisible();
  // whose phone it is, is asked under what there is to do, and once
  const above = () => page.evaluate(() => document.querySelector(".iam").getBoundingClientRect().top < document.querySelector(".next").getBoundingClientRect().top);
  expect(await above()).toBe(true);
  await page.getByRole("group", { name: "Whose phone is this?" }).getByRole("button", { name: "Everyone" }).click();
  expect(await above()).toBe(false);
  await expect(page.locator("#unlock")).toBeHidden();          // that tap turned sounds on
  await page.evaluate(() => scrollTo(0, 1e6));
  await expect(page.locator(".cookhead .time").first()).toBeInViewport();
  await expect(act(page, "timer")).toBeInViewport();
});

test("an alarm shows over an open sheet, and can be tapped there", async ({ page }) => {
  await page.clock.install({ time: at("13:30") });
  const id = await seed(page, { live: live(), dishes: peas() }, "cook");
  await tab(page, "Plan");
  await act(page, "meal-menu").click();
  await page.clock.runFor("05:05");
  await expect(page.locator("#toast")).toContainText("Peas: Shell");
  await page.locator("#toast").getByRole("button", { name: "Open" }).click();
  await expect(page).toHaveURL(new RegExp(`${id}/cook$`));
  await expect(page.locator("#sheet")).toBeHidden();
});

test("closing the dish editor doesn't lose what was typed", async ({ page }) => {
  await seed(page, { dishes: peas() });
  await page.locator(".dish").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#sheet")).toBeHidden();
  await expect(page.locator("#toast")).not.toHaveClass(/on/);
  await page.locator(".dish").click();
  await page.locator('[data-s="1"][data-f="min"]').fill("25");
  await page.keyboard.press("Escape");
  await expect(page.locator("#toast")).toContainText("Your changes to Peas weren't saved");
  expect((await doc(page)).dishes.p.stages[1].min).toBe(10);
  await page.locator("#toast").getByRole("button", { name: "Go back" }).click();
  await expect(page.locator('[data-s="1"][data-f="min"]')).toHaveValue("25");
  await act(page, "save-dish").click();
  await expect.poll(async () => (await doc(page)).dishes.p.stages[1].min).toBe(25);
  await expect(page.locator("#toast")).toHaveText("Saved");
});

test("a stage's settings unfold, stay put when they change, and say what they are", async ({ page }) => {
  await seed(page, { dishes: dishes(["p", "Pie", [stage("p1", "Mix", 10, { hands: true }), stage("p2", "Chill", 30), stage("p3", "Cool", 30), oven("p4", "Bake", 40, 180)]]) });
  await page.locator(".dish").click();
  const last = page.locator(".stage").nth(3);
  await expect(last.locator(".needs > summary")).toHaveText("Oven, 180°C fan, 1 shelf");
  await expect(page.locator('[data-s="3"][data-f="uses"]')).toBeHidden();
  await last.locator(".needs > summary").click();
  await page.locator('[data-s="3"][data-f="temp"]').fill("200");
  await page.locator('[data-s="3"][data-f="space"]').fill("2");
  await expect(last.locator(".needs > summary")).toHaveText("Oven, 200°C fan, 1 shelf");
  await page.locator('[data-s="3"][data-f="hands"]').click();
  await expect(last.locator(".needs > summary")).toHaveText("Oven, 200°C fan, 2 shelves, hands-on");
  await expect(last).toContainText("220°C in a conventional oven");
  await expect(page.locator('[data-s="3"][data-f="hands"]')).toBeInViewport();       // it used to jump back to the top
  await expect(page.locator('[data-s="3"][data-f="hands"]')).toBeFocused();
});

test("when a dish is ready, in words", async ({ page }) => {
  await seed(page, { dishes: peas() });
  await page.locator(".dish").click();
  const amount = page.locator('[data-d="amount"]'), unit = page.locator('[data-d="unit"]');
  await expect(amount).toBeHidden();
  await unit.selectOption({ label: "min after serving" });
  await expect(amount).toHaveValue("30");
  await amount.fill("45");
  await act(page, "save-dish").click();
  await expect.poll(async () => (await doc(page)).dishes.p.readyBefore).toBe(-45);
  await expect(page.locator(".dish")).toContainText("Ready 45 min after the meal");
  await page.locator(".dish").click();
  await unit.selectOption({ label: "With the meal" });
  await act(page, "save-dish").click();
  await expect.poll(async () => (await doc(page)).dishes.p.readyBefore).toBe(0);
});

test("tapping a bar, or just beside it, says what it is", async ({ page }) => {
  await seed(page, { dishes: peas() }, "plan");
  const bar = page.locator(".gb").first();
  await bar.click();
  await expect(page.locator(".picked")).toContainText("Peas: Shell");
  await expect(page.locator(".picked")).toContainText("13:35 to 13:45");
  await bar.click();
  await expect(page.locator(".picked")).toContainText("Tap a bar");
  const b = await bar.boundingBox();
  await page.mouse.click(b.x - 8, b.y + b.height / 2);
  await expect(page.locator(".picked")).toContainText("Peas: Shell");
  await page.locator(".picked").getByRole("button", { name: "Edit dish" }).click();
  await expect(page.locator('[data-d="name"]')).toHaveValue("Peas");
});

test("home puts what's coming up first, and keeps what's over apart", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-23T10:00:00Z") });
  const [ago, year, day] = ["Long ago", "New Year", "The day itself"].map((n) => `${n} ${test.info().project.name}`);      // both browsers share a server
  await seed(page, { name: ago, serveAt: "2026-11-01T14:00" });
  await seed(page, { name: year, serveAt: "2027-01-01T14:00" });
  await seed(page, { name: day });
  await page.goto("/#/");
  await expect(page.locator(".meal", { hasText: day })).toContainText("in 2 days");
  const names = await page.locator(".meal b").allTextContents();
  expect(names.indexOf(day)).toBeLessThan(names.indexOf(year));
  expect(names.indexOf(year)).toBeLessThan(names.indexOf(ago));
  await expect(page.locator(".meal", { hasText: ago })).toContainText("52 days ago");
});

test("every button and field is big enough to press, and nothing runs off a small phone", async ({ page }) => {
  await claude(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.clock.install({ time: at("12:58") });
  await newMeal(page, { name: "Christmas", starter: true });
  await addDish(page, "peas", "Peas");
  const check = async (where) => {
    const { small, over } = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll("button, .btn, select, input:not([type=checkbox], [type=file]), summary")].filter((e) => e.checkVisibility() && !e.matches(".gb, .link"))
        .map((e) => [e.dataset.act || e.className || e.name || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5 || r.width < 43.5).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`),
    }));
    expect(small, where).toEqual([]);
    expect(over, where).toBeLessThanOrEqual(0);
  };
  for (const t of ["Dishes", "Kitchen", "Plan", "Cook"]) { await tab(page, t); await check(t); }
  await act(page, "start-cooking").click();
  await check("cooking");
  await tab(page, "Dishes");
  await page.locator(".dish").first().click();
  await page.locator(".needs > summary").nth(1).click();
  await check("the dish editor");
  await act(page, "close").first().click();
  await page.request.post("/api/users", { data: {} });
  await page.goto("/#/settings");
  await expect(act(page, "drop-link").first()).toBeVisible();
  await check("settings, with an invitation");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await check("signing in");
});
