/* Signing in, inviting somebody, sharing a meal with them, and what a device does when it isn't signed in any more. */
import { test, expect, act, claude, seed, stage, dishes, synced, tab, PASSWORD } from "./helpers.js";

const at = (hm) => new Date(`2026-12-25T${hm}:00Z`);
const peas = () => dishes(["p", "Peas", [stage("p1", "Shell", 10, { hands: true }), stage("p2", "Boil", 10, { uses: "hob", space: 1 })]]);
const someone = (name) => `${name} ${Math.random().toString(36).slice(2, 7)}`;          // the server is shared, and names are taken
const signIn = async (page, name, password = PASSWORD) => {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
};
const home = (page) => page.getByRole("button", { name: "New meal", exact: true });

/** Somebody else, on a device of their own, who has been invited. */
async function another(browser, page, name) {
  const { token } = await (await page.request.post("/api/users", { data: {} })).json();
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } }), theirs = await context.newPage();
  await theirs.goto(`/#/join/${token}`);
  await expect(theirs.getByRole("heading", { name: "You're invited" })).toBeVisible();
  await theirs.getByLabel("Your name").fill(name);
  await theirs.getByLabel("Password").fill(PASSWORD);
  await theirs.getByRole("button", { name: "Create your account" }).click();
  await expect(home(theirs)).toBeVisible();
  return theirs;
}

test("a new device asks who you are, and says when that's wrong", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } }), page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await signIn(page, "Tom", "not the password");
  await expect(page.getByRole("alert")).toHaveText("That name and password don't match.");
  await signIn(page, "tom");
  await expect(home(page)).toBeVisible();
  await page.reload();
  await expect(home(page)).toBeVisible();
  await context.close();
});

test("a link with something odd for a meal goes home", async ({ page }) => {
  await page.goto('/#/m/"><img src=x>/cook');
  await expect(home(page)).toBeVisible();
  await expect(page.locator("img")).toHaveCount(0);
});

test("a server nobody has set up asks for its code", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, serviceWorkers: "block" }), page = await context.newPage();
  await page.route("**/api/me", (r) => r.fulfill({ json: { user: null, setup: true } }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Set up Dinnertime" })).toBeVisible();
  await page.getByLabel("Setup code").fill("e2e");
  await page.getByLabel("Your name").fill("Eve");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create the account" }).click();
  await expect(page.getByRole("alert")).toContainText("set up already");
  await context.close();
});

test("a meal is shared, cooked together, and left again", async ({ page, browser }) => {
  const name = someone("Sam"), meal = someone("Feast");
  await page.goto("/#/settings");
  const theirs = await another(browser, page, name);
  const id = await seed(page, { name: meal, dishes: peas() });
  await act(page, "meal-menu").click();
  await act(page, "share-meal").click();
  await page.getByLabel(name).check();
  await expect(page.locator("#toast")).toHaveText("Shared");
  await act(page, "close").click();

  await theirs.reload();
  const card = theirs.locator(".card.meal", { hasText: meal });
  await expect(card).toContainText("Tom's");
  await card.click();
  await expect(theirs.locator(".dish")).toHaveText(/Peas/);
  await act(theirs, "edit-meal").first().click();
  await theirs.fill("[name=guests]", "9");
  await act(theirs, "save-meal").click();
  await expect(page.locator(".headline")).toContainText("For 9");          // on Tom's screen
  // it's Tom's: a guest can leave it, not delete it or share it
  await act(theirs, "meal-menu").click();
  await expect(act(theirs, "delete-meal")).toHaveCount(0);
  await act(theirs, "share-meal").click();
  await expect(theirs.locator("#sharing")).toContainText("This is Tom's meal");
  await expect(theirs.locator("[data-share]")).toHaveCount(0);
  await act(theirs, "close").click();
  await act(theirs, "meal-menu").click();
  await act(theirs, "leave-meal").click();
  await expect(home(theirs)).toBeVisible();
  await expect(card).toHaveCount(0);
  await theirs.goto(`/#/m/${id}/dishes`);
  await expect(theirs.locator(".empty")).toContainText("isn't shared with you");
  await expect(page.locator(".dish")).toHaveText(/Peas/);
  await theirs.context().close();
});

test("an admin invites, turns Claude on, resets a password and removes somebody", async ({ page, browser }) => {
  const name = someone("Alex");
  await claude(page);
  const theirs = await another(browser, page, name);
  await theirs.goto("/#/settings");
  await expect(theirs.locator("main")).toContainText("Claude isn't turned on for you");
  await expect(theirs.locator("#set-ai_key")).toHaveCount(0);
  await expect(theirs.locator(".people")).toHaveCount(0);

  await page.goto("/#/settings");
  const row = page.locator(".people .card", { hasText: name });
  await row.getByLabel(/Can use Claude/).check();
  await expect(page.locator("#toast")).toHaveText("Saved");
  await theirs.reload();
  await expect(theirs.locator("main")).toContainText("Claude is turned on for you");

  await act(page, "invite").click();
  await act(page, "make-invite").click();
  await expect(page.locator("#secret")).toHaveValue(/\/#\/join\/.{40,}$/);
  await act(page, "close").click();
  const links = page.locator('[data-act="drop-link"]'), before = (await (await page.request.get("/api/users")).json()).links.length;
  await expect(links).toHaveCount(before);
  await links.first().click();
  await expect(links).toHaveCount(before - 1);

  await row.getByRole("button", { name: /New password link/ }).click();
  await expect(page.locator("#sheet-title")).toHaveText(`New password for ${name}`);
  const link = await page.locator("#secret").inputValue();
  await act(page, "close").click();
  await theirs.goto(link);
  await expect(theirs.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await expect(theirs.getByLabel("Your name")).toHaveValue(name);
  await theirs.getByLabel("New password").fill("another password");
  await theirs.getByRole("button", { name: "Save and sign in" }).click();
  await expect(home(theirs)).toBeVisible();

  await row.getByRole("button", { name: /Remove/ }).click();
  await act(page, "really-remove").click();
  await expect(row).toHaveCount(0);
  await theirs.reload();
  await expect(theirs.locator("body")).toContainText(/Sign in|isn't signed in/);
  await theirs.context().close();
});

test("signed out mid-cook, it carries on, and catches up once signed in", async ({ page }) => {
  await page.clock.install({ time: at("13:35") });
  const id = await seed(page, { name: "Signed out", live: { startedAt: at("13:00") / 60000, stages: {}, dials: {}, timers: {} }, dishes: peas() }, "cook");
  await synced(page);
  await page.context().clearCookies();
  await page.locator('.do [data-act="start"]').first().click();
  await expect(page.locator(".signedout")).toContainText("Your changes are saved here");
  await expect(page.locator(".running, .run").first()).toContainText("Shell");
  await tab(page, "Plan");
  await tab(page, "Cook");
  await page.locator(".signedout").getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByLabel("Your name")).toHaveValue("Tom");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(home(page)).toBeVisible();
  await synced(page);
  const { doc } = await (await page.request.get(`/api/docs/${id}`)).json();
  expect(doc.live.stages.p1.s).toBeGreaterThan(0);
});

test("signing out clears the device, and the next person doesn't get what was on it", async ({ page, browser }) => {
  const name = someone("Kim"), meal = someone("Private");
  const theirs = await another(browser, page, name);
  await seed(theirs, { name: meal, dishes: peas() });
  // signed out by the server with an edit still waiting, and then somebody else signs in
  await theirs.context().clearCookies();
  await act(theirs, "edit-meal").first().click();
  await theirs.fill("[name=guests]", "9");
  await act(theirs, "save-meal").click();
  await theirs.locator(".signedout").getByRole("link", { name: "Sign in" }).click();
  await signIn(theirs, "Tom");
  await expect(home(theirs)).toBeVisible();
  await expect(theirs.locator(".card.meal", { hasText: meal })).toHaveCount(0);
  expect(await theirs.evaluate(() => localStorage.getItem("dt:queue"))).toBe("[]");
  await theirs.goto("/#/settings");
  await act(theirs, "sign-out").click();
  await expect(theirs.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(await theirs.evaluate(() => Object.keys(localStorage).filter((k) => /^dt:(doc|who|list)/.test(k)))).toEqual([]);
  await theirs.context().close();
});

test("a phone from before there were accounts still shows what it has", async ({ browser, page }) => {
  const id = await seed(page, { name: "Kept", dishes: peas() });
  const kept = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k !== "dt:who"));
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } }), old = await context.newPage();
  await old.goto("/version.txt");
  await old.evaluate((rows) => { for (const [k, v] of rows) localStorage.setItem(k, v); }, [...kept, ["dt:list", JSON.stringify([{ id, name: "Kept", serveAt: "2026-12-25T14:00", dishes: 1 }])]]);
  await old.goto(`/#/m/${id}/dishes`);
  await expect(old.locator(".dish")).toHaveText(/Peas/);
  await expect(old.locator(".signedout")).toBeVisible();
  await old.locator(".signedout").getByRole("link", { name: "Sign in" }).click();
  await signIn(old, "Tom");
  await expect(home(old)).toBeVisible();
  await expect(old.locator(".signedout")).toHaveCount(0);
  await context.close();
});
