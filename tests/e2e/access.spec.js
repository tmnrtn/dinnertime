/* Every page and sheet, in light and dark, against axe's rules for WCAG 2.2 AA. What a scan can't see (what's announced, where the
 * focus goes, the arrow keys in the chart) is in during.spec.js. */
import AxeBuilder from "@axe-core/playwright";
import { test as base, expect, act, tab, seed, stage, oven, dishes, claude } from "./helpers.js";

// axe runs scripts of its own in the page, which the Content-Security-Policy would refuse
const test = base.extend({ bypassCSP: true });
const min = (hm) => new Date(`2026-12-25T${hm}:00Z`).getTime() / 60000;

for (const colorScheme of ["light", "dark"]) test(`nothing a scan can find wrong, in ${colorScheme}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });       // a sheet that is still fading in has no contrast yet
  await claude(page);
  await page.request.post("/api/settings", { data: { nimblist_key: "nbl_test", ntfy_topic: "dinner" } });
  await page.clock.install({ time: new Date("2026-12-25T12:30:00Z") });
  const scan = async (where) => {
    // Bars in the chart are as long as the job is. A tap within 24px counts, the arrows reach every one, and the run sheet says the same.
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"]).exclude(".gantt .gb").analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`), where).toEqual([]);
  };
  const close = async () => { await act(page, "close").first().click(); await expect(page.locator("#sheet")).toBeHidden(); };
  const list = dishes(["j", "Joint", [oven("j1", "Roast", 120, 160, { check: { temp: 75, text: "" } }), stage("j2", "Rest", 20)], { main: true, contains: ["meat"], lib: "beef", kg: 2 }],
    ["p", "Parsnips", [stage("p1", "Peel", 20, { hands: true, ahead: "eve", maxWait: 1440 }), oven("p2", "Roast", 40, 180, { maxWait: 0 })], { recipe: { yields: "Serves 4", ingredients: ["2 parsnips"], method: ["Roast."] } }]);
  const diets = { a: { id: "a", name: "Ann", need: "vegetarian", order: 1 } };
  await seed(page, { cooks: 2, names: { 1: "Tom", 2: "Sam" }, dishes: list, diets });
  for (const t of ["Dishes", "Kitchen", "Plan", "Cook"]) { await tab(page, t); await scan(t); }
  await tab(page, "Dishes");
  await page.locator(".dish").first().click();
  await page.locator(".needs > summary").first().click();
  await page.locator("summary", { hasText: "Contains" }).click();
  await scan("the dish editor");
  await close();
  await act(page, "add-dish").click();
  await expect(page.locator("#recipes")).toContainText("Leek");
  await scan("adding a dish");
  await act(page, "paste").click();
  await scan("pasting a recipe");
  await close();
  await act(page, "meal-menu").click();
  await scan("the menu");
  await act(page, "share-meal").click();
  await expect(page.locator("#sharing")).not.toContainText("Finding out");
  await scan("sharing");
  await close();
  await act(page, "meal-menu").click();
  await act(page, "copy-meal").click();
  await scan("copying");
  await close();
  await page.getByRole("link", { name: "Shopping list" }).click();
  await scan("shopping");
  await act(page, "to-nimblist").click();
  await expect(page.locator("#send-form")).toBeVisible();
  await scan("sending the list");
  await close();
  await seed(page, { cooks: 2, names: { 1: "Tom", 2: "Sam" }, dishes: list, diets, live: { startedAt: min("08:00"), stages: { j1: { s: min("11:30"), res: "oven" } }, dials: { oven: { t: 160, at: min("11:00") } }, timers: { t: { id: "t", name: "Eggs", s: min("12:20"), min: 5 } } } }, "cook");
  await scan("cooking");
  await act(page, "times").click();
  await scan("changing the times");
  await close();
  await act(page, "read").first().click();
  await scan("a job's instructions");
  await close();
  await page.getByRole("link", { name: "Kitchen display" }).click();
  await expect(page.locator(".display")).toBeVisible();
  await scan("the kitchen display");
  for (const where of ["/#/", "/#/settings", "/#/kitchen", "/#/dishes"]) { await page.goto(where); await expect(page.locator("h1")).toBeVisible(); await page.waitForTimeout(200); await scan(where); }
  await page.goto("/#/settings");
  await act(page, "new-password").click();
  await scan("changing the password");
  await close();
  const { token } = await (await page.request.post("/api/users", { data: {} })).json();
  await page.reload();
  await expect(act(page, "drop-link").first()).toBeVisible();
  await scan("somebody invited");
  await act(page, "invite").click();
  await act(page, "make-invite").click();
  await expect(page.locator("#secret")).toBeVisible();
  await scan("an invitation");
  await close();
  await page.goto(`/#/join/${token}`);
  await expect(page.getByRole("heading", { name: "You're invited" })).toBeVisible();
  await scan("joining");
  await page.request.post("/api/settings", { data: { ntfy_topic: "" } });
});
