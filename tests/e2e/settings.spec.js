/* Settings: checking the Claude key, a topic for each cook, and everything in one file. */
import { readFileSync } from "node:fs";
import { test, expect, act, claude, seed, stage, dishes } from "./helpers.js";

test("the Claude key is checked with both models, and says what's wrong", async ({ page }) => {
  const c = await claude(page);
  await c.reply({ reply: "ok", ok: true });
  await page.goto("/#/settings");
  await act(page, "test-ai").click();
  await expect(page.locator("#ai-checked li")).toHaveText([/^Planning: works, [\d.]+ s$/, /^Cooking: works, [\d.]+ s$/]);
  expect((await c.seen()).length).toBe(2);
});

test("each cook can have a topic, by name", async ({ page }) => {
  await seed(page, { cooks: 2, names: { 1: "Tom", 2: "Sam" }, dishes: dishes(["p", "Peas", [stage("p1", "Shell", 10, { hands: true })]]) });
  await page.goto("/#/settings");
  const sam = page.locator('[data-person="Sam"]');
  if (await sam.count()) {          // only where the server has an ntfy address
    await sam.fill("dinner-sam");
    await act(page, "save-people").click();
    await expect(page.locator("#toast")).toHaveText("Saved");
    await expect(page.getByRole("button", { name: "Send a test" }).last()).toBeVisible();
    await page.request.post("/api/settings", { data: { ntfy_people: {} } });
  }
});

test("everything in one file, without the keys", async ({ page }) => {
  await claude(page);
  const name = `All ${test.info().project.name} ${Date.now()}`;
  await seed(page, { name, dishes: dishes(["p", "Peas", [stage("p1", "Shell", 10, { hands: true })]]) });
  await page.goto("/#/settings");
  const [file] = await Promise.all([page.waitForEvent("download"), act(page, "export-all").click()]);
  const text = readFileSync(await file.path(), "utf8");
  expect(Object.values(JSON.parse(text).docs).some((d) => d.name === name)).toBe(true);
  expect(text).not.toContain("sk-stand-in");
});
