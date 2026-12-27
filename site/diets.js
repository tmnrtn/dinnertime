/* Who can't eat what. Pure functions. This only knows what it's been told a dish contains, so it never says that
 * something is safe: only what rules a dish out, what doesn't as far as anyone's said, and what isn't known. */
import { inOrder } from "./planner.js";

/** need -> [what it's called, what it rules out, whether it's an allergy, where a trace matters] */
export const NEEDS = {
  vegetarian: ["vegetarian", ["meat", "fish", "shellfish"], false], vegan: ["vegan", ["meat", "fish", "shellfish", "dairy", "egg"], false],
  pescatarian: ["eats fish, not meat", ["meat"], false], nuts: ["can't have nuts", ["nuts"], true], dairy: ["can't have dairy", ["dairy"], true],
  gluten: ["can't have gluten", ["gluten"], true], egg: ["can't have egg", ["egg"], true], fish: ["can't have fish", ["fish"], true], shellfish: ["can't have shellfish", ["shellfish"], true],
};
export const people = (m) => inOrder(m.diets).filter((p) => NEEDS[p.need]);
const called = (p) => p.name || "Someone";

/** What of a dish a person can't have: a list, or null if nobody's said what's in it. Some may be made without it (`some`). */
export function clashes(d, p) {
  if (!Array.isArray(d.contains)) return null;
  return NEEDS[p.need][1].filter((x) => d.contains.includes(x) && !d.some?.includes(x));
}

/** For each person: {p, name, can, not: [{d, why}], unknown, warnings}. */
export function dietReport(m) {
  const food = inOrder(m.dishes).filter((d) => !["table", "wine", "plates", "kettle", "ice", "clear", "butter"].includes(d.lib));
  return people(m).map((p) => {
    const rows = food.map((d) => ({ d, why: clashes(d, p) }));
    const can = rows.filter((r) => r.why?.length === 0).map((r) => r.d), unknown = rows.filter((r) => r.why === null).map((r) => r.d), not = rows.filter((r) => r.why?.length);
    const warnings = [];
    if (food.some((d) => d.main) && !can.some((d) => d.main)) warnings.push(unknown.some((d) => d.main) ? `There may be no main for ${called(p)}: say what's in ${unknown.find((d) => d.main).name}.` : `There's no main for ${called(p)}.`);
    const gravy = food.filter((d) => /gravy/i.test(d.name));
    if (gravy.length && !gravy.some((d) => can.includes(d) || unknown.includes(d))) warnings.push(`There's no gravy for ${called(p)}: ${gravy[0].name} contains ${clashes(gravy[0], p).join(" and ")}.`);
    return { p, name: called(p), need: NEEDS[p.need][0], can, not, unknown, warnings, of: food.length };
  });
}
/** One line for a person, for the Dishes tab. */
export const dietLine = (r) => {
  const need = r.need.startsWith("can't") || r.need.startsWith("eats") ? r.need : "is " + r.need;
  const verb = r.unknown.length === 1 ? "isn't" : "aren't";
  const unknown = r.unknown.length ? `, and ${r.unknown.length} ${verb} known` : "";
  return `${r.name} ${need}: ${r.can.length} of ${r.of} dishes have nothing listed that rules them out${unknown}.`;
};

/** What to be careful of while cooking a dish, or "". */
export function careWith(m, d) {
  const risky = people(m).filter((p) => NEEDS[p.need][2] && Array.isArray(d.contains) && NEEDS[p.need][1].some((x) => d.contains.includes(x)));
  return risky.map((p) => `Contains ${NEEDS[p.need][1].filter((x) => d.contains.includes(x)).join(" and ")}, which ${called(p)} can't have: keep it, its board and its spoon away from the rest.`).join(" ");
}

const HINTS = { meat: /\b(beef|pork|lamb|chicken|turkey|bacon|ham|sausages?|chorizo|mince|goose|duck|gammon|pancetta|lard|gelatine|chipolatas?|(?:beef|chicken|lamb) stock)\b/i, fish: /\b(fish|salmon|cod|haddock|tuna|anchov\w+|trout|worcester\w*)\b/i,
  shellfish: /\b(prawns?|crab|lobster|mussels?|scallops?|shrimp)\b/i, dairy: /\b(milk|butter(?! ?beans?| ?nut)|cheese|cream|yogh?urt|cheddar|parmesan|mozzarella|creme|crème|ghee)\b/i, egg: /\b(eggs?|mayonnaise|meringue)\b/i,
  gluten: /\b(flour|bread\w*|pasta|pastry|noodles?|couscous|barley|soy sauce|biscuits?|crackers?|breadcrumbs)\b/i, nuts: /\b(nuts?|almonds?|walnuts?|pecans?|hazelnuts?|cashews?|pistachios?|peanuts?|marzipan)\b/i };
/** What a recipe's ingredients suggest it contains. For the cook to confirm, not decided here. */
export const suggestContains = (ingredients) => Object.entries(HINTS).filter(([, re]) => ingredients.some((x) => re.test(x))).map(([k]) => k);

/** For Claude. */
export const dietText = (m) => people(m).map((p) => `${called(p)}: ${NEEDS[p.need][0]}${NEEDS[p.need][2] ? " (treat as an allergy)" : ""}`);
