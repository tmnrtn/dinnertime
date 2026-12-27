/* What Claude can do, through the real server with claude.js answering. Nothing it says may change a meal before the
 * cook accepts it. */
import { test, expect, act, tab, seed, stage, oven, dishes, doc, claude, aiStage, synced } from "./helpers.js";

const at = (hm) => new Date(`2026-12-25T${hm}:00Z`);
const min = (hm) => at(hm).getTime() / 60000;
const live = (o = {}) => ({ startedAt: min("08:00"), stages: {}, dials: {}, timers: {}, ...o });
const turkey = () => ["t", "Turkey", [oven("t1", "Roast", 180, 160), stage("t2", "Rest", 45), stage("t3", "Carve", 15, { hands: true })]];
const spuds = () => ["p", "Potatoes", [stage("p1", "Peel", 15, { hands: true, maxWait: 600 }), oven("p2", "Roast", 50, 180)]];
const ask = async (page, q) => { await page.fill("#ask-text", q); await act(page, "send-ask").click(); };
const settled = async (page) => { await page.waitForTimeout(300); return doc(page); };

test("what's happened, in plain words: shown first, then done as the buttons would", async ({ page }) => {
  const ai = await claude(page);
  await page.clock.install({ time: at("10:15") });
  await seed(page, { live: live(), dishes: dishes(turkey(), spuds()) }, "cook");
  await ai.reply({ reply: "Turkey in, potatoes peeled.", actions: [
    { type: "start", stage_id: "t1", resource_id: "", minutes: 0, minutes_ago: 10, temp_c: 0, name: "" }, { type: "done", stage_id: "p1", resource_id: "", minutes: 0, minutes_ago: 0, temp_c: 0, name: "" },
    { type: "oven_set", stage_id: "", resource_id: "oven", minutes: 0, minutes_ago: 0, temp_c: 160, name: "" }, { type: "extend", stage_id: "p2", resource_id: "", minutes: 5, minutes_ago: 0, temp_c: 0, name: "" }] });
  await act(page, "say-what").click();
  await page.fill("#said", "Turkey went in ten minutes ago, potatoes are peeled, oven's on 160");
  await act(page, "tell").click();
  const heard = page.locator(".heard");
  await expect(heard.locator("li")).toHaveText(["Turkey: Roast: started 10 min ago", "Potatoes: Peel: done", "Main oven: on at 160°C"]);
  await expect(act(page, "apply-said")).toBeInViewport();
  await expect(heard).toContainText("Left out: Potatoes: Roast hasn't been started.");
  expect((await settled(page)).live.stages).toEqual({});
  const was = (await doc(page)).schedule;
  await act(page, "apply-said").click();
  const m = await settled(page);
  expect(Math.round(m.live.stages.t1.s)).toBe(min("10:05"));
  expect(m.live.stages.p1.e).toBeTruthy();
  expect(m.live.dials.oven.t).toBe(160);
  expect(m.schedule).toEqual(was);
  const [sent] = await ai.seen();
  expect(sent.model).toBe("claude-haiku-5-5");
  expect(sent.messages.at(-1).content).toContain("[resource_id oven]");

  await expect(page.locator("#sheet")).toBeHidden();

  // unclear: a question, and nothing to apply
  await act(page, "say-what").click();
  await ai.reply({ reply: "What's done, the potatoes or the turkey?", actions: [] });
  await page.fill("#said", "it's done");
  await page.press("#said", "Enter");
  await expect(heard).toContainText("What's done");
  await expect(act(page, "apply-said")).toHaveCount(0);

  // moving dinner goes through its own preview
  await act(page, "forget-said").click();
  await ai.reply({ reply: "Half an hour later.", actions: [{ type: "move_dinner", stage_id: "", resource_id: "", minutes: 30, minutes_ago: 0, temp_c: 0, name: "" }] });
  await page.fill("#said", "we'll eat half an hour later");
  await act(page, "tell").click();
  await act(page, "apply-said").click();
  await expect(page.locator(".summary")).toContainText("Dinner moves 30 min later, to 14:30");
  expect((await doc(page)).serveAt).toBe("2026-12-25T14:00");
});

test("the reply appears as it's written, survives a reload, and is there on the other phone", async ({ page, browser }) => {
  const ai = await claude(page);
  await seed(page, { dishes: dishes(turkey()) }, "plan");
  await ai.reply({ reply: "Rest it <b>longer</b>.", changes: [] }, true);
  await act(page, "ask").click();
  await ask(page, "Improve it");
  await expect(page.locator(".partial")).toContainText("Rest it <b>longer</b>");
  await expect(act(page, "send-ask")).toBeDisabled();
  await synced(page);
  await page.reload();
  await act(page, "ask").click();
  await expect(page.locator(".msg.me")).toHaveText("Improve it");
  await expect(page.locator(".partial")).toBeVisible();
  await ai.release();
  await expect(page.locator(".msg:not(.me)")).toContainText("Rest it <b>longer</b>.");
  await expect(page.locator(".took")).toContainText(/opus-5-5, [\d.]+ s, 1,000 tokens/);
  await expect(page.locator(".partial")).toHaveCount(0);
  await synced(page);
  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await other.locator('[data-act="ask"]').click();
  await expect(other.locator(".msg")).toHaveCount(2);
  await other.context().close();
  expect((await ai.seen())).toHaveLength(1);
  await act(page, "clear-chat").click();
  await expect(page.locator(".msg")).toHaveCount(0);
});

test("a question can be cancelled, and what failed isn't sent back", async ({ page }) => {
  const ai = await claude(page);
  await seed(page, { dishes: dishes(turkey()) }, "plan");
  await ai.reply({ reply: "Thinking about", changes: [] }, true);
  await act(page, "ask").click();
  await ask(page, "First");
  await act(page, "cancel-ask").click();
  await expect(page.locator(".msg").last()).toHaveText("Cancelled.");
  await ai.release();
  await ai.reply({ reply: "Yes.", changes: [{ type: "remove_dish", dish_id: "t", reason: "Less to do." }] });
  await ask(page, "Second");
  await expect(page.locator(".change")).toContainText("Remove Turkey");
  await ai.reply({ reply: "Ok.", changes: [] });
  await ask(page, "Third");
  await expect(page.locator(".msg").last()).toContainText("Ok.");
  const [sent] = await ai.seen();
  expect(sent.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  expect(sent.messages[0].content).toBe("Second");
  expect(sent.messages[1].content).toContain("[Proposed, not applied: remove Turkey]");
});

test("dropping a dish, moving dinner and changing the kitchen are proposals until they're applied", async ({ page }) => {
  const ai = await claude(page);
  await seed(page, { dishes: dishes(turkey(), spuds()) }, "plan");
  await ai.reply({ reply: "Do less.", changes: [{ type: "remove_dish", dish_id: "p", reason: "One less." }, { type: "serve_at", time: "2026-12-25T15:00", reason: "More time." },
    { type: "kitchen", cooks: 2, equipment: [{ resource_id: "hob", kind: "hob", name: "Hob", capacity: 5 }, { resource_id: "", kind: "airfryer", name: "Air fryer", capacity: 1 }], reason: "Help." }] });
  await act(page, "ask").click();
  await ask(page, "Help");
  await expect(page.locator(".change b")).toHaveText(["Remove Potatoes", "Serve at 15:00", "2 cooks, Hob: 5, Air fryer: 1"]);
  let m = await settled(page);
  expect([Object.keys(m.dishes).length, m.serveAt, m.cooks]).toEqual([2, "2026-12-25T14:00", 1]);
  for (let k = 0; k < 3; k++) await act(page, "apply-change").first().click();
  await expect(page.locator(".change .tag")).toHaveCount(3);
  m = await settled(page);
  expect([Object.keys(m.dishes), m.serveAt, m.cooks, m.resources.hob.capacity, Object.keys(m.resources).length]).toEqual([["t"], "2026-12-25T15:00", 2, 5, 3]);
  await page.reload();
  await act(page, "ask").click();
  await expect(page.locator(".change .tag")).toHaveCount(3);
});

test("a change while cooking keeps the running timer, and is shown before it's used", async ({ page }) => {
  const ai = await claude(page);
  await page.clock.install({ time: at("11:00") });
  await seed(page, { live: live({ stages: { t1: { s: min("10:00"), res: "oven" } }, dials: { oven: { t: 160 } } }), dishes: dishes(turkey(), spuds()) }, "cook");
  // it sends the running stage back without its id, and drops the rest
  await ai.reply({ reply: "Carve sooner.", changes: [{ type: "dish", dish_id: "t", reason: "Quicker.", name: "Turkey", ready_before: 0, kg: 0, stages: [aiStage("Roast", 240, { uses: "oven", space: 1, temp_fan_c: 160, after_stage_id: "" }), aiStage("Carve", 10, { id: "t3", hands: true, after_stage_id: "" })] },
    { type: "remove_dish", dish_id: "t", reason: "Give up." }] });
  await act(page, "ask").click();
  await ask(page, "I'm late");
  await act(page, "apply-change").nth(1).click();
  await expect(page.locator(".change").nth(1)).toContainText("already cooking, so it stays");
  await act(page, "apply-change").first().click();
  await expect(page.locator(".summary")).toContainText("Dinner");
  expect((await doc(page)).dishes.t.stages).toHaveLength(3);
  await act(page, "accept-plan").click();
  await expect(page.locator(".change .tag")).toContainText("Applied");
  const m = await settled(page);
  expect(m.dishes.t.stages.map((s) => [s.id, s.min])).toEqual([["t1", 180], ["t3", 10]]);
  expect(m.live.stages.t1.s).toBe(min("10:00"));
  await act(page, "close").first().click();
  await expect(page.locator(".run")).toContainText("Turkey: Roast");
  expect((await ai.seen())[0].model).toBe("claude-haiku-5-5");
});

test("help where the problem is: a compromise, running behind, and a plan that's late", async ({ page }) => {
  await claude(page);
  await page.clock.install({ time: at("09:00") });
  await seed(page, { dishes: dishes(["a", "Sprouts", [stage("a1", "Fry", 10, { hands: true, maxWait: 0 })]], ["b", "Beans", [stage("b1", "Fry", 10, { hands: true, maxWait: 0 })]]) }, "plan");
  const issue = await page.locator(".issues li .link").first().textContent();
  await page.getByRole("button", { name: "Ask Claude to fix this" }).first().click();
  await expect(page.locator("#ask-text")).toHaveValue(new RegExp(issue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await act(page, "close").first().click();
  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await page.clock.setFixedTime(at("14:10"));
  await page.clock.runFor(1500);
  await page.getByRole("button", { name: "What can I cut?" }).click();
  await expect(page.locator("#ask-text")).toHaveValue(/^I'm running \d+ min behind\./);
  await act(page, "close").first().click();
  await act(page, "replan").click();
  await page.getByRole("button", { name: "Ask for ways to keep the time" }).click();
  await expect(page.locator("#ask-text")).toHaveValue(/keep the original time/);
});

test("an existing dish can be checked against its packet, and keeps its stages' ids", async ({ page }) => {
  const ai = await claude(page);
  await seed(page, { dishes: dishes(turkey()) });
  await page.locator(".dish").click();
  await ai.reply({ name: "Turkey", ready_before: 0, comment: "Packet: 190°C, so 170°C fan.", stages: [aiStage("Roast", 130, { id: "t1", uses: "oven", space: 1, temp_fan_c: 170, check_temp_c: 75 }), aiStage("Rest", 45, { id: "t2" }), aiStage("Carve", 15, { id: "t3", hands: true })] });
  await page.fill("#ai-check", "Packet says 190 for 2 h 10");
  await act(page, "ai-check").click();
  await expect(page.locator(".aside")).toContainText("170°C fan");
  expect((await doc(page)).dishes.t.stages[0].min).toBe(180);
  await act(page, "save-dish").click();
  await expect.poll(async () => (await doc(page)).dishes.t.stages.map((s) => [s.id, s.min])).toEqual([["t1", 130], ["t2", 45], ["t3", 15]]);
  expect((await ai.seen())[0].messages[0].content).toContain("[id t1] Roast");
});

test("a photo of the packet is sent small, and opens the same editing sheet", async ({ page }) => {
  const ai = await claude(page);
  await seed(page, {});
  await page.locator('button[data-act="add-dish"]').click();
  const png = Buffer.from(await page.evaluate(() => { const c = Object.assign(document.createElement("canvas"), { width: 3000, height: 2000 }); c.getContext("2d").fillText("190C", 20, 20); return c.toDataURL("image/png").split(",")[1]; }), "base64");
  await page.locator('#found [data-photos]').first().setInputFiles([{ name: "front.png", mimeType: "image/png", buffer: png }, { name: "back.png", mimeType: "image/png", buffer: png }]);
  await expect(page.locator("[data-photo-count]")).toHaveText("2 photos ready");
  await ai.reply({ name: "Crown", ready_before: 0, comment: "The label says 190°C.", stages: [aiStage("Roast", 100, { uses: "oven", space: 1, temp_fan_c: 170 })] });
  await act(page, "ai-dish").click();
  await expect(page.locator(".aside")).toContainText("The label says 190°C.");
  expect(Object.keys((await doc(page)).dishes)).toEqual([]);
  const content = (await ai.seen())[0].messages[0].content;
  expect(content.map((c) => c.type)).toEqual(["image", "image", "text"]);
  const size = await page.evaluate(async (data) => { const i = await createImageBitmap(await (await new Response(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))).blob()); return [i.width, i.height]; }, content[0].source.data);
  expect(Math.max(...size)).toBeLessThanOrEqual(1600);
});

test("a described meal becomes a checklist, with the library's own timings", async ({ page }) => {
  const ai = await claude(page);
  await page.goto("/");
  await ai.reply({ reply: "A good spread.", dishes: [{ library_key: "gammon", kg: 3, reason: "You asked.", name: "Ham", ready_before: 0, stages: [] }, { library_key: "", kg: 0, reason: "For the vegetarians.", name: "Lentil loaf", ready_before: 0, stages: [aiStage("Bake", 50, { uses: "oven", space: 1, temp_fan_c: 170 })] },
    { library_key: "trifle", kg: 0, reason: "Pudding.", name: "Trifle", ready_before: -45, stages: [] }] });
  await act(page, "new-meal").click();
  await page.locator("[name=starter]").setChecked(false);
  await expect(page.locator("[name=describe]")).toBeVisible();
  await page.fill("[name=describe]", "Boxing Day for 10, ham, something vegetarian, trifle");
  await act(page, "create-meal").click();
  await expect(page.locator(".draft li")).toHaveCount(3);
  expect(Object.keys((await doc(page)).dishes)).toEqual([]);
  await page.locator(".draft li", { hasText: "Trifle" }).locator("input").uncheck();
  await act(page, "add-picked").click();
  await expect(page.locator(".dish")).toHaveCount(2);
  await expect(page.locator(".dish", { hasText: "Lentil loaf" })).toContainText("Claude's timings");
  const m = await doc(page);
  const ham = Object.values(m.dishes).find((d) => d.lib === "gammon");
  expect([ham.kg, ham.stages.find((s) => s.name === "Simmer").min]).toEqual([3, 150]);             // 44 min/kg + 20, from the library
});

test("the cook's notes are kept in the meal, so they're there with no signal", async ({ page, context, browserName }) => {
  await page.clock.install({ time: new Date("2026-12-23T10:00:00Z") });
  const ai = await claude(page);
  await seed(page, { dishes: dishes(turkey(), spuds()) }, "plan");
  await ai.reply({ notes: [{ stage_id: "t1", steps: ["Take it out of the fridge <early>.", "Check it's 75°C."] }, { stage_id: "p1", steps: ["Peel them."] }] });
  await act(page, "write-notes").click();
  await page.locator("#sheet .card", { hasText: "Turkey" }).getByRole("button", { name: "Add these" }).click();
  await expect(page.locator("#sheet .card", { hasText: "Turkey" })).toContainText("Added");
  await act(page, "close").first().click();
  await expect(page.locator(".runsheet .steps")).toHaveCount(1);
  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await synced(page);
  if (browserName === "chromium") {                                   // see "two devices" about WebKit
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(async () => (await (await caches.open("dinnertime-v1")).keys()).length)).toBeGreaterThan(12);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator(".offline")).toBeVisible();
  } else await page.route("**/api/**", (r) => r.abort());
  await page.locator(".next li", { hasText: "Turkey: Roast" }).getByRole("button", { name: "Start" }).click();
  await page.locator(".run summary").click();
  await expect(page.locator(".run .steps")).toContainText("Take it out of the fridge <early>.");
  await expect(act(page, "timer")).toBeVisible();
  await expect(act(page, "say-what")).toHaveCount(0);                 // needs the server, so it's not offered
  expect((await doc(page)).dishes.p.stages[0].how).toBeUndefined();
});

test("a finished meal's changes go to the saved dishes, not the old meal", async ({ page }) => {
  const ai = await claude(page);
  const base = { dishes: dishes(turkey()) };
  await seed(page, { ...base, schedule: null, cooked: { target: min("14:00"), served: min("14:20"), startedAt: min("09:00"), finishedAt: min("15:00"), stages: { t1: { dish: "Turkey", name: "Roast", min: 180, s: min("10:00"), e: min("13:30"), ps: min("10:00"), pe: min("13:00") } } } }, "cook");
  await ai.reply({ reply: "The turkey ran over.", changes: [{ type: "dish", dish_id: "t", reason: "It took longer.", name: "Turkey", ready_before: 0, kg: 0, stages: [aiStage("Roast", 210, { id: "t1", uses: "oven", space: 1, temp_fan_c: 160, after_stage_id: "" })] }] });
  await page.getByRole("button", { name: "Ask Claude for a debrief" }).click();
  await act(page, "send-ask").click();
  await expect(page.locator(".change")).toContainText("Save to your dishes");
  await act(page, "apply-change").click();
  await expect(page.locator(".change")).toContainText("Applied");
  expect((await doc(page)).dishes.t.stages[0].min).toBe(180);
  expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("dt:doc:my-dishes")).doc.dishes).some((d) => d.name === "Turkey" && d.stages[0].min === 210))).toBe(true);
  expect((await ai.seen())[0].messages.at(-1).content).toContain("What really happened");
});

test("a phone that loses signal leaves the answer another one got", async ({ page, browser }) => {
  const ai = await claude(page);
  const id = await seed(page, { dishes: dishes(["s", "Potatoes", [oven("s1", "Roast", 55, 200)]]) }, "plan");
  await ai.reply({ reply: "It's fine.", changes: [] }, true);
  await page.route("**/api/ai/jobs/**", (r) => r.abort());
  await act(page, "ask").first().click();
  await page.fill("#ask-text", "Is it tight?");
  await act(page, "send-ask").click();
  const chat = async () => Object.values((await (await page.request.get(`/api/docs/${id}`)).json()).doc.chat || {});
  await expect.poll(async () => (await chat()).some((t) => t.job)).toBe(true);
  await page.route("**/api/docs/**", (r) => r.abort());
  const other = await (await browser.newContext()).newPage();
  await other.goto(new URL(`/#/m/${id}/plan`, page.url()).href);
  await act(other, "ask").first().click();
  await ai.release();
  await expect(other.locator(".chat")).toContainText("It's fine.");
  await page.waitForTimeout(11_000);                 // long enough for this one to give up on the job
  await page.unroute("**/api/docs/**");
  await expect(page.locator(".chat")).toContainText("It's fine.", { timeout: 15_000 });
  expect((await chat()).filter((t) => t.role === "assistant").map((t) => t.text)).toEqual(["It's fine."]);
  await other.context().close();
});

const pie = () => ["l", "Leek pie", [stage("l1", "Fry", 15, { hands: true, uses: "hob", space: 1 }), oven("l2", "Bake", 40, 180)], { recipe: { yields: "Serves 3", ingredients: ["100g butter", "3 leeks"], method: ["Fry the leeks in the butter.", "Bake it."] } }];
const newPie = { type: "recipe", dish_id: "l", reason: "Oil instead of butter.", contains: [], recipe: { given: false, yields: "Serves 3", ingredients: ["4 tbsp <olive> oil", "3 leeks"], method: ["Fry the leeks in the oil.", "Bake it."] } };

test("mid-cook, a question about a recipe is answered from it, and a swap can be taken back", async ({ page }) => {
  const ai = await claude(page);
  await page.clock.install({ time: at("13:10") });
  await seed(page, { live: live({ stages: { l1: { s: min("13:05"), res: "hob" } } }), dishes: dishes(pie()) }, "cook");
  const card = page.locator(".run", { hasText: "Leek pie" }), recipe = card.locator("summary", { hasText: /^Recipe$/ });
  await recipe.click();
  await card.getByRole("button", { name: "Ask about this" }).click();
  await expect(page.locator("#ask-text")).toHaveValue("Leek pie: ");
  await page.locator("#ask-text").pressSequentially("no butter");                  // straight after what's there
  await expect(page.locator("#ask-text")).toHaveValue("Leek pie: no butter");
  await ai.reply({ reply: "Use oil.", changes: [newPie] });
  await act(page, "send-ask").click();
  await expect(page.locator(".change")).toContainText("Change the recipe for Leek pie");
  const sent = (await ai.seen())[0].messages[0].content;
  for (const s of ["Recipe for Leek pie. It makes Serves 3. This meal is for 6.", "- 100g butter (for 6: 200g butter)", "1. Fry the leeks in the butter."]) expect(sent).toContain(s);
  await page.locator(".change summary").click();
  await expect(page.locator(".change .ingredients li")).toHaveText(["4 tbsp <olive> oil (changed)", "3 leeks"]);
  expect((await settled(page)).dishes.l.recipe.ingredients[0]).toBe("100g butter");
  const plan = (await doc(page)).schedule;
  await act(page, "apply-change").click();
  await expect(page.locator(".change .tag")).toContainText("Applied");
  await act(page, "close").first().click();
  await expect(card.locator(".recipe")).toContainText("Claude changed this from your recipe");
  await expect(card.locator(".ingredients").first().locator("li").first()).toHaveText("8 tbsp <olive> oil");
  expect((await doc(page)).live.stages.l1.s).toBe(min("13:05"));
  expect((await doc(page)).schedule).toEqual(plan);
  await card.locator("summary", { hasText: "Your recipe, before that" }).click();
  await card.getByRole("button", { name: "Go back to this recipe" }).click();
  await expect(card.locator(".recipe")).not.toContainText("Claude changed this");
  expect((await doc(page)).dishes.l.recipe.ingredients).toEqual(["100g butter", "3 leeks"]);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(card.locator(".recipe")).toContainText("Claude changed this");
});

test("a recipe given to Claude stays with the dish, and one it writes says so", async ({ page }) => {
  const ai = await claude(page);
  await seed(page, {});
  const reply = (name, given) => ai.reply({ name, ready_before: 0, comment: "Ok.", contains: [], stages: [aiStage("Bake", 40, { uses: "oven", space: 1, temp_fan_c: 180 })], recipe: { given, yields: "Serves 3", ingredients: ["2 onions"], method: ["Bake it."] } });
  for (const [name, given] of [["Onion pie", true], ["Onion tart", false]]) {
    await page.locator('button[data-act="add-dish"]').click();
    await reply(name, given);
    await page.fill("#ai-dish", `${name}. 2 onions. Bake it.`);
    await act(page, "ai-dish").click();
    await page.locator("#dish-form summary", { hasText: /^Recipe$/ }).click();
    await expect(page.locator("#dish-form .recipe")).toContainText("4 onions");                      // for 6
    await expect(page.locator("#dish-form .recipe").getByText("Claude wrote this one")).toHaveCount(given ? 0 : 1);
    await expect(act(page, "ask-about")).toHaveCount(0);                                              // it would lose the draft
    await act(page, "save-dish").click();
    await expect(page.locator(".dish", { hasText: name })).toBeVisible();
  }
  await page.getByRole("link", { name: "Shopping list" }).click();
  await expect(page.locator(".shop li")).toHaveCount(1);
  await expect(page.locator(".shop li")).toContainText("8 onions");

  // and what's been forgotten goes on the list, once it's accepted
  await page.getByRole("button", { name: "What have I forgotten?" }).click();
  await ai.reply({ reply: "Pastry.", changes: [{ type: "shopping", reason: "Both need it.", items: ["640g pastry", "Onions"] }] });
  await act(page, "send-ask").click();
  await expect(page.locator(".change")).toContainText("Add to the shopping list");
  expect((await ai.seen())[0].messages[0].content).toMatch(/Shopping list:\n- 8 onions/);
  expect((await settled(page)).shop).toBeUndefined();
  await act(page, "apply-change").click();
  await expect(page.locator(".change .tag")).toContainText("Applied");
  await act(page, "close").first().click();
  await expect(page.locator(".shop li")).toHaveText([/8 onions/, /640g pastry/]);
});

test("a photo goes with a question, and only the question is kept", async ({ page }) => {
  const ai = await claude(page);
  await seed(page, { dishes: dishes(turkey()) }, "plan");
  await act(page, "ask").click();
  const png = Buffer.from(await page.evaluate(() => { const c = Object.assign(document.createElement("canvas"), { width: 2000, height: 1000 }); c.getContext("2d").fillRect(0, 0, 50, 50); return c.toDataURL("image/png").split(",")[1]; }), "base64");
  const sauce = { name: "sauce.png", mimeType: "image/png", buffer: png };
  await page.locator("#sheet [data-photos]").setInputFiles(sauce);
  await expect(page.locator("[data-photo-count]")).toHaveText("1 photo ready");
  await expect(page.locator("[data-photo-count]")).toBeInViewport();
  await ai.reply({ reply: "It's split.", changes: [] });
  await page.route("**/api/ai/plan", (r) => r.abort());                                               // it doesn't get there the first time
  await ask(page, "What's wrong with it?");
  await expect(page.locator(".msg").last()).toContainText("That didn't work");
  await expect(page.locator("[data-photo-count]")).toHaveText("1 photo ready");
  await page.unroute("**/api/ai/plan");
  await ask(page, "What's wrong with it?");
  await expect(page.locator(".msg").last()).toContainText("It's split.");
  await expect(page.locator(".msg.me").last()).toContainText("1 photo");
  await expect(page.locator("[data-photo-count]")).toHaveText("");
  await ask(page, "How do I save it?");
  await expect(page.locator(".msg")).toHaveCount(6);
  await expect(page.locator(".partial")).toHaveCount(0);
  const [first, second] = await ai.seen();
  expect(first.messages.at(-1).content.map((c) => c.type)).toEqual(["image", "text"]);
  expect(typeof second.messages.at(-1).content).toBe("string");
  expect(second.messages[0].content).toContain("Sent with 1 photo");
  expect(JSON.stringify((await doc(page)).chat).length).toBeLessThan(3000);
});

test("the notes have amounts in them: how much of each is asked first, and they say when that's changed", async ({ page }) => {
  const ai = await claude(page);
  await seed(page, { dishes: dishes(pie(), turkey()) }, "plan");
  await ai.reply({ notes: [{ stage_id: "l1", steps: ["Melt 100g butter."] }] });
  await act(page, "write-notes").click();
  const choice = page.locator("#sheet").getByLabel("Leek pie");
  await expect(page.locator("[data-amounts]")).toHaveCount(1);                    // nothing to decide about a turkey
  await expect(choice).toHaveValue("all");
  expect(await ai.seen()).toHaveLength(0);
  await choice.selectOption("own");
  await act(page, "write-notes-now").click();
  await expect(page.locator("#sheet .card")).toContainText("Amounts for 3.");
  expect((await ai.seen())[0].messages[0].content).toContain("decided not to scale this one");
  await act(page, "keep-notes").last().click();
  await expect(page.locator(".runsheet .steps")).toHaveText("Melt 100g butter.");
  await expect(page.locator(".runsheet")).not.toContainText("being made for");
  expect((await settled(page)).dishes.l).toMatchObject({ amounts: "own", notesFor: 3 });

  // changed in the conversation: it says what else goes with it, and nothing moves until it's applied
  await ai.reply({ reply: "Doubled.", changes: [{ type: "notes", dish_id: "l", made_for: 6, reason: "For all six.", notes: [{ stage_id: "l1", steps: ["Melt 200g <butter>."] }] }] });
  await act(page, "ask").click();
  await ask(page, "Scale the pie's notes for everyone");
  await expect(page.locator(".change")).toContainText("The cook's notes for Leek pie, with amounts for 6");
  await expect(page.locator(".change")).toContainText("the shopping list go to amounts for 6 too");
  expect((await ai.seen())[0].messages[0].content).toContain("how: Melt 100g butter.");
  const was = (await settled(page)).schedule;
  await act(page, "apply-change").click();
  await expect(page.locator(".change .tag")).toContainText("Applied");
  await act(page, "close").first().click();
  await expect(page.locator(".runsheet .steps")).toHaveText("Melt 200g <butter>.");
  const m = await settled(page);
  expect(m.dishes.l).toMatchObject({ amounts: "all", notesFor: 6 });
  expect(m.schedule.items).toEqual(was.items);

  // two more people: the notes can't follow by themselves
  await act(page, "meal-menu").click();
  await act(page, "edit-meal").click();
  await page.fill("[name=guests]", "8");
  await act(page, "save-meal").click();
  await expect(page.locator(".runsheet")).toContainText("The amounts in these are for 6, and it's being made for 8.");
});

test("a step partway through a stage comes with a reminder, which rings once", async ({ page }) => {
  const ai = await claude(page);
  await page.clock.install({ time: at("12:00") });
  await seed(page, { dishes: dishes(["n", "Nut roast", [oven("n1", "Bake", 50, 180)]], ["s", "Sprouts", [stage("s1", "Trim", 10, { hands: true })]]) }, "plan");
  await ai.reply({ notes: [{ stage_id: "n1", steps: ["Cover it.", "After 30 minutes, take the foil off."], reminders: "30: Take the <foil> off" }, { stage_id: "s1", steps: ["Trim them."], reminders: "" }] });
  await act(page, "write-notes").click();
  await expect(page.locator(".bells li")).toHaveText(["30 min in: Take the <foil> off"]);
  expect((await settled(page)).dishes.n.stages[0].once).toBeUndefined();
  await act(page, "keep-notes").last().click();
  await expect(page.locator(".rs-remind")).toContainText("Take the <foil> off");

  // another from the conversation, with the notes left alone
  await ai.reply({ reply: "One more.", changes: [{ type: "notes", dish_id: "n", made_for: 0, notes: [{ stage_id: "n1", steps: [], reminders: "31: Foil\n10: Turn it round" }] }] });
  await act(page, "ask").click();
  await page.getByRole("button", { name: "Which steps need a reminder" }).click();
  await expect(page.locator(".change")).toContainText("Reminders for Nut roast");
  await expect(page.locator(".change .bells li")).toHaveText(["10 min in: Turn it round"]);             // it has one for the foil
  await act(page, "apply-change").click();
  await expect(page.locator(".change .tag")).toContainText("Applied");
  await act(page, "close").first().click();
  expect((await settled(page)).dishes.n.stages[0]).toMatchObject({ how: ["Cover it.", "After 30 minutes, take the foil off."], once: [{ at: 10, text: "Turn it round" }, { at: 30, text: "Take the <foil> off" }] });

  // by hand, without Claude: one goes, one's put in
  await tab(page, "Dishes");
  await page.locator(".dish", { hasText: "Nut roast" }).click();
  await page.locator(".needs > summary").first().click();
  await act(page, "del-once").first().click();
  await act(page, "add-once").click();
  await page.locator('[data-f="once-at-1"]').fill("40");
  await page.locator('[data-f="once-text-1"]').fill("Check the top");
  await act(page, "save-dish").click();
  await expect.poll(async () => (await doc(page)).dishes.n.stages[0].once).toEqual([{ at: 30, text: "Take the <foil> off" }, { at: 40, text: "Check the top" }]);

  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await page.locator('[data-act="start"][data-id="n1"]').first().click();
  await expect(page.locator("[data-nudges]")).toHaveText("Take the <foil> off in 30 min");
  const mine = (await settled(page)).alerts.filter((a) => /^n1-o/.test(a.id)).map((a) => [a.title, Math.round(a.at / 60000) - min("12:00")]);
  expect(mine).toEqual([["Nut roast: Take the <foil> off", 30], ["Nut roast: Check the top", 40]]);
  await page.clock.runFor("30:02");
  await expect(page.locator("#toast")).toContainText("Nut roast: Take the <foil> off");
  await expect(page.locator("[data-nudges]")).toHaveText("Check the top in 10 min");
});

test("a stage that's too short for its steps is pointed out with the notes, and made longer only if you say so", async ({ page }) => {
  const ai = await claude(page);
  await page.clock.install({ time: at("09:00") });
  await seed(page, { dishes: dishes(["s", "Sprouts", [stage("s1", "Boil", 6, { uses: "hob", space: 1 }), stage("s2", "Toss", 5, { hands: true })]]) }, "plan");
  await ai.reply({ notes: [{ stage_id: "s1", steps: ["Boil them."], reminders: "", minutes_needed: 14, why: "the <water> has to boil first." }, { stage_id: "s2", steps: ["Toss."], reminders: "", minutes_needed: 3, why: "" }] });
  await act(page, "write-notes").click();
  await expect(page.locator("#sheet .care")).toHaveText(["6 min looks too short: it needs about 14 min, as the <water> has to boil first."]);
  await act(page, "keep-notes").first().click();                                 // the notes alone don't move the plan
  expect((await settled(page)).dishes.s.stages.map((s) => [s.min, s.how.length])).toEqual([[6, 1], [5, 1]]);
  await act(page, "use-times").click();
  await expect(page.locator("#toast")).toContainText("Sprouts: times changed. The next job is at");
  await expect(page.locator("#sheet .care")).toHaveCount(0);
  let m = await settled(page);
  expect(m.dishes.s.stages.map((s) => [s.min, s.how.length])).toEqual([[14, 1], [5, 1]]);
  expect(m.schedule.items.s1.e - m.schedule.items.s1.s).toBe(14);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  m = await settled(page);
  expect([m.dishes.s.stages[0].min, m.schedule.items.s1.e - m.schedule.items.s1.s]).toEqual([6, 6]);
});
