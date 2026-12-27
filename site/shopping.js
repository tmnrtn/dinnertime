/* What to buy: a recipe's amounts for a different number of people, and one list for the whole meal. Pure functions.
 * An amount that can't be read is left exactly as it was written, and marked. It's never guessed. */
import { inOrder } from "./planner.js";
import { LIBRARY } from "./library.js";

const FRACTION = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };
const NUMBER = String.raw`(?:\d+(?:\.\d+)?\s*[½¼¾⅓⅔⅛]|[½¼¾⅓⅔⅛]|\d+\s+\d\s*[/⁄]\s*\d|\d\s*[/⁄]\s*\d|\d+(?:\.\d+)?)`;
const UNITS = { g: "g", gram: "g", grams: "g", kg: "kg", kilo: "kg", kilos: "kg", ml: "ml", l: "l", litre: "l", litres: "l", tsp: "tsp", tsps: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  tbsp: "tbsp", tbsps: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", oz: "oz", lb: "lb", lbs: "lb", pint: "pint", pints: "pint", cup: "cup", cups: "cup" };
const LEAD = new RegExp(String.raw`^(${NUMBER})(?:\s*(-|–|—|to)\s*(${NUMBER}))?(\s*)(?:(${Object.keys(UNITS).sort((a, b) => b.length - a.length).join("|")})\b\.?)?`, "i");
/** Numbers that aren't amounts: a tin's size, a tin of tomatoes, an oven's temperature. */
const FIXED = new RegExp(String.raw`^${NUMBER}\s*(?:x|×)\s*\d|^${NUMBER}\s*-?\s*(?:cm|mm|inch|in\b|"|°|º|C\b|F\b|%|minutes?|mins?|hours?)|^${NUMBER}\s*-?\s*(?:g|kg|ml|l|oz)\s+(?:tins?|cans?|jars?|packs?|packets?|pouch(?:es)?|cartons?|tubs?|bottles?|sachets?|blocks?|bags?)\b`, "i");

const value = (s) => {
  const t = s.trim();
  const glyph = /^(\d+(?:\.\d+)?)?\s*([½¼¾⅓⅔⅛])$/.exec(t);
  if (glyph) return (Number(glyph[1]) || 0) + FRACTION[glyph[2]];
  const slash = /^(?:(\d+)\s+)?(\d)\s*[/⁄]\s*(\d)$/.exec(t);
  return slash ? (Number(slash[1]) || 0) + slash[2] / slash[3] : Number(t);
};
const trim = (n) => String(Math.round(n * 100) / 100);
/** To the nearest quarter, as you'd measure it: 1.25 is "1¼". */
const quarters = (n) => {
  const q = Math.max(1, Math.round(n * 4)) / 4, whole = Math.floor(q);
  return (whole || "") + ({ 0.25: "¼", 0.5: "½", 0.75: "¾" }[q - whole] || "");
};
const round = (n) => {
  if (n < 10) return Math.round(n * 2) / 2 || 0.5;
  return n < 100 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10;
};
const BIGGER = { g: "kg", ml: "l" };
/** An amount that's better in the bigger unit: 1500 g is "1.5 kg". Null if it isn't. */
const measured = (n, unit) => (BIGGER[unit] && n >= 1000 ? `${trim(n / 1000)} ${BIGGER[unit]}` : null);
const figure = (n, unit) => {
  if (unit === "g" || unit === "ml") return trim(round(n));
  if (unit === "kg" || unit === "l") return trim(n);
  if (unit || n < 1) return quarters(n);
  return String(Math.round(n));
};

/** The amount a line starts with: {low, high, unit, rest}, or null if there isn't one that can be scaled. */
export function amountOf(line) {
  const t = String(line).trim();
  if (FIXED.test(t)) return null;
  const x = LEAD.exec(t);
  if (!x) return null;
  const unit = UNITS[(x[5] || "").toLowerCase()] || "";
  // "400g/14oz butter": the second is the same amount again
  const rest = t.slice(x[0].length).replace(new RegExp(String.raw`^\s*[/(]\s*${NUMBER}\s*(?:fl\s*)?(?:oz|lb|lbs|pints?|cups?)\b\)?`, "i"), "");
  return { low: value(x[1]), high: x[3] ? value(x[3]) : null, unit, space: x[4] ? " " : "", written: x[5] || "", rest };
}

/** An ingredient for `factor` times as many people: {text, scaled}. `scaled` is false for one that's left as it was. */
export function scaleLine(line, factor) {
  const a = amountOf(line);
  if (!a || !(factor > 0)) return { text: line, scaled: false };
  if (Math.abs(factor - 1) < 0.01) return { text: line, scaled: true };
  const [low, high] = [a.low * factor, a.high === null ? null : a.high * factor];
  const big = measured(high ?? low, a.unit);
  if (big) {
    const range = high === null ? big : `${trim(low / 1000)}-${big}`;
    return { text: `${range}${a.rest}`, scaled: true };
  }
  return { text: `${figure(low, a.unit)}${high === null ? "" : "-" + figure(high, a.unit)}${a.unit ? a.space + a.written : a.space}${a.rest}`, scaled: true };
}

/** The rest of a range, if it's one: the "-6 " of "4-6 people". */
const UP_TO = String.raw`(?:(?:-|–|to)\s*\d+\s*)?`;
const PEOPLE = new RegExp(String.raw`\b(\d+)\s*${UP_TO}(?:servings?|people|persons?|portions?|adults)\b`, "i");
const JUST_NUMBERS = new RegExp(String.raw`^\s*(\d+)\s*${UP_TO}$`);
/** How many a recipe feeds, from its own words: "Serves 4-6" is 4, so nobody goes short. 0 if it doesn't say. */
export function servesFrom(yields) {
  const t = String(yields || "");
  const x = /\b(?:serves|feeds|for)\s*(?::\s*)?(\d+)/i.exec(t) || PEOPLE.exec(t) || JUST_NUMBERS.exec(t);
  return x ? Number(x[1]) : 0;
}

/** A dish's recipe with the amounts to use: {feeds, guests, factor, own, differs, lines: [{text, scaled}]}. `feeds` is 0 if it isn't known.
 *  Whether to make more of it is up to the cook, a dish at a time (`amounts`: "all" or "own"): one pie among six dishes may be plenty. Until
 *  they've said, it's scaled. `differs` is whether there's anything to decide. */
export function recipeFor(d, guests) {
  const feeds = Number(d.recipe?.feeds) || servesFrom(d.recipe?.yields), n = Number(guests) || 0;
  const differs = !!(feeds && n && feeds !== n), own = !feeds || d.amounts === "own", factor = differs && !own ? n / feeds : 1;
  return { feeds, guests: n, factor, own, differs, lines: (d.recipe?.ingredients || []).map((x) => scaleLine(x, factor)) };
}
/** How many people a dish's amounts are for. 0 if that isn't known. */
export const madeFor = (d, guests) => {
  const { feeds, own, guests: n } = recipeFor(d, guests);
  if (!feeds) return 0;
  return own ? feeds : n;
};
/** Notes whose amounts were written for a different number than the dish is being made for now: {was, is}, or null. */
export function notesOff(d, guests) {
  const was = Number(d.notesFor) || 0, is = madeFor(d, guests);
  return was && is && was !== is && d.stages.some((st) => st.how?.length) ? { was, is } : null;
}

/* ---------- the list ---------- */

const JOINT = { turkey: "turkey", crown: "turkey crown", chicken: "chicken", goose: "goose", duck: "duck", beef: "beef joint", lamb: "leg of lamb", pork: "pork joint", gammon: "gammon joint" };
const singular = (w) => (w.length > 3 ? w.replace(/ies$/, "y").replace(/oes$/, "o").replace(/([^s])s$/, "$1") : w);
/** Without what's in brackets. One that's never closed is left, to the end. */
const unbracketed = (s) => s.replace(/\([^)]*\)?/g, (x) => (x.endsWith(")") ? "" : x));
const plainName = (s) => unbracketed(s.toLowerCase().normalize("NFKD")).split(",")[0].replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/).filter((w) => !["of", "a", "the"].includes(w)).map(singular).join(" ");
const BASE = { kg: ["g", 1000], l: ["ml", 1000] };
const show = (n, unit) => {
  if (unit === "g" || unit === "ml") return measured(n, unit) || `${trim(round(n))} ${unit}`;
  return `${figure(n, unit)}${unit ? " " + unit : ""}`;
};

/** One of a recipe's ingredients, as `line` has it for the number of people: {name, n, unit}, or as it was written if there's no amount to add up. */
function ingredient(written, line) {
  if (!line.scaled || !amountOf(written)) return { name: line.text, n: 0, unit: "", asWritten: true };
  const x = amountOf(line.text);
  return { name: x.rest.trim() || line.text, n: x.high ?? x.low, unit: x.unit };
}
/** What one dish needs, from its recipe if it has one, and otherwise from the library. */
function needs(d, guests) {
  const written = d.recipe?.ingredients;
  if (written?.length) return recipeFor(d, guests).lines.map((line, k) => ingredient(written[k], line));
  const joint = d.kg && JOINT[d.lib] ? [{ name: JOINT[d.lib] + (d.frozen ? " (frozen)" : ""), n: Number(d.kg), unit: "kg" }] : [];
  const buy = LIBRARY.find((x) => x.key === d.lib)?.buy || [];
  return [...joint, ...buy.map(([name, each, unit]) => ({ name, n: each ? each * guests : 0, unit: unit || "" }))];
}
/** Put something `dish` needs in `rows`, with any there is already. */
function addTo(rows, dish, { name, n, unit, ...more }) {
  const [u, times] = BASE[unit] || [unit, 1];
  const plain = plainName(name);
  if (!plain) return;
  const key = `${plain}${n ? "-" + (u || "count") : ""}`.replaceAll(" ", "_").slice(0, 60);
  const row = rows.get(key) || { key, name, n: 0, unit: u, dishes: [], ...more };
  if (n) row.n += n * times;
  if (!row.dishes.includes(dish)) row.dishes.push(dish);
  rows.set(key, row);
}

/** Everything the meal needs, in the order of its dishes: [{key, name, amount, dishes, ticked, own, asWritten}]. Two amounts of the same
 *  thing are added up only when they're in the same kind of unit: two lines are better than one wrong one. */
export function shoppingList(m) {
  const rows = new Map();
  const guests = Number(m.guests) || 6;
  for (const d of inOrder(m.dishes)) for (const x of needs(d, guests)) addTo(rows, d.name, x);
  for (const x of inOrder(m.shop?.own)) rows.set(x.id, { key: x.id, name: x.name, n: 0, unit: "", dishes: [], own: true });
  return [...rows.values()].map(({ n, unit, ...r }) => ({ ...r, amount: n ? show(n, unit) : "", ticked: !!m.shop?.ticked?.[r.key] }));
}
export const shoppingText = (m) => shoppingList(m).filter((r) => !r.ticked).map((r) => `${r.amount ? r.amount + " " : ""}${r.name}`).join("\n");
/** The same as Nimblist takes it: what isn't ticked, 100 at most, within its lengths. */
export const nimblistItems = (m) => shoppingList(m).filter((r) => !r.ticked).slice(0, 100).map((r) => ({ name: r.name.slice(0, 200), ...(r.amount ? { quantity: r.amount.slice(0, 50) } : {}) }));
