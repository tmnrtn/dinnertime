/* What would fix a compromise: small changes, each tried by planning the meal with it. Pure functions, no DOM. Nothing here ever
 * lengthens a holding time or shortens a cooking time, and only what's still waiting is touched. */
import { plan, span, inOrder, couldGoAhead, cookCount, liveStages, resourcesFor, toMin, BREATHER, TOLERANCE } from "./planner.js";
import { applyOps } from "./cooking.js";
import { checkOf, localInput, clock } from "./words.js";

/** How bad a plan is: how many compromises, and by how much. */
const score = (p) => p.issues.length * 1000 + p.issues.reduce((a, i) => a + (i.over || 10), 0) + (p.serve - p.target) * 20;

/** An edit to one of a dish's stages. */
const changeStage = (d, st, change) => [{ p: ["dishes", d.id, "stages"], v: d.stages.map((x) => ({ ...x, ...(x === st ? change : {}) })) }];

/** Other ways to use an oven for something that's going in one: another oven, or a temperature that's near enough. */
function ovenIdeas(m, d, st) {
  if (!st.temp || checkOf(d, st)) return [];       // never for meat
  const out = [];
  const res = m.resources[m.schedule?.items[st.id]?.res];
  const others = inOrder(m.resources).filter((r) => r.kind === "oven" && r.kind !== res?.kind && r.capacity >= (st.space || 1));
  if (!st.alt) for (const other of others) out.push({ text: `${d.name}: ${st.name} in ${other.name}`, ops: changeStage(d, st, { uses: "res:" + other.id }), bother: 3 });
  if ((st.tol ?? TOLERANCE) < 20 && resourcesFor(m, st).length) out.push({ text: `${d.name}: let the oven be up to 20°C from what it says`, ops: changeStage(d, st, { tol: 20 }), bother: 2 });
  return out;
}

/** Whether a dish that's part of the meal could finish while the rest is dished up. */
const couldServeLast = (d) => !(Number(d.readyBefore) || 0) && !d.serveLast && d.stages.at(-1).uses;

/** Changes to the whole meal: more help, less breathing space, or a later dinner. */
function mealIdeas(m) {
  const out = [];
  if (cookCount(m) < 6) out.push({ text: `One more person to help (${cookCount(m) + 1} cooks)`, ops: [{ p: ["cooks"], v: cookCount(m) + 1 }], bother: 6 });
  if (Number(m.breather ?? BREATHER) > 0) out.push({ text: "No breather after each prep job", ops: [{ p: ["breather"], v: 0 }], bother: 2 });
  // A meal that's to be as soon as possible isn't offered a later time: that's for the cook to choose.
  if (!m.asap || m.live) for (const by of [15, 30]) { const t = toMin(m.serveAt) + by; out.push({ text: `Serve ${span(by)} later, at ${clock(t)}`, ops: [{ p: ["serveAt"], v: localInput(new Date(t * 60000)) }], bother: 5 + by / 5 }); }
  return out;
}

/** Changes worth trying: [{text, ops, bother}]. `bother` is how much each asks of the cook. */
export function candidates(m, now = null) {
  const live = m.live ? liveStages(m, now) : null;
  const waiting = (st) => !live || live[st.id].state === "waiting";
  const dishes = inOrder(m.dishes);
  const wrong = new Set((m.schedule?.issues || []).map((i) => i.dish));
  return [
    ...(live ? [] : couldGoAhead(m)).map(({ d, st }) => ({ text: `${d.name}: ${st.name}, the evening before`, ops: changeStage(d, st, { ahead: "eve" }), bother: 1 })),
    ...dishes.flatMap((d) => d.stages.filter(waiting).flatMap((st) => ovenIdeas(m, d, st))),
    ...dishes.filter((d) => wrong.has(d.id) && couldServeLast(d) && d.stages.every(waiting))
      .map((d) => ({ text: `${d.name} goes straight to the table, and finishes while you dish up`, ops: [{ p: ["dishes", d.id, "serveLast"], v: true }], bother: 1 })),
    ...mealIdeas(m),
  ];
}

/** Try one, against the plan as it is. {text, ops, before, after, fixes} if it helps, otherwise null. */
export function tryOne(m, was, x, now = null) {
  const p = plan(applyOps(m, x.ops), { ...(m.live ? { now } : {}), rounds: 200 });
  const gain = score(was) - score(p);
  if (p.issues.length >= was.issues.length && gain < 300) return null;
  const left = new Set(p.issues.map((i) => i.text));
  return gain > 0 ? { ...x, before: was.issues.length, after: p.issues.length, fixes: was.issues.filter((i) => !left.has(i.text)).map((i) => i.text), worth: gain - x.bother * 60 } : null;
}

/** All of them at once, best first: for tests. The page tries them a few at a time so that it stays quick to touch. */
export function remedies(m, now = null) {
  const was = plan(m, m.live ? { now } : {});
  return best(candidates(m, now).map((x) => tryOne(m, was, x, now)).filter(Boolean));
}
export const best = (list) => [...list].sort((a, b) => b.worth - a.worth).slice(0, 6);
