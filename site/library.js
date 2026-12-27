/* Suggested timings for common dishes. Every figure is a starting point the cook can edit.
 *
 * Temperatures are FAN degrees C. Each entry's stages(c) gets c.n (people), c.kg (weight), and for some joints c.done
 * (how well done), c.rolled and c.frozen. A stage's `check` ({temp, text}) is asked when the cook says it's done.
 * `contains` is what a dish usually has in it, for people who can't eat something: every entry says, and none is a promise.
 * `buy` is what goes on the shopping list: [name, amount for each person, unit], or just a name where no source gives one.
 *
 * Meat timings come from the sources below, all checked on 2026-12-22, and tests/planner.test.js pins them: change a
 * figure, its source here and the test together. A source's conventional temperature is 20 higher than the fan one.
 *
 *   FSA    Food Standards Agency, https://www.gov.uk/government/publications/christmas-food-hygiene/christmas-food-hygiene
 *          Turkey at 180C / 160C fan: under 4.5 kg, 45 min/kg + 20; 4.5-6.5 kg, 40 min/kg; over 6.5 kg, 35 min/kg.
 *          Chicken at 180C / 160C fan: 45 min/kg + 20. Goose at 200C / 180C fan: 35 min/kg. Duck at 200C / 180C fan: 45 min/kg.
 *          Defrosting a turkey, or a crown with no instructions: in the fridge, 10-12 hours per kg (the longer is used here),
 *          never at room temperature. Nothing there gives a time for other birds or joints, so it isn't offered for them.
 *          Stuffing goes in its own tin, not in the bird.
 *   FSA-D  https://www.gov.uk/government/publications/how-to-chill-freeze-and-defrost-food-safely/how-to-chill-freeze-and-defrost-food-safely
 *          Use food within 24 hours of its being fully defrosted.
 *   FSA-T  https://www.gov.uk/government/publications/cooking-your-food/cooking-your-food
 *          The middle must reach 70C for 2 minutes or the equivalent, such as 75C for 30 seconds. Poultry, pork and rolled
 *          joints have to be cooked right through; whole cuts of beef and lamb can be pink inside if the outside is seared.
 *   AHDB   Simply Beef and Lamb, https://www.simplybeefandlamb.co.uk/how-to-cook-beef/how-to-cook-roast-beef/
 *          and https://www.simplybeefandlamb.co.uk/how-to-cook-lamb/how-to-roast-lamb/
 *          At 180C / 160C fan. Beef, rare: 20 min per 450 g + 20, which is 45 min/kg + 20; about 60C inside.
 *          Beef and lamb, medium: 25 min per 450 g + 25, which is 56 min/kg + 25; about 70C (lamb 70-75C).
 *          Well done: 30 min per 450 g + 30, which is 67 min/kg + 30; beef about 80C, lamb 75-80C.
 *          It gives no time for pink lamb, so that isn't offered. Beef comes out of the fridge an hour before roasting.
 *   LP     Love Pork (also AHDB), https://www.lovepork.co.uk/recipes/pork-leg-roast-with-apples/
 *          Leg at 180C / 160C fan after a hot start: 30 min per 450 g + 30 in all, which is 67 min/kg + 30; 75C; rest 10-20 min.
 *          https://www.lovepork.co.uk/discover-pork/how-to-guides/gammon-ham/gammon-ham-faqs/
 *          Gammon, boiled: 20 min per 450 g + 20, which is 44 min/kg + 20.
 *   W      Which?, https://www.which.co.uk/reviews/food-and-drink/article/complete-christmas-dinner-menu/how-to-cook-roast-beef
 *          Beef: rare 55-60C, medium-rare 65-70C, well done 75C; rest 15-60 min.
 *          https://www.which.co.uk/reviews/food-and-drink/article/how-to-roast-a-leg-of-lamb-a6PGU0t3g9lJ
 *          Lamb: pink about 60C, well done about 72C; rest 15-20 min.
 *   Q      Q Guild of Butchers, https://qguild.co.uk/assets/memberpdfs/Q_Guild_Recommended_Cooking_Times_Flier.pdf
 *          Rest a roast for 20 min, loosely covered with foil.
 *   GG     States of Guernsey, Christmas Dinner Portion Planner, https://www.gov.gg/CHttpHandler.ashx?id=122401&p=0
 *          Turkey: 3-4.5 kg for 6 to 8, 4-6 kg for 8 to 10, 6-6.5 kg for 12 to 15; a 2-2.5 kg crown for 6. For each person: 250 g of
 *          potatoes, 80 g each of sprouts, carrots and parsnips, 2-3 pigs in blankets, 2-3 stuffing balls, 120 ml of gravy, 25 g of cranberry.
 *   BU     Butchr, https://butchr.co.uk/choosing-the-right-joint-size/: 250 g a person boneless, 350-400 g on the bone.
 *          Neither covers goose or duck, so those don't follow the number of people.
 *   B      Booths, https://orders.booths.co.uk/cooking-your-meat: rest goose 30 min and turkey 90 min or more.
 */
const hands = (name, min, o = {}) => ({ name, min, hands: true, uses: "", space: 0, temp: 0, maxWait: 0, ...o });
const oven = (name, min, temp, space = 1, o = {}) => ({ name, min, hands: false, uses: "oven", space, temp, maxWait: 5, ...o });
const hob = (name, min, o = {}) => ({ name, min, hands: false, uses: "hob", space: 1, temp: 0, maxWait: 5, ...o });
/** How long a pan of water takes to come to the boil: a guide, longer for a big one. A stage's minutes are all of it, from starting to done, so
 *  that includes heating up and draining. The packet's or recipe's own minutes are only the last part. */
const toBoil = (n) => (n > 8 ? 12 : 8);
/** Vegetables that go into water that's boiling already: a reminder says when. */
const boil = (name, c, min, o = {}) => hob(name, toBoil(c.n) + min, { note: `About ${toBoil(c.n)} min for the water to boil, then ${min}.`, once: [{ at: toBoil(c.n), text: "Put them in, once it's boiling" }], ...o });
const wait = (name, min, o = {}) => ({ name, min, hands: false, uses: "", space: 0, temp: 0, maxWait: 0, ...o });
const r5 = (x) => Math.max(5, Math.round(x / 5) * 5);
const trays = (c, per = 8) => Math.max(1, Math.ceil(c.n / per));

const DAY = 1440;
const HALF = 720;

export function turkeyMinutes(kg) {
  if (kg < 4.5) return r5(kg * 45 + 20);
  return r5(kg * (kg <= 6.5 ? 40 : 35));
}

const poultry = "Done at 75°C in the thickest part, juices clear.";
const hot = (temp, text = "") => ({ temp, text });
const BIRD = hot(75, "The juices should run clear, with no pink meat.");       // FSA-T
const half = (x) => Math.max(0.5, Math.round(x * 2) / 2);
const each = (kg, least = 0) => (n) => Math.max(least, half(n * kg));
/** Moving it is a job for someone who's up; what follows takes days and looks after itself. FSA, FSA-D. */
const thaw = (kg) => [
  hands("Move it from the freezer to the fridge", 5, { maxWait: 0, awake: true, note: "On the bottom shelf, in a covered container big enough to catch the drips." }),
  wait("Defrost in the fridge", Math.ceil(kg * 12) * 60, { maxWait: DAY, thaw: true, note: "12 hours for each kg. The packet wins. Check there's no ice inside before it goes in the oven." }),
];
const DONE = { rare: "Rare", medium: "Medium", well: "Well done" };
/** `roast` is [minutes per kg, plus, check, note], where `check` is the core temperature it's timed for. With `o.done`, there's a choice of them, by name. */
const joint = (key, name, also, kg, roast, rest, o = {}) => ({
  key, name, also, cat: "Mains", kg, main: true, contains: ["meat"], ...(o.per ? { per: o.per } : {}), ...(o.done ? { done: Object.keys(o.done) } : {}),
  stages: (c) => {
    const [perKg, plus, check, note] = o.done?.[c.done] || roast;
    return [
      hands("Season and prepare", 10, { maxWait: 60, note: o.prep || "" }),
      oven("Roast", r5(c.kg * perKg + plus), o.temp || 160, 1, { maxWait: 0, every: o.every || 0, everyText: o.every ? "baste" : "", note, check }),
      wait("Rest, covered with foil", rest, { maxWait: rest }),
      hands("Carve", 10, { maxWait: 10 }),
    ];
  },
});

const BEEF_MEDIUM = "Timed for medium, 70°C inside. A rolled joint needs 70°C right through.";
const LAMB_MEDIUM = "Timed for medium, 70°C inside. A rolled joint needs 70°C right through.";
const AIR = { uses: "airfryer", temp: 180, space: 1 };

export const LIBRARY = [
  { key: "turkey", name: "Roast turkey", also: "whole bird christmas", cat: "Mains", kg: 5, per: (n) => Math.max(3, half(n <= 12 ? n * 0.5 : n * 0.45)), freezes: true, main: true, contains: ["meat", "dairy"], stages: (c) => [
    ...(c.frozen ? thaw(c.kg) : []),
    hands("Season and butter", 15, { maxWait: 60 }),
    oven("Roast", turkeyMinutes(c.kg), 160, 2, { maxWait: 0, every: 60, everyText: "baste", check: BIRD, note: `${poultry} Weigh it with any stuffing in, and follow the packet if it differs.` }),
    wait("Rest, loosely covered", 45, { maxWait: 45 }),
    hands("Carve", 15, { maxWait: 10 }),
  ] },
  { key: "crown", name: "Turkey crown", also: "breast", cat: "Mains", kg: 2.5, per: each(0.4, 1.5), freezes: true, main: true, contains: ["meat", "dairy"], stages: (c) => [
    ...(c.frozen ? thaw(c.kg) : []),
    hands("Season and butter", 10, { maxWait: 60 }),
    oven("Roast", turkeyMinutes(c.kg), 160, 1, { maxWait: 0, every: 45, everyText: "baste", check: BIRD, note: `${poultry} Follow the packet if it differs.` }),
    wait("Rest, loosely covered", 30, { maxWait: 30 }),
    hands("Carve", 10, { maxWait: 10 }),
  ] },
  joint("chicken", "Roast chicken", "whole bird", 1.8, [45, 20, BIRD, poultry], 20, { per: each(0.4, 1.5) }),                       // FSA; rest Q
  joint("goose", "Roast goose", "bird christmas", 4.5,                                  // FSA; rest B
    [35, 0, BIRD, `${poultry} Pour off the fat each time you check; keep it for the potatoes.`], 30, { temp: 180, every: 45 }),
  joint("duck", "Roast duck", "bird", 2, [45, 0, BIRD, poultry], 20, { temp: 180 }),                       // FSA; rest Q
  joint("beef", "Roast beef", "topside sirloin rib joint medium rare", 2, [56, 25, hot(70, "That's medium."), BEEF_MEDIUM], 30, { per: each(0.25, 1), prep: "Take it out of the fridge an hour before it goes in.", done: {      // AHDB; weight BU
    rare: [45, 20, hot(60, "That's rare. The outside should be well browned."), "Timed for rare, 60°C inside. Only for a whole joint that isn't rolled or boned."],
    medium: [56, 25, hot(70, "That's medium."), BEEF_MEDIUM], well: [67, 30, hot(80, "That's well done."), "Timed for well done, 80°C inside."] } }),
  joint("lamb", "Roast leg of lamb", "shoulder joint", 2, [56, 25, hot(70, "That's medium."), LAMB_MEDIUM], 20, { per: each(0.35, 1.5), done: {      // AHDB; weight BU
    medium: [56, 25, hot(70, "That's medium."), LAMB_MEDIUM], well: [67, 30, hot(75, "That's well done."), "Timed for well done, 75°C inside."] } }),
  { key: "pork", name: "Roast pork with crackling", also: "loin leg joint", cat: "Mains", kg: 2, per: each(0.25, 1), main: true, contains: ["meat"], stages: (c) => [
    hands("Dry, score and salt the skin", 10, { maxWait: 60 }),
    oven("Hot blast for crackling", 25, 220, 1, { maxWait: 0 }),
    oven("Roast", r5(c.kg * 67 + 30 - 25), 160, 1, { maxWait: 0, check: hot(75, "The juices should run clear."), note: "At least 75°C in the middle." }),   // LP, less the blast
    wait("Rest", 20, { maxWait: 25, note: "Leave the crackling uncovered or it softens." }),
    hands("Carve", 10, { maxWait: 10 }),
  ] },
  { key: "gammon", name: "Glazed ham", also: "gammon joint christmas", cat: "Mains", kg: 2, per: each(0.25, 1), main: true, contains: ["meat"], stages: (c) => [
    hob("Bring to the boil", r5(c.kg * 5 + 10), { maxWait: 0, note: "In a big pan of cold water. The simmering is timed from when it bubbles." }),
    hob("Simmer", r5(c.kg * 44 + 20), { maxWait: 60, check: hot(75), note: "At least 75°C in the middle. Can be done the day before and chilled." }),
    hands("Skin, score and glaze", 15, { maxWait: 30 }),
    oven("Bake the glaze", 30, 180, 1, { every: 15, everyText: "baste with glaze", maxWait: 0 }),
    wait("Rest", 15, { maxWait: 90 }),
    hands("Carve", 10, { maxWait: 30 }),
  ] },
  { key: "salmon", name: "Side of salmon", also: "fish", cat: "Mains", main: true, contains: ["fish"], buy: [["side of salmon"], ["lemons"]], stages: () => [
    hands("Season and top", 10, { maxWait: 120 }), oven("Bake", 20, 180, 1, { maxWait: 0 }), wait("Rest", 5, { maxWait: 20 })] },
  { key: "nutroast", name: "Nut roast", also: "vegetarian vegan loaf", cat: "Mains", main: true, contains: ["nuts", "egg", "gluten"], buy: [["nuts"], ["breadcrumbs"], ["eggs"], ["onions"]], stages: () => [
    hands("Mix and fill the tin", 25, { maxWait: DAY }), oven("Bake", 50, 160, 1, { maxWait: 0 }), wait("Cool in the tin", 10, { maxWait: 20 })] },
  { key: "wellington", name: "Mushroom wellington", also: "vegetarian vegan pastry", cat: "Mains", main: true, contains: ["gluten", "egg", "dairy"], buy: [["mushrooms"], ["puff pastry"], ["spinach"], ["eggs"]], stages: () => [
    hands("Make the filling and wrap", 45, { maxWait: 0 }), wait("Chill in the fridge", 30, { maxWait: DAY }),
    oven("Bake", 40, 180, 1, { maxWait: 0 }), wait("Rest", 10, { maxWait: 15 })] },
  { key: "stuffedsquash", name: "Stuffed squash", also: "vegetarian vegan butternut", cat: "Mains", main: true, contains: ["nuts"], buy: [["butternut squash"], ["rice"], ["chestnuts"], ["herbs"]], stages: () => [
    hands("Halve and scoop out", 10, { maxWait: 120 }), oven("Roast", 40, 180, 1, { maxWait: 60 }), hands("Fill", 15, { maxWait: 120 }), oven("Bake", 25, 180, 1, { maxWait: 15 })] },
  { key: "veglasagne", name: "Vegetable lasagne", also: "vegetarian pasta", cat: "Mains", main: true, contains: ["gluten", "dairy"], buy: [["lasagne sheets"], ["courgettes"], ["peppers"], ["tinned tomatoes"], ["mozzarella"], ["milk"]], stages: () => [
    hands("Cook the vegetables and sauce", 45, { maxWait: DAY }), hands("Layer it up", 15, { maxWait: DAY }), oven("Bake", 45, 170, 1, { maxWait: 0 }), wait("Stand", 10, { maxWait: 20 })] },

  { key: "roasties", name: "Roast potatoes", also: "spuds roasties", cat: "Sides", contains: [], buy: [["potatoes", 250, "g"], ["goose fat or oil"]], stages: (c) => [
    hands("Peel and cut", r5(5 + c.n * 1.5), { maxWait: HALF, note: "Keep them in cold water until needed." }),
    hob("Parboil", c.n > 8 ? 25 : 20, { maxWait: 0, space: c.n > 10 ? 2 : 1, note: "From cold water: about 8 min once it's boiling, and it takes a while to get there." }),
    hands("Drain and rough up", 5, { maxWait: 120, note: "Put the fat in the oven to heat a few minutes before they go in." }),
    oven("Roast", 55, 200, trays(c), { every: 25, everyText: "turn", maxWait: 10 }),
  ] },
  { key: "parsnips", name: "Roast parsnips", also: "honey", cat: "Sides", contains: [], buy: [["parsnips", 80, "g"], ["honey"]], stages: (c) => [
    hands("Peel and cut", r5(3 + c.n), { maxWait: 240 }), oven("Roast", 40, 180, trays(c, 10), { every: 20, everyText: "turn", maxWait: 10, alt: { ...AIR, min: 20, space: trays(c, 6) } })] },
  { key: "roastcarrots", name: "Roast carrots", also: "honey glazed", cat: "Sides", contains: [], buy: [["carrots", 80, "g"], ["honey"]], stages: (c) => [
    hands("Peel and cut", r5(3 + c.n), { maxWait: 240 }), oven("Roast", 40, 180, trays(c, 10), { every: 20, everyText: "turn", maxWait: 10, alt: { ...AIR, min: 20, space: trays(c, 6) } })] },
  { key: "pigs", name: "Pigs in blankets", also: "sausages bacon christmas", cat: "Sides", contains: ["meat", "gluten"], buy: [["chipolatas", 3, ""], ["streaky bacon"]], stages: (c) => [
    hands("Wrap", r5(5 + c.n), { maxWait: DAY, note: "Can be done the day before and kept in the fridge." }),
    oven("Cook", 35, 180, trays(c, 12), { every: 18, everyText: "turn", maxWait: 30, check: hot(75, "Cut the fattest one open."), note: "Fine for half an hour under foil." })] },
  { key: "stuffing", name: "Stuffing", also: "sage onion balls christmas", cat: "Sides", contains: ["meat", "gluten", "egg"], buy: [["stuffing balls", 3, ""], ["sausage meat"]], stages: () => [
    hands("Mix and shape", 15, { maxWait: DAY }), oven("Bake", 30, 180, 1, { maxWait: 30, check: hot(75, "Only if there's meat in it."), note: "If it contains sausage meat, check it's 75°C in the middle." })] },
  { key: "yorkshires", name: "Yorkshire puddings", also: "yorkies", cat: "Sides", contains: ["gluten", "egg", "dairy"], buy: [["plain flour"], ["eggs"], ["milk"]], last: true, stages: () => [
    hands("Make the batter", 5, { maxWait: DAY }), oven("Heat the oil in the tin", 10, 210, 1, { maxWait: 0 }),
    hands("Pour in the batter", 2, { maxWait: 0 }), oven("Bake", 22, 210, 1, { maxWait: 3, note: "Don't open the door until they're done." })] },
  { key: "sprouts", name: "Brussels sprouts", also: "chestnuts bacon christmas greens", cat: "Sides", contains: ["meat", "nuts"], buy: [["Brussels sprouts", 80, "g"], ["bacon"], ["chestnuts"]], stages: (c) => [
    hands("Trim", r5(c.n * 1), { maxWait: DAY }), boil("Boil", c, 6, { maxWait: 60 }),
    hob("Fry with bacon and chestnuts", 12, { hands: true, maxWait: 5, note: "Cut up the bacon and chestnuts, and give the bacon about 5 min before the sprouts go in." })] },
  { key: "redcabbage", name: "Braised red cabbage", also: "christmas", cat: "Sides", contains: [], buy: [["red cabbage"], ["apples"], ["red wine vinegar"]], stages: () => [
    hands("Shred", 15, { maxWait: HALF }), hob("Simmer gently", 90, { every: 30, everyText: "stir", maxWait: 2 * DAY, note: "Better made the day before." }),
    hob("Reheat", 10, { maxWait: 20 })] },
  { key: "cauli", name: "Cauliflower cheese", also: "", cat: "Sides", contains: ["dairy", "gluten"], buy: [["cauliflower"], ["cheddar"], ["milk"], ["butter"], ["plain flour"]], stages: (c) => [
    boil("Boil the cauliflower", c, 8, { maxWait: 60 }), hob("Make the sauce and assemble", 20, { hands: true, maxWait: DAY }),
    oven("Bake", 30, 180, 1, { maxWait: 15 })] },
  { key: "dauphinoise", name: "Potato dauphinoise", also: "gratin cream", cat: "Sides", contains: ["dairy"], buy: [["potatoes"], ["double cream"], ["garlic"]], stages: () => [
    hands("Slice and layer", 25, { maxWait: 60 }), oven("Bake", 80, 150, 1, { maxWait: 30 })] },
  { key: "mash", name: "Mashed potato", also: "", cat: "Sides", contains: ["dairy"], buy: [["potatoes"], ["butter"], ["milk"]], stages: (c) => [
    hands("Peel and cut", r5(5 + c.n), { maxWait: HALF }), hob("Boil", toBoil(c.n) + 17, { maxWait: 2, note: "From cold water: about 15 min once it's boiling, then drain." }), hands("Mash", 6, { maxWait: 20 })] },
  { key: "carrots", name: "Boiled carrots", also: "", cat: "Sides", contains: [], buy: [["carrots", 80, "g"]], stages: (c) => [
    hands("Peel and slice", r5(c.n), { maxWait: 240 }), hob("Boil", toBoil(c.n) + 10, { maxWait: 5, note: "From cold water: about 10 min once it's boiling." })] },
  { key: "greenbeans", name: "Green beans", also: "", cat: "Sides", contains: [], buy: [["green beans"]], stages: (c) => [
    hands("Trim", 5, { maxWait: 240 }), boil("Boil", c, 6, { maxWait: 5 })] },
  { key: "broccoli", name: "Broccoli", also: "tenderstem", cat: "Sides", contains: [], buy: [["broccoli"]], stages: (c) => [
    hands("Cut", 5, { maxWait: 240 }), boil("Steam", c, 6, { maxWait: 4 })] },
  { key: "cabbage", name: "Buttered cabbage", also: "savoy greens kale", cat: "Sides", contains: ["dairy"], buy: [["savoy cabbage"], ["butter"]], stages: (c) => [
    hands("Shred", 5, { maxWait: 240 }), boil("Steam and butter", c, 5, { maxWait: 5 })] },
  { key: "peas", name: "Peas", also: "", cat: "Sides", contains: [], buy: [["frozen peas"]], stages: (c) => [boil("Boil", c, 4, { maxWait: 5, alt: { uses: "microwave", min: 6, temp: 0, space: 1 } })] },
  { key: "squash", name: "Roast squash", also: "butternut sweet potato pumpkin", cat: "Sides", contains: [], buy: [["butternut squash"], ["olive oil"]], stages: (c) => [
    hands("Cut into wedges", r5(5 + c.n), { maxWait: 240 }), oven("Roast", 45, 180, trays(c, 8), { every: 25, everyText: "turn", maxWait: 15 })] },
  { key: "beetroot", name: "Roast beetroot", also: "beets", cat: "Sides", contains: [], buy: [["beetroot"], ["olive oil"]], stages: () => [
    hands("Scrub and wrap in foil", 10, { maxWait: HALF }), oven("Roast", 60, 180, 1, { maxWait: 30 }), hands("Peel and cut", 10, { maxWait: 60 })] },
  { key: "rootmash", name: "Carrot and swede mash", also: "root honeyed swede", cat: "Sides", contains: ["dairy"], buy: [["swede"], ["carrots"], ["butter"]], stages: (c) => [
    hands("Peel and cut", r5(8 + c.n), { maxWait: HALF }), hob("Boil", toBoil(c.n) + 22, { maxWait: 5, note: "From cold water: about 20 min once it's boiling, then drain." }), hands("Mash with butter", 6, { maxWait: 30 })] },
  { key: "leeks", name: "Creamed leeks", also: "cream", cat: "Sides", contains: ["dairy"], buy: [["leeks"], ["double cream"], ["butter"]], stages: (c) => [
    hands("Slice and wash", r5(5 + c.n / 2), { maxWait: HALF }), hob("Soften and add the cream", 18, { every: 6, everyText: "stir", maxWait: 20 })] },
  { key: "petitpois", name: "Braised petits pois", also: "peas lettuce francaise", cat: "Sides", contains: ["dairy"], buy: [["frozen petits pois"], ["little gem lettuce"], ["spring onions"], ["butter"]], stages: () => [
    hands("Slice the lettuce and onions", 5, { maxWait: 120 }), hob("Braise", 10, { maxWait: 15 })] },
  { key: "salad", name: "Green salad", also: "leaves dressing", cat: "Sides", contains: [], buy: [["salad leaves"], ["cucumber"], ["olive oil"], ["lemons"]], stages: () => [
    hands("Wash, dry and make the dressing", 10, { maxWait: 240, note: "Dress it at the table." })] },
  { key: "newpotatoes", name: "New potatoes", also: "boiled jersey", cat: "Sides", contains: ["dairy"], buy: [["new potatoes", 250, "g"], ["butter"]], stages: (c) => [
    hands("Scrub", 8, { maxWait: HALF }), hob("Boil", toBoil(c.n) + 17, { maxWait: 15, note: "From cold water: about 15 min once it's boiling." })] },
  { key: "rice", name: "Rice", also: "basmati", cat: "Sides", contains: [], buy: [["rice"]], stages: () => [
    hob("Cook, covered", 17, { maxWait: 0, note: "About 5 min to come to the boil, then 12." }), wait("Stand, covered", 10, { maxWait: 15, note: "Serve it hot, and don't keep it warm for long: chill any left within an hour." })] },

  { key: "gravy", name: "Gravy", also: "from the roasting tin juices", cat: "Sauces", afterMain: true, contains: ["meat", "gluten"], buy: [["stock", 120, "ml"], ["plain flour"]], stages: () => [
    hob("Make in the roasting tin", 15, { hands: true, maxWait: 30, note: "Needs the juices, so it waits for the roast to come out." })] },
  { key: "gravyahead", name: "Make-ahead gravy", also: "vegetarian", cat: "Sauces", contains: ["gluten"], buy: [["stock", 120, "ml"], ["onions"], ["plain flour"]], stages: () => [
    hob("Simmer and strain", 45, { maxWait: 2 * DAY }), hob("Reheat", 8, { maxWait: 15 })] },
  { key: "breadsauce", name: "Bread sauce", also: "christmas", cat: "Sauces", contains: ["gluten", "dairy"], buy: [["white bread"], ["milk"], ["onions"], ["cloves"]], stages: () => [
    hob("Warm the milk with the onion and spices", 8, { maxWait: 0 }), wait("Infuse", 30, { maxWait: 120 }),
    hob("Add the bread and thicken", 10, { maxWait: 30 })] },
  { key: "cranberry", name: "Cranberry sauce", also: "christmas", cat: "Sauces", contains: [], buy: [["cranberries", 25, "g"], ["sugar"], ["oranges"]], stages: () => [
    hob("Simmer", 15, { maxWait: 0 }), wait("Cool", 30, { maxWait: 3 * DAY })] },
  { key: "horseradish", name: "Horseradish sauce", also: "beef cream", cat: "Sauces", contains: ["dairy"], buy: [["horseradish"], ["creme fraiche"]], stages: () => [
    hands("Mix", 5, { maxWait: DAY })] },
  { key: "mint", name: "Mint sauce", also: "lamb", cat: "Sauces", contains: [], buy: [["fresh mint"], ["white wine vinegar"], ["sugar"]], stages: () => [
    hands("Chop and mix", 8, { maxWait: DAY }), wait("Stand", 20, { maxWait: DAY })] },
  { key: "applesauce", name: "Apple sauce", also: "pork", cat: "Sauces", contains: [], buy: [["cooking apples"], ["sugar"]], stages: () => [
    hands("Peel and chop", 8, { maxWait: 60 }), hob("Simmer", 15, { every: 5, everyText: "stir", maxWait: 0 }), wait("Cool", 20, { maxWait: 3 * DAY })] },
  { key: "parsleysauce", name: "Parsley sauce", also: "ham fish white", cat: "Sauces", contains: ["dairy", "gluten"], buy: [["parsley"], ["milk"], ["butter"], ["plain flour"]], stages: () => [
    hob("Make", 12, { hands: true, maxWait: 20 })] },
  { key: "cheesesauce", name: "Cheese sauce", also: "mornay", cat: "Sauces", contains: ["dairy", "gluten"], buy: [["cheddar"], ["milk"], ["butter"], ["plain flour"]], stages: () => [
    hob("Make", 12, { hands: true, maxWait: 20 })] },
  { key: "brandybutter", name: "Brandy butter", also: "christmas rum", cat: "Sauces", ready: -45, contains: ["dairy"], buy: [["butter"], ["icing sugar"], ["brandy"]], stages: () => [
    hands("Beat", 10, { maxWait: 0 }), wait("Chill", 60, { maxWait: 3 * DAY })] },

  { key: "soup", name: "Soup", also: "starter", cat: "Starters", ready: 40, contains: [], buy: [["soup vegetables"], ["stock"], ["bread"]], stages: () => [
    hands("Chop", 15, { maxWait: HALF }), hob("Simmer and blend", 35, { maxWait: 2 * DAY }), hob("Reheat", 8, { maxWait: 15 })] },
  { key: "smokedsalmon", name: "Smoked salmon plates", also: "starter blinis", cat: "Starters", ready: 40, contains: ["fish", "gluten", "dairy"], buy: [["smoked salmon"], ["lemons"], ["blinis or brown bread"], ["creme fraiche"]], stages: () => [
    hands("Plate up", 15, { maxWait: 45 })] },
  { key: "prawns", name: "Prawn cocktail", also: "starter", cat: "Starters", ready: 40, contains: ["shellfish", "egg"], buy: [["cooked prawns"], ["mayonnaise"], ["tomato ketchup"], ["lettuce"], ["lemons"]], stages: () => [
    hands("Make the sauce and assemble", 20, { maxWait: 60 })] },
  { key: "camembert", name: "Baked camembert", also: "starter cheese", cat: "Starters", ready: 40, contains: ["dairy"], buy: [["camembert"], ["garlic"], ["bread"]], stages: () => [
    hands("Score and stud", 5, { maxWait: 240 }), oven("Bake", 20, 160, 1, { maxWait: 10 })] },
  { key: "rolls", name: "Bread rolls", also: "part-baked", cat: "Starters", ready: 40, contains: ["gluten"], buy: [["part-baked rolls"], ["butter"]], stages: () => [oven("Bake", 10, 180, 1, { maxWait: 20 })] },
  { key: "pate", name: "Pâté and toast", also: "pate starter", cat: "Starters", ready: 40, contains: ["meat", "dairy", "gluten"], buy: [["pâté"], ["bread"], ["chutney"]], stages: () => [
    hands("Plate up", 10, { maxWait: 45 }), hands("Make the toast", 8, { maxWait: 10 })] },
  { key: "bruschetta", name: "Bruschetta", also: "tomato starter", cat: "Starters", ready: 40, contains: ["gluten"], buy: [["ciabatta"], ["tomatoes"], ["basil"], ["garlic"]], stages: () => [
    hands("Chop the tomatoes", 10, { maxWait: 120 }), oven("Toast the bread", 8, 180, 1, { maxWait: 10 }), hands("Top", 5, { maxWait: 10 })] },
  { key: "melon", name: "Melon", also: "starter fruit", cat: "Starters", ready: 40, contains: [], buy: [["melon"]], stages: () => [
    hands("Slice", 10, { maxWait: 90 })] },

  { key: "xmaspud", name: "Christmas pudding (steamed)", also: "", cat: "Puddings", ready: -45, contains: ["gluten", "egg", "nuts", "dairy"], buy: [["Christmas pudding"], ["brandy"], ["brandy butter or cream"]], stages: () => [
    hob("Steam to reheat", 120, { alt: { uses: "microwave", min: 8, temp: 0, space: 1 }, every: 40, everyText: "top up the water", maxWait: 30, note: "Check the packet: sizes vary a lot." }),
    hands("Turn out and light", 5, { maxWait: 0 })] },
  { key: "xmaspudmw", name: "Christmas pudding (microwave)", also: "", cat: "Puddings", ready: -45, contains: ["gluten", "egg", "nuts", "dairy"], buy: [["Christmas pudding"], ["brandy"], ["brandy butter or cream"]], stages: () => [
    { name: "Microwave", min: 8, hands: false, uses: "microwave", space: 1, temp: 0, maxWait: 5, note: "Check the packet for your size and wattage." },
    hands("Turn out and light", 5, { maxWait: 0 })] },
  { key: "mincepies", name: "Mince pies", also: "christmas", cat: "Puddings", ready: -45, contains: ["gluten", "dairy", "egg"], buy: [["mincemeat"], ["shortcrust pastry"], ["eggs"]], stages: () => [
    hands("Roll, fill and top", 30, { maxWait: DAY }), oven("Bake", 20, 180, 1, { maxWait: 30 })] },
  { key: "trifle", name: "Trifle", also: "christmas", cat: "Puddings", ready: -45, contains: ["gluten", "egg", "dairy"], buy: [["sponge fingers"], ["jelly"], ["raspberries"], ["custard"], ["double cream"]], stages: () => [
    hands("Make the jelly and sponge layer", 15, { maxWait: 0 }), wait("Set in the fridge", 180, { maxWait: DAY }),
    hands("Custard and cream", 15, { maxWait: DAY })] },
  { key: "crumble", name: "Fruit crumble", also: "apple", cat: "Puddings", ready: -45, contains: ["gluten", "dairy"], buy: [["cooking apples"], ["plain flour"], ["butter"], ["sugar"]], stages: () => [
    hands("Prepare the fruit and topping", 25, { maxWait: HALF }), oven("Bake", 40, 170, 1, { maxWait: 20 })] },
  { key: "custard", name: "Custard", also: "", cat: "Puddings", ready: -45, contains: ["egg", "dairy"], buy: [["milk"], ["eggs"], ["vanilla"], ["sugar"]], stages: () => [hob("Make", 12, { hands: true, maxWait: 10 })] },
  { key: "cheeseboard", name: "Cheeseboard", also: "", cat: "Puddings", ready: -75, contains: ["dairy", "gluten"], buy: [["cheeses"], ["biscuits for cheese"], ["grapes"], ["chutney"]], stages: () => [
    wait("Bring to room temperature", 60, { maxWait: 60 }), hands("Lay out with biscuits", 5, { maxWait: 30 })] },
  { key: "pavlova", name: "Pavlova", also: "meringue", cat: "Puddings", ready: -45, contains: ["egg", "dairy"], buy: [["eggs"], ["caster sugar"], ["double cream"], ["berries"]], stages: () => [
    hands("Make the meringue", 20, { maxWait: 0 }), oven("Bake", 90, 110, 1, { maxWait: 0 }), wait("Cool", 120, { maxWait: 2 * DAY, note: "Leave it in the oven if nothing else needs it." }), hands("Fill", 10, { maxWait: 60 })] },
  { key: "yulelog", name: "Yule log", also: "chocolate christmas roulade", cat: "Puddings", ready: -45, contains: ["gluten", "egg", "dairy"], buy: [["dark chocolate"], ["eggs"], ["double cream"], ["plain flour"]], stages: () => [
    hands("Make the sponge", 20, { maxWait: 0 }), oven("Bake", 12, 180, 1, { maxWait: 0 }), wait("Cool, rolled up", 60, { maxWait: HALF }), hands("Fill and ice", 25, { maxWait: DAY })] },
  { key: "cheesecake", name: "Cheesecake", also: "no bake", cat: "Puddings", ready: -45, contains: ["dairy", "gluten"], buy: [["cream cheese"], ["digestive biscuits"], ["double cream"], ["butter"]], stages: () => [
    hands("Make", 30, { maxWait: 0 }), wait("Set in the fridge", 360, { maxWait: 2 * DAY })] },
  { key: "stickytoffee", name: "Sticky toffee pudding", also: "date sponge", cat: "Puddings", ready: -45, contains: ["gluten", "egg", "dairy"], buy: [["dates"], ["dark brown sugar"], ["eggs"], ["double cream"], ["butter"]], stages: () => [
    hands("Make the batter", 20, { maxWait: 20 }), oven("Bake", 35, 160, 1, { maxWait: DAY }), hob("Warm the sauce", 8, { hands: true, maxWait: 20 })] },
  { key: "applepie", name: "Apple pie", also: "fruit pastry", cat: "Puddings", ready: -45, contains: ["gluten", "dairy", "egg"], buy: [["cooking apples"], ["shortcrust pastry"], ["sugar"], ["eggs"]], stages: () => [
    hands("Fill and top", 35, { maxWait: HALF }), oven("Bake", 45, 180, 1, { maxWait: 45 })] },
  { key: "fruitsalad", name: "Fruit salad", also: "fresh", cat: "Puddings", ready: -45, contains: [], buy: [["fruit"], ["orange juice"]], stages: () => [
    hands("Cut up", 20, { maxWait: 300 })] },
  { key: "icecream", name: "Ice cream", also: "sorbet soften", cat: "Puddings", ready: -45, contains: ["dairy", "egg"], buy: [["ice cream"]], stages: () => [
    hands("Move it to the fridge to soften", 2, { maxWait: 0 }), wait("Soften", 20, { maxWait: 10 })] },

  { key: "table", name: "Lay the table", also: "", cat: "Other jobs", ready: 30, contains: [], buy: [["napkins"], ["candles"], ["crackers"]], stages: () => [hands("Lay the table", 15, { maxWait: 240 })] },
  { key: "wine", name: "Open and chill drinks", also: "wine", cat: "Other jobs", ready: 30, contains: [], buy: [["wine"], ["soft drinks"]], stages: () => [hands("Open the red, chill the white", 5, { maxWait: 120 })] },
  { key: "plates", name: "Warm the plates", also: "dishes serving hot", cat: "Other jobs", contains: [], stages: () => [
    hands("Put the plates and serving dishes to warm", 5, { maxWait: 25, note: "In an oven that's been turned off, a warming drawer, or a sink of hot water." })] },
  { key: "kettle", name: "Boil the kettle", also: "water vegetables", cat: "Other jobs", ready: 30, contains: [], stages: () => [hands("Fill it and turn it on", 5, { maxWait: 15 })] },
  { key: "butter", name: "Take the butter out", also: "fridge soften", cat: "Other jobs", ready: 30, contains: [], stages: () => [
    hands("Take it out of the fridge", 2, { maxWait: 0 }), wait("Soften", 45, { maxWait: 180 })] },
  { key: "ice", name: "Make ice", also: "drinks cubes freezer", cat: "Other jobs", ready: 30, contains: [], stages: () => [
    hands("Fill the trays", 3, { maxWait: 0 }), wait("Freeze", 360, { maxWait: 7 * DAY })] },
  { key: "clear", name: "Clear up and run the dishwasher", also: "washing tidy empty", cat: "Other jobs", ready: 45, contains: [], stages: () => [hands("Clear up and turn it on", 15, { maxWait: 120, note: "So there's room to serve, and it's empty again after dinner." })] },
];

/** What a joint should weigh for `n` people: from a source where there is one, otherwise the usual size. */
export const weightFor = (e, n) => (e?.per && Number(n) > 0 ? e.per(Number(n)) : e?.kg || 0);
/** How it can be done, as [value, name]. A rolled or boned joint has to be cooked through, so it can't be rare (FSA-T). */
export const doneChoices = (e, rolled) => (e?.done || []).filter((k) => !rolled || k !== "rare").map((k) => [k, DONE[k]]);
/** What a dish can contain, for people who can't eat something. */
export const CONTAINS = ["meat", "fish", "shellfish", "dairy", "egg", "gluten", "nuts"];

export const CATEGORIES = ["Mains", "Sides", "Sauces", "Starters", "Puddings", "Other jobs"];

const words = (t) => t.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter(Boolean);
const stem = (w) => w.replace(/(ies)$/, "y").replace(/(es|s)$/, "");

/** Entries matching what's been typed, best first. Every word has to match something. */
export function find(query, list = LIBRARY) {
  const q = words(query);
  if (!q.length) return list;
  const score = (d) => {
    const name = words(d.name);
    const also = words(d.also || "");
    let total = 0;
    for (const w of q) {
      const hit = (x) => x.startsWith(w) || stem(x) === stem(w);
      if (name.some(hit)) total += 2;
      else if (also.some(hit)) total += 1;
      else return 0;
    }
    return total + 1 / (1 + name.length);
  };
  return list.map((d) => [score(d), d]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([, d]) => d);
}

/** Starter stages for something that isn't in the library. */
export const GENERIC = {
  oven: () => [hands("Prepare", 15, { maxWait: 60 }), oven("Cook", 40, 180, 1, { maxWait: 10 })],
  hob: () => [hands("Prepare", 10, { maxWait: 60 }), hob("Cook", 20, { maxWait: 5 })],
  cold: () => [hands("Prepare", 15, { maxWait: 120 })],
};
