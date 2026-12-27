/* The default kitchen: set up once, used by every new meal, and never changing one that's already there. */
import { test, expect, act, tab, newMeal, addDish, doc, synced } from "./helpers.js";

const oven = '[data-res][data-f="name"]';

test("a kitchen set up on its own is what new meals start with", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Your kitchen" }).click();
  await act(page, "set-up-kitchen").click();
  await page.locator('[data-act="add-res"][data-id="airfryer"]').click();
  await page.locator(oven).first().fill("Aga");
  await page.locator('[data-meal="cooks"]').fill("2");
  await page.locator("h1").click();
  await page.locator('[data-cook="1"]').fill("Sam");
  await page.locator("h1").click();
  await expect(act(page, "add-busy")).toHaveCount(0);                            // that's about one day
  await act(page, "del-res").last().click();
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(oven)).toHaveCount(4);
  await synced(page);
  await page.goto("/#/");
  await expect(page.locator(".meal", { hasText: "Your kitchen" })).toHaveCount(0);
  await act(page, "new-meal").click();
  await expect(page.locator("#meal-form")).toContainText("In your default kitchen: Aga, Hob, Microwave, Air fryer, 2 cooks.");
  await page.keyboard.press("Escape");
  await newMeal(page, { name: "First" });
  await tab(page, "Kitchen");
  await expect(page.locator(oven).first()).toHaveValue("Aga");
  await expect(page.locator('[data-cook="1"]')).toHaveValue("Sam");
  await expect(page.locator(".usual")).toContainText("This is your default kitchen");
});

test("a meal's kitchen can be made the default, or swapped for it, and either undone", async ({ page }) => {
  await newMeal(page, { name: "Home" });
  await addDish(page, "parsnip", "Roast parsnips");
  await tab(page, "Kitchen");
  await act(page, "make-default").click();
  await expect(page.locator(".usual")).toContainText("This is your default kitchen");
  await page.locator('[data-f="capacity"]').first().fill("1");
  await page.locator("h1").click();
  await expect(page.locator(".usual")).toContainText("isn't the same as your default kitchen");
  await act(page, "use-default").click();
  await expect(page.locator('[data-f="capacity"]').first()).toHaveValue("3");
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator('[data-f="capacity"]').first()).toHaveValue("1");
  const was = await doc(page);
  await act(page, "make-default").click();
  await expect(page.locator(".usual")).toContainText("This is your default kitchen");
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".usual")).toContainText("isn't the same");
  await page.getByRole("link", { name: "your default kitchen" }).click();
  await expect(page.locator('[data-f="capacity"]').first()).toHaveValue("3");
  await page.locator('[data-meal="dishUp"]').fill("25");
  await page.locator("h1").click();
  await page.goBack();
  await expect(page.locator('[data-meal="dishUp"]')).toHaveValue("10");
  const now = await doc(page);
  expect([now.resources, now.dishUp, now.schedule]).toEqual([was.resources, was.dishUp, was.schedule]);
});
