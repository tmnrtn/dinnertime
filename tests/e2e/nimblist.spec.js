/* Recipes from Nimblist, through the real server with claude.js answering for it. */
import { test, expect, act, tab, seed, stage, dishes, doc, claude, aiStage, synced } from "./helpers.js";

test("a recipe is found, read into stages, and there while cooking with no signal", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-25T12:00:00Z") });
  const id = await seed(page, { dishes: dishes(["p", "Peas", [stage("p1", "Boil", 10, { uses: "hob", space: 1 })]]) });
  await act(page, "add-dish").click();
  await page.getByRole("link", { name: "Connect Nimblist in Settings" }).click();
  await expect(page.locator("main")).toContainText("Your recipes on 127.0.0.1 then show up");
  await page.fill("#set-nimblist_key", "nbl_wrong");
  await page.locator('[data-act="save-setting"][data-id="nimblist_key"]').click();
  await act(page, "test-nimblist").click();
  await expect(page.locator("#toast")).toContainText("didn't accept the API token");
  await page.fill("#set-nimblist_key", "nbl_test");
  await page.locator('[data-act="save-setting"][data-id="nimblist_key"]').click();
  await expect(page.locator("#toast")).toHaveText("Saved");
  await act(page, "test-nimblist").click();
  await expect(page.locator("#toast")).toContainText("Connected: 9 recipes");

  await page.goto(`/#/m/${id}/dishes`);
  await act(page, "add-dish").click();
  await expect(act(page, "pick-recipe")).toHaveCount(6);
  await act(page, "all-recipes").click();
  await expect(act(page, "pick-recipe")).toHaveCount(9);
  await page.fill("#find", "pie");
  await expect(act(page, "pick-recipe")).toHaveText(["Leek <b>pie</b>"]);
  await act(page, "pick-recipe").click();
  await expect(page.locator(".aside")).toContainText("Check them against it below");
  await expect(page.locator(".aside")).toContainText("makes 4 servings, and you're 6");
  await expect(page.locator(".needs > summary").nth(2)).toHaveText("Oven, 180°C fan, 1 shelf");
  await expect(page.locator('[data-s="2"][data-f="min"]')).toHaveValue("40");
  expect(Object.keys((await doc(page)).dishes)).toEqual(["p"]);                 // nothing's added until it's accepted
  await act(page, "save-dish").click();
  await expect(page.locator(".dish", { hasText: "Leek <b>pie</b>" })).toContainText("From Nimblist");

  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await synced(page);
  await page.route("**/api/**", (r) => r.abort());
  await page.clock.runFor("45:00");
  const card = page.locator(".do", { hasText: "Leek <b>pie</b>" }).first();
  await card.locator("summary", { hasText: "Recipe" }).click();
  await expect(card.locator(".ingredients li")).toHaveText(["5 leeks", "750g <pastry>"]);         // for 6, from a recipe for 4
  await card.getByRole("button", { name: "Keep to the recipe's own, for 4" }).click();
  await expect(card.locator(".ingredients li")).toHaveText(["3 leeks", "500g <pastry>"]);
  await expect(card.locator(".recipe .steps li")).toHaveCount(2);
  await expect(card.locator(".recipe")).toContainText("Better cold.");
  await expect(card.getByRole("button", { name: "Make it for 6" })).toBeVisible();
  expect(Object.values((await doc(page)).dishes).find((d) => d.recipe).amounts).toBe("own");                 // remembered, and on every device
  await expect(card.getByRole("link", { name: "Open in Nimblist" })).toHaveAttribute("href", /\/recipes\/11111111-aaaa/);
});

test("Claude can work out a recipe's stages, from the whole recipe", async ({ page }) => {
  const ai = await claude(page);
  await page.request.post("/api/settings", { data: { nimblist_key: "nbl_test" } });
  await seed(page, {});
  await act(page, "add-dish").click();
  await act(page, "pick-recipe").first().click();
  await ai.reply({ name: "Leek pie", ready_before: 0, comment: "Two tins for six.", stages: [aiStage("Fry the leeks", 15, { hands: true, uses: "hob", space: 1 }), aiStage("Bake", 45, { uses: "oven", space: 2, temp_fan_c: 180 })] });
  await page.fill("#ai-check", "Two tins");
  await page.getByRole("button", { name: "Work out the stages" }).click();
  await expect(page.locator(".aside")).toContainText("Two tins for six.");
  const asked = (await ai.seen())[0].messages[0].content;
  expect(asked).toContain("Two tins");
  expect(asked).toContain("3 leeks");
  expect(asked).toContain("Bake at 200C/180C fan");
  await act(page, "save-dish").click();
  await expect.poll(async () => Object.values((await doc(page)).dishes)[0]?.stages.map((s) => s.min)).toEqual([15, 45]);
  expect(Object.values((await doc(page)).dishes)[0].recipe.ingredients).toHaveLength(2);
});

test("recipes still come if a dish is being added before the settings have arrived", async ({ page }) => {
  await page.request.post("/api/settings", { data: { nimblist_key: "nbl_test" } });
  let answer;
  const held = new Promise((r) => { answer = r; });
  await page.route("**/api/settings", async (r) => { await held; await r.continue(); });
  await seed(page, {});
  await act(page, "add-dish").click();
  await expect(page.locator("#find")).toBeVisible();
  await expect(act(page, "pick-recipe")).toHaveCount(0);
  answer();
  await expect(act(page, "pick-recipe")).toHaveCount(6);
});
