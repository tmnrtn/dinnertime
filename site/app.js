/* The page: routing, views, and what each button does. Timings come from planner.js, saving from store.js, wording
 * from words.js; cooking.js and suggest.js work out the edits. */
import {
  KINDS, TOLERANCE, BREATHER, DISH_UP, NAG, plan, span, toMin, isHot, dial, inOrder, stampOf, alertStamp, busyTimes, couldGoAhead,
  cookCount, cookName, liveStages, liveItems, ovenSteps, runSheet, drift, alerts, reminders, asPlaced, resourcesFor, MAX_STAGE,
  earlyJobs, nextJob, planAlerts, stillFrozen, floating, overtaken,
} from "./planner.js";
import { LIBRARY, CATEGORIES, GENERIC, CONTAINS, find, doneChoices, weightFor } from "./library.js";
import { Store, api, signedInAs, signInAs, wipe } from "./store.js";
import { SOURCE, setupForm, signInForm, joinForm, passwordForm, accountCard, peopleCard, inviteForm, secretBox, shareBody } from "./account.js";
import {
  esc, plural, clock, dayFmt, dayKey, when, localInput, kindOf as kindIn, place, describe, ovenText, readyText, AHEAD, aheadText, checkOf, checkAsk,
  needsText, daysAway, tidyRows, alertWords, spoken, statusLine, replanSummary, kitchenText, mealText, recipeText, changeText, servingLabel,
} from "./words.js";
import {
  applyOps, findStage, agenda, endedBy, startOps, doneOps, undoOps, extendOps, timerOps, readActions, protect, record, surprises,
  lateTicks, keptPlan, startOverOps, dialLogOps, undoDialOps, adjustOps, moveOps, earlyOps, undoEarlyOps, missed, beginOps, asapOps, soonestOps, pauseOps, resumeOps, readingOps, readings, estimate, withActs, nudged, nudgesDue, nudgeOps,
} from "./cooking.js";
import { uid, NUM, stagesFrom, dishFrom, dishFromAi, dishFromRecipe, recipeFromText, recipeChange, notesOps, onceFrom, newOnce, longer, amountsFor, menuDishes, libraryText, libraryEntry, retime, resize, savedFields, kitchenOf, sameKitchen, kitchenOps,
  bundle, unbundle } from "./suggest.js";
import { recipeFor, madeFor, notesOff, shoppingList, shoppingText, nimblistItems } from "./shopping.js";
import { NEEDS, people, dietReport, dietLine, careWith, suggestContains } from "./diets.js";
import { icsFor } from "./calendar.js";
import { candidates, tryOne, best } from "./remedies.js";

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const nowMin = () => Date.now() / 60000;
const LIBDOC = "my-dishes";
const KITCHEN = "my-kitchen";        // the default kitchen: shaped like a meal with no dishes, so the same page edits both

const ICON = {
  back: '<path d="M15 5l-7 7 7 7"/>', gear: '<path d="M4 8h8M18 8h2M4 16h2M12 16h8"/><circle cx="15" cy="8" r="3"/><circle cx="9" cy="16" r="3"/>',
  go: '<path d="M9 5l7 7-7 7"/>', edit: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>', timer: '<circle cx="12" cy="13.500" r="7"/><path d="M12 9.500v4M10 3h4"/>', later: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', print: '<path d="M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>', up: '<path d="M6 14l6-6 6 6"/>', down: '<path d="M6 10l6 6 6-6"/>', bin: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>', check: '<path d="M5 12l5 5 9-10"/>',
  oven: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M7 12h10v5H7zM8 6.5h.5M11.5 6.5h.5"/>',
  hob: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-5 1-9z"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6c-3 0-4-2-6-6 1-1 2-1 3 1z"/>',
  wait: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>', kit: '<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M15 6v12"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20h4"/>', mute: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20h4M4 4l16 16"/>', plate: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/>',
  say: '<path d="M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/>',
  list: '<path d="M9 7h11M9 12h11M9 17h11M4 7l1 1 2-2M4 12l1 1 2-2M4 17l1 1 2-2"/>', heat: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8"/>', screen: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>',
  people: '<circle cx="9" cy="8" r="3.500"/><path d="M3 19c0-4 2.500-6 6-6s6 2 6 6M15.500 5a3.500 3.500 0 0 1 0 6.500M17 13.500c2.500.5 4 2.500 4 5.500"/>',
  camera: '<path d="M4 8h4l2-3h4l2 3h4v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
  spark: '<path d="M12 4l1.800 6.200L20 12l-6.200 1.800L12 20l-1.800-6.200L4 12l6.200-1.800z"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const tile = (type, n = type) => `<span class="ico t-${type}">${icon(n)}</span>`;
/** A stage by name: the action large, with its dish above. It still reads "Turkey: Roast". */
const title = (d, st) => `<b><span class="of">${esc(d.name)}<span class="vh">: </span></span>${esc(st.name)}</b>`;

/* What a stage is, for its colour and icon. Colour is never the only sign: there's a legend, icons and labels. */
const typeOf = (st) => {
  if (!st.uses) return st.hands ? "hand" : "wait";
  const kind = kindOf(st);
  return kind === "oven" || kind === "hob" ? kind : "kit";
};
const TYPES = { hand: "Hands-on", oven: "Oven", hob: "Hob", kit: "Other kit", wait: "Resting or waiting" };
const kindOf = (st) => kindIn(meal(), st);

/* ---------- state ---------- */

let route = { view: "home" };
let lastHtml = "";
// From the server, which never sends secrets. The last answer is kept, so what depends on it is right from the start.
let settings = JSON.parse(localStorage.getItem("dt:settings") || "null");
let settingsFresh = false;
let draft = null;             // the dish being edited: { dish, isNew }
let photos = [];              // pictures of a packet or recipe waiting to be sent: [{type, data}]
let said = { text: "", busy: false };     // "what's happened" on the Cook tab, and what Claude made of it
let menu = { text: "", busy: false };     // a described meal, and Claude's draft of it
let recipes = { list: null, error: "", all: false };      // the cook's Nimblist recipes, fetched when adding a dish
let notes = { busy: false };              // the cook's notes Claude has written, waiting to be accepted
let ganttBy = "dish";
let ganttZoom = 1;
let barPicked = "";           // the stage whose bar was tapped in the chart
let showAllNext = false;
let pressing = false;         // a finger or mouse button is down: don't redraw what's under it
let leaving = false;          // a field has just been left for the next one: don't redraw before that has the focus

let proposal = null;          // a new plan being shown, not yet accepted: { ops, after, meal, moved }
const openHow = new Set();    // stages whose "How" is open, so redrawing doesn't close them
const openStages = new Set(); // stages unfolded in the dish editor

const store = new Store((id) => {
  if (id && id === route.id) reconcile(id);
  if (id === null || id === route.id || id === KITCHEN || (id === LIBDOC && route.view === "mine") || route.view === "home") render();
  if (id === null || id === route.id) { chatChanged(); stepsChanged(); }
  if (store.signedOut && Date.now() - askedWho > 30000) void findOut();          // has it been too long, or has somebody else signed in here?
});
/** The meal on the screen. For "Your dishes", a stand-in with your kitchen and nothing else in it, so that the same editor works. */
const meal = () => {
  if (route.view === "mine") return { dishes: {}, live: null, schedule: null, guests: 6, ...kitchenOf(store.get(KITCHEN) || { cooks: 1, resources: DEFAULT_KITCHEN() }) };
  return route.id ? store.get(route.id) : null;
};
const commit = (ops) => store.commit(route.id, ops);

const DEFAULT_KITCHEN = () => ({
  oven: { id: "oven", name: "Main oven", kind: "oven", capacity: 3, fan: true, preheat: 15, order: 1 },
  hob: { id: "hob", name: "Hob", kind: "hob", capacity: 4, order: 2 },
  microwave: { id: "microwave", name: "Microwave", kind: "microwave", capacity: 1, order: 3 },
});

/** What to be told, and when: every step while cooking, or reminders before that. A finished meal keeps what it has (leftovers). */
function alertOps(m) {
  if (!m.live && m.cooked && !m.paused) return [];
  const now = nowMin(), words = alertWords(m);
  const list = m.live ? withActs(m, alerts(m, now, words), now, words, (d, st) => !!checkOf(d, st), uid, m.alerts || []) : planAlerts(m, now, words);
  return [{ p: ["alerts"], v: list.map((a) => ({ ...a, say: spoken(a.title) })) }, { p: ["alertsFor"], v: alertStamp(m) }];
}
/** The plan for a meal that isn't being cooked, and the reminders that go with it. If it's to be as soon as possible, its time too. */
function planOps(was) {
  const soon = asapOps(was, nowMin()), m = applyOps(was, soon);
  const schedule = Object.keys(m.dishes).length ? keptPlan(m) || plan(m) : null;
  return [...soon, ...[{ p: ["schedule"], v: schedule }, ...alertOps({ ...m, schedule })].map((op) => ({ ...op, idle: true }))];
}
/** Everything that follows from a change to a meal. */
const follow = (m) => (m.live ? alertOps(m) : planOps(m));

/** Save edits to the meal. While planning, the schedule is worked out again straight away. While cooking it's left
 *  alone: times shouldn't jump about under someone mid-task. Edits that move the plan go through change(). */
function edit(ops) {
  const sets = (k) => ops.some((op) => op.p[0] === k);
  if (meal().asap && sets("serveAt") && !sets("asap")) ops = [...ops, { p: ["asap"], del: true }];          // it's been given a time
  const m = applyOps(meal(), ops);
  commit([...ops, ...follow(m)]);
}
/** A meal that's to be as soon as possible, and hasn't been started, moves with the time. */
function keepUp(m) {
  if (m.asap && overtaken(m, nowMin())) commit(planOps(m));
}
/** What it takes to put these paths back as they are now. */
const asTheyAre = (paths) => paths.map((p) => { const v = p.reduce((x, k) => x?.[k], meal()); return v === undefined ? { p, del: true } : { p, v: structuredClone(v) }; });
/** A message with an Undo that puts `ops` back, wherever the page is by then. */
function undoable(text, ops, id = route.id) {
  toast(text, { ms: 8000, action: "Undo", run: () => {
    const m = store.get(id) && applyOps(store.get(id), ops);
    if (!m) return;
    if (m.live) store.commit(id, [...ops, ...alertOps(m)]);
    else store.commit(id, [...ops, ...(ops.some((x) => x.p[0] === "schedule") ? [] : planOps(m))]);
  } });
}

/** Save edits to the dishes, the kitchen or the serving time. While cooking, any that would move the plan are shown first
 *  and saved only if they're accepted; `after` runs once they are. */
function change(ops, after) {
  if (meal().live && stampOf(applyOps(meal(), ops)) !== stampOf(meal())) { replanSheet(ops, after); return; }
  edit(ops);
  after?.();
}

/** Two devices' edits can merge into a meal whose schedule includes only one of them. plan() always gives the same
 *  answer, so whichever device notices can put it right. While cooking only the alerts are redone: the times wait for
 *  "Adjust the plan". Counting stops two versions of the app correcting each other for ever. */
const settled = new Map();
/** [what the meal's alerts or plan were made for, what they'd be made for now]. */
function stampsOf(m) {
  if (m.live) return [m.alertsFor, alertStamp(m)];
  return Object.keys(m.dishes).length ? [m.schedule?.of, stampOf(m)] : [m.schedule, null];
}
function reconcile(id) {
  const m = store.get(id);
  if (m?.kind !== "meal") return;
  if (m.live && id === route.id) localStorage.setItem("dt:cooking", id);
  const ticks = lateTicks(m);
  if (ticks.length) { store.commit(id, [...ticks, ...alertOps(applyOps(m, ticks))]); return; }
  const over = !m.live && ((m.cooked && !m.paused) || toMin(m.serveAt) < nowMin() - 1440);          // nobody's waiting to be reminded
  const [has, want] = stampsOf(m);
  const late = !m.live && !over && has === want && want && m.alertsFor !== alertStamp(m);
  const key = `${id} ${has} ${want} ${late ? m.alertsFor : ""}`;
  if ((has === want && !late) || (settled.get(key) || 0) > 2) return;
  settled.set(key, (settled.get(key) || 0) + 1);
  if (late || m.live) store.commit(id, alertOps(m));
  else if (over) store.commit(id, [{ p: ["schedule"], v: want ? plan(m) : null, idle: true }]);
  else store.commit(id, planOps(m));
}

/** Put back something that was removed, exactly as it was. While cooking, what that moves is shown first; from another
 *  page there's nowhere to show it, so the Cook tab says the plan needs adjusting. */
function putBack(id, path, value) {
  const ops = [{ p: path, v: value }], done = () => toast("Put back");
  if (id === route.id) { change(ops, done); return; }
  const m = applyOps(store.get(id), ops);
  store.commit(id, [...ops, ...follow(m)]);
  done();
}

const aiReady = () => !!settings?.ai_key?.set;
const nimblistReady = () => !!(settings?.nimblist_available && settings.nimblist_key?.set);
/** Which cook this device belongs to in this meal; 0 for everyone. */
const me = () => { const k = Number(localStorage.getItem("dt:me:" + route.id)) || 0; return k <= cookCount(meal() || {}) ? k : 0; };

/* ---------- who's using it ---------- */

let who = signedInAs();       // the last answer is kept, so that everything works with no server
let door = null;              // what the server said when nobody's signed in: { setup }
let joining = null;           // a link that's been opened: { token, name, error }
let users = null;             // for an admin: accounts, and links that haven't been used
let askedWho = 0;             // when that was last asked
/** Nobody has signed in, and there's nothing here to show. A device that has meals on it is never shut out of them, whatever the server says:
 *  somebody may be cooking. It says that it isn't signed in, and keeps its edits until it is. */
const stranger = () => !who && !store.list().length;

async function findOut() {
  askedWho = Date.now();
  try {
    const got = await api("me");
    if (got.user) { letIn(got.user); return; }
    door = { setup: got.setup };
  } catch { door ||= { away: true }; }
  render();
}
/** The server has said who this is. What's on the device belongs to whoever was signed in before; from before there were accounts, it's the first
 *  one's, as it is on the server. */
function letIn(user, entered = false) {
  const done = route.view === "signin" || (route.view === "join" && entered), outside = stranger() || done || store.signedOut;
  if (who ? who.id !== user.id : !user.first && store.list().length) { startAgain(user); return; }
  const same = JSON.stringify(who) === JSON.stringify(user);
  who = user;
  signInAs(user);
  door = null;
  if (entered) joining = null;
  if (!outside) {
    if (!same) render();
    return;
  }
  if (done) history.replaceState(null, "", "#/");
  settingsFresh = false;
  route = { view: "" };       // so that go() fetches everything
  go();
}
/** Clear this device, and open the app afresh as `user` or as nobody. */
function startAgain(user = null) {
  wipe(user);
  history.replaceState(null, "", "#/");
  location.reload();
}
async function openLink(token) {
  if (joining?.token === token) return;
  joining = { token };
  try { joining = { token, ...(await api("invite", { method: "POST", body: { token } })), known: true }; } catch (e) { joining = { token, error: e.message }; }
  render(true);
}
function doorView() {
  let body;
  if (route.view === "join") {
    if (joining?.known) body = joinForm(joining.name);
    else body = joining?.error ? `<p class="empty">${esc(joining.error)}</p>` : '<p class="empty">Opening the link…</p>';
  } else if (!door) body = '<p class="empty">Loading…</p>';
  else if (door.away) body = '<div class="empty"><p>The server can\'t be reached, and there\'s nothing on this device yet.</p><button class="btn" data-act="try-again">Try again</button></div>';
  else body = door.setup ? setupForm() : signInForm(who?.name);
  return `${bar("Dinnertime", { back: stranger() ? "" : "#/", note: false })}<main>${body}</main>`;
}
/** Send one of the forms above, and go in if it's right. */
async function enter(path, el, body) {
  const button = $("button", el), bad = $(".bad", el);
  bad.hidden = true;
  button.disabled = true;
  try { letIn((await api(path, { method: "POST", body, timeout: 20000 })).user, true); } catch (e) {
    bad.textContent = e.message;
    bad.hidden = false;
    button.disabled = false;
  }
}
/** Pass on a link, by whatever means the device has. */
async function passOn(value) {
  try { if (navigator.share && value.startsWith("http")) await navigator.share({ url: value }); else { await navigator.clipboard.writeText(value); toast("Copied"); } } catch { $("#secret")?.select(); }
}
const linkFor = (token) => `${settings?.app_url || location.origin + location.pathname.replace(/\/$/, "")}/#/join/${token}`;
function linkSheet(token, name = "") {
  openSheet(name ? `New password for ${name}` : "Invitation", secretBox("The link", linkFor(token), `It works once, for ${name ? "a day" : "a week"}, and isn't shown again. Whoever has it can use it, so send it to them and nobody else.`),
    { actions: '<button class="btn primary" data-act="pass-on">Send or copy it</button>' });
}
async function loadUsers() {
  if (!who?.admin) return;
  try { users = await api("users"); render(); } catch { /* offline: it says it's waiting */ }
}
/** Do something to the accounts, and show how they are after it. */
async function changeUsers(path, options) {
  try { users = await api(path, options); toast("Saved"); } catch (e) { toast(e.message, { ms: 6000 }); }
  render(true);
}
/** Whose meal this is, if it's somebody else's. */
const byWhom = (id) => store.list().find((x) => x.id === id)?.by || "";
async function shareSheet() {
  const id = route.id, still = () => sheet.open && route.id === id && $("#sharing");
  openSheet("Share this meal", '<div id="sharing"><p class="hint" role="status">Finding out who\'s here…</p></div>');
  await store.flush();          // it may be new
  let html;
  try {
    const [now, everybody] = await Promise.all([api(`docs/${id}/shares`), api("people")]);
    html = shareBody(now, everybody, who);
  } catch (e) { html = `<p class="hint">${esc(e.status ? e.message : "Sharing needs the server, which can't be reached right now.")}</p>`; }
  if (still()) $("#sharing").innerHTML = html;
}
/** What to do about Claude not being there: only an admin can add a key. */
const claudeHelp = () => (who && !who.admin ? "Claude isn't turned on for you. Ask whoever runs this server." : '<a href="#/settings" data-act="close-link">Add a Claude API key in Settings</a> to use this.');

/* ---------- views ---------- */

function parseRoute() {
  const p = location.hash.replace(/^#\/?/, "").split("/");
  if (p[0] === "m" && /^[\w-]{1,64}$/.test(p[1])) return { view: "meal", id: p[1], tab: ["dishes", "kitchen", "plan", "cook", "shopping", "display"].includes(p[2]) ? p[2] : "dishes" };
  if (p[0] === "settings") return { view: "settings" };
  if (p[0] === "signin") return { view: "signin" };
  if (p[0] === "join" && p[1]) return { view: "join", token: p[1] };
  if (p[0] === "dishes") return { view: "mine" };
  if (p[0] === "kitchen") return { view: "kitchen", id: KITCHEN };
  return { view: "home" };
}

const mealPage = (m) => {
  if (!m) return notHere();
  return route.tab === "display" ? displayView(m) : mealView(m);
};

function render(force = false) {
  const app = $("#app");
  if ((pressing || leaving) && !force) return;
  // Don't pull a field out from under someone's fingers; it re-renders when they leave it.
  if (!force && app.contains(document.activeElement) && document.activeElement.matches("input,select,textarea")) return;
  const m = meal();
  document.title = (m ? `${m.name} · ` : "") + "Dinnertime";
  const html = stranger() || route.view === "signin" || route.view === "join" ? doorView()
    : { home: homeView, settings: settingsView, mine: mineView, kitchen: () => kitchenView(m) }[route.view]?.() ?? mealPage(m);
  if (html !== lastHtml || force) {
    const scroll = $(".gantt")?.scrollLeft;
    const had = app.contains(document.activeElement);
    const focus = document.activeElement?.dataset?.act ? `[data-act="${document.activeElement.dataset.act}"][data-id="${document.activeElement.dataset.id || ""}"]` : null;
    app.innerHTML = html;
    lastHtml = html;
    if (scroll && $(".gantt")) $(".gantt").scrollLeft = scroll;
    // What was pressed has gone (Start, Done): go to what's next, not back to the top of the page.
    if (had) ((focus && $(focus)) || $("[data-next-focus]"))?.focus({ preventScroll: true });
    announce(m);
  }
  tick();
}

/** Under the bar: that changes can't be saved or sent just now. */
function offlineNote() {
  if (!store.stored) {
    const until = store.online ? "your changes are sent" : "you're back on the network";
    return `<p class="offline full" role="alert">This phone's storage is full. Keep this page open until ${until}, or they'll be lost.</p>`;
  }
  if (store.online) return "";
  if (store.signedOut) return `<p class="offline signedout"><span>This device isn't signed in.${store.queue.length ? " Your changes are saved here and will sync once it is." : ""}</span><a class="btn small" href="#/signin">Sign in</a></p>`;
  return `<p class="offline">${store.queue.length ? "Offline. Your changes are saved here and will sync." : "Offline. Showing the copy saved on this device."}</p>`;
}

const bar = (heading, { back = "#/", actions: tools = "", note = true } = {}) => {
  const backLink = back ? `<a class="btn icon" href="${back}" aria-label="Back">${icon("back")}</a>` : "";
  return `<header class="bar">
  ${backLink}<h1>${esc(heading)}</h1>${tools}</header>
  ${note ? offlineNote() : ""}`;
};

const notHere = () => {
  const gone = store.gone.has(route.id);
  let text = "This meal has been deleted, or it isn't shared with you.";
  if (!gone) text = store.online ? "Getting this meal…" : "This meal isn't on this phone yet. Connect to your home network once and it's downloaded, and then it works anywhere.";
  const bringBack = gone ? `<main><button class="btn wide" data-act="undelete" data-id="${esc(route.id)}">Bring it back</button></main>` : "";
  return `${bar("Meal")}<p class="empty">${text}</p>${bringBack}`;
};

/** Said to a screen reader when something new needs doing: the list itself changes without a word. */
let announced = "";
function announce(m) {
  if (!m?.live || (route.tab !== "cook" && route.tab !== "display")) return;
  const job = (r) => {
    if (r.oven) return ovenText(m, r.oven);
    return r.dishup ? "Dish up" : `${r.d.name}: ${r.nudge?.text ?? r.st.name}`;
  };
  const list = agenda(m, nowMin()).due.map((r) => job(r));
  const text = list.length ? `Do now: ${list.join(", and ")}` : "Nothing to do right now";
  if (text !== announced) $("#say").textContent = announced = text;
}

/** A joint that can't defrost in time. Nothing quicker is offered: no source gives a safe way that is. */
const frozenBox = (m) => stillFrozen(m, nowMin()).map((x) => frozenIssue(x)).join("");
/** What's wrong with a joint that's still frozen, in a few words. */
function frozenHead({ tight, since }) {
  if (!tight) return "won't defrost in time";
  return since ? "may only just defrost in time" : "needs to go in the fridge now";
}
function frozenIssue({ d, ready, soonest, tight, since }) {
  let advice;
  if (tight) {
    const from = since ? when(since, nowMin()) : "now";
    advice = `A turkey takes 10 to 12 hours a kilo. From ${from} that's between ${when(soonest, nowMin())} and ${when(ready, nowMin())}, so it's close. The packet wins, and check there's no ice inside before it goes in the oven.`;
  } else {
    const start = since ? `It went in the fridge ${when(since, nowMin())}, so` : "In the fridge from now,";
    advice = `${start} it'd be ready ${when(soonest, nowMin())} at the soonest. Check the packet: some can be cooked from frozen. If not, ${since ? "serve later, or " : ""}buy a fresh one.`;
  }
  const goingInText = since ? "Plan for the shorter time" : "It's going in now";
  const goingIn = tight ? `<button class="btn small primary" data-act="thaw-now" data-id="${esc(d.id)}">${goingInText}</button>` : "";
  const inAlready = since ? "" : `<button class="btn small" data-act="is-thawed" data-id="${esc(d.id)}">It's in the fridge already</button>`;
  return `<div class="issues"><b>${icon("warn")} ${esc(d.name)} ${frozenHead({ tight, since })}</b><p>${advice} Never defrost it at room temperature.</p>
    <div class="acts">${goingIn}${inAlready}</div></div>`;
}

let deleted = [];             // meals deleted lately, which can come back

function homeView() {
  const now = nowMin();
  const over = (x) => !x.live && toMin(x.serveAt) < now - 720;
  const list = store.list();
  const [soon, past] = [list.filter((x) => !over(x)).sort((a, b) => (a.serveAt < b.serveAt ? -1 : 1)), list.filter(over)];
  const soonest = (x) => x.asap && !x.live && !over(x);
  const tag = (x) => {
    if (x.live) return '<span class="tag live">Cooking now</span>';
    return `<span class="tag">${soonest(x) ? "as soon as possible" : daysAway(toMin(x.serveAt), now)}</span>`;
  };
  const day = (x) => (soonest(x) ? "" : esc(dayFmt.format(new Date(x.serveAt))) + ", " + clock(toMin(x.serveAt)) + " · ");
  const card = (x) => `<li><a class="card meal" href="#/m/${esc(x.id)}${x.live ? "/cook" : ""}">
      <span class="top"><b>${esc(x.name)}</b>${tag(x)}</span>
      <span class="sub">${day(x)}${plural(x.dishes, "dish", "dishes")}${fromWhom(x)}</span>${coming(x)}</a></li>`;
  const fromWhom = (x) => {
    if (x.by) return ` · ${esc(x.by)}'s`;
    return x.shared ? " · Shared" : "";
  };
  // The next job, for a meal that's still to come; or that it can't be opened from here just now.
  const coming = (x) => {
    if (x.live || over(x)) return "";
    if (!store.here(x.id)) return store.online ? "" : '<span class="sub">Not on this phone yet</span>';
    const m = store.get(x.id);
    if (floating(m)) return "";          // its first job is now, whenever that is
    const j = m.cooked && !m.paused ? null : nextJob(m, now);
    const [ice] = stillFrozen(m, now);
    if (ice) return `<span class="sub">${icon("warn")} ${esc(ice.d.name)} ${frozenHead(ice)}</span>`;
    return j ? `<span class="sub">Next: ${esc(j.d.name)}, ${esc(j.st.name.toLowerCase())}, ${when(j.it.s, now)}</span>` : "";
  };
  const group = (name, l) => (l.length ? `<h2>${name}</h2><ul class="cards">${l.map(card).join("")}</ul>` : "");
  const step = (n, name, text) => `<li>${icon(n)}<span><b>${name}</b>${text}</span></li>`;
  const gear = `<a class="btn icon" href="#/settings" aria-label="Settings">${icon("gear")}</a>`;
  const open = openHow.has("list-recently") ? "open" : "";
  const recent = deleted.map((x) => `<li><span><b>${esc(x.name)}</b><small>${esc(dayFmt.format(new Date(x.serveAt)))}</small></span><button class="btn small" data-act="undelete" data-id="${esc(x.id)}">Bring back</button></li>`).join("");
  const recently = deleted.length ? `<details class="donelist" data-how="list-recently" ${open}><summary>Recently deleted (${deleted.length})</summary><ul class="next">${recent}</ul></details>` : "";
  return `${bar("Dinnertime", { back: "", actions: gear })}
  <main class="home">
    ${list.length ? group("Coming up", soon) + group("Earlier", past)
    : `<div class="welcome"><h2>Get everything on the table at the same time</h2><ol class="howto">${step("plate", "Say what you're cooking", "Common dishes come with timings you can change.")}${step("oven", "Say what your kitchen has", "Shelves, rings, and who's helping.")}${step("bell", "Be told what to do, and when", "Dinnertime works back from the serving time and talks you through the day.")}</ol></div>`}
    <button class="btn primary wide" data-act="new-meal">${icon("plus")} New meal</button>
    <a class="btn wide" href="#/kitchen">${icon("oven")} Your kitchen</a>
    <a class="btn wide" href="#/dishes">${icon("plate")} Your dishes</a>
    <div class="tools"><button class="btn small" data-act="import">Import a meal</button></div>
    ${recently}
  </main>`;
}

function mealView(m) {
  const tabs = [["dishes", "Dishes"], ["kitchen", "Kitchen"], ["plan", "Plan"], ["cook", "Cook"]];
  const body = { dishes: dishesTab, kitchen: kitchenTab, plan: planTab, cook: cookTab, shopping: shoppingTab }[route.tab](m);
  const more = `<button class="btn icon" data-act="meal-menu" aria-label="Meal details and more">${icon("more")}</button>`;
  return `${bar(m.name, { actions: more })}
  <nav class="tabs" aria-label="Meal">${tabs.map(([k, t]) => `<a href="#/m/${route.id}/${k}" ${k === route.tab ? 'aria-current="page"' : ""}>${t}${k === "cook" && m.live ? '<i class="dot"></i>' : ""}</a>`).join("")}</nav>
  <main class="${route.tab}">${body}</main>`;
}

/** The band at the top of a tab: `figs` are [label, figure] pairs, already escaped. */
const hero = (figs, extra = "", cls = "") => {
  const shown = figs.map(([label, fig]) => `<div><span class="sub">${label}</span>${fig}</div>`).join("");
  return `<div class="hero ${cls}"><div class="figs">${shown}</div>${extra}</div>`;
};
/** A figure for `hero`, already escaped. */
const bigTime = (fig) => `<b class="time">${fig}</b>`;

function headline(m) {
  const t = toMin(m.serveAt);
  const s = m.schedule;
  const moved = m.live && s && s.serve !== s.target;
  const was = moved ? `<s>${clock(t)}</s>` : "";
  const shown = moved ? s.serve : t;
  return `<button class="hero headline" data-act="edit-meal"><span><span class="sub">${s ? servingLabel(m) : "Serving"}</span><b class="time">${m.asap && !s ? "ASAP" : clock(shown)}</b>${was}</span>
    <span class="sub">${esc(dayFmt.format(t * 60000))}<br>For ${esc(m.guests || "?")} · ${plural(Number(m.cooks) || 1, "cook")}</span>${icon("edit")}<span class="vh">Edit the name, time and people</span></button>`;
}

function dishesTab(m) {
  const list = inOrder(m.dishes);
  const s = m.schedule;
  const group = (d) => {
    const before = Number(d.readyBefore) || 0;
    if (before > 0) return "Before the meal";
    return before < 0 ? "After the meal" : "With the meal";
  };
  const chip = (st) => {
    const ahead = st.ahead ? `, ${esc(aheadText(st))}` : "";
    return `<span class="chip t-${typeOf(st)}">${icon(typeOf(st))}${esc(st.name)} <em>${span(st.min)}${ahead}</em></span>`;
  };
  const row = (d) => {
    const items = d.stages.map((st) => s?.items[st.id]).filter(Boolean);
    const a = items[0], z = items.at(-1);
    const wrong = (s?.issues || []).filter((i) => i.dish === d.id).map((i) => (i.text.startsWith(d.name + ": ") ? i.text.slice(d.name.length + 2) : i.text));
    const times = a ? `<span class="sub"><span class="vh">Start </span>${when(a.s, s.serve)} – ${when(z.e, s.serve)}</span>` : "";
    const parts = d.stages.map((st) => `<i class="t-${typeOf(st)}" style="flex-grow:${Number(st.min) || 1}"></i>`).join("");
    const chips = d.stages.map((st) => chip(st)).join("");
    const ready = d.readyBefore ? `<span class="sub">Ready ${readyText(d)} the meal</span>` : "";
    const ai = d.ai ? `<span class="sub">${icon("spark")} Claude's timings</span>` : "";
    const from = d.recipe?.url ? '<span class="sub">From Nimblist</span>' : "";
    const warnings = wrong.map((t) => `<span class="sub">${icon("warn")} ${esc(t)}</span>`).join("");
    return `<li><button class="card dish" data-act="edit-dish" data-id="${esc(d.id)}">
      <span class="top"><b>${esc(d.name)}</b>${times}</span>
      <span class="parts" aria-hidden="true">${parts}</span>
      <span class="chips">${chips}</span>
      ${ready}${ai}${from}${warnings}</button></li>`;
  };
  const first = s && list.length ? Math.min(...Object.values(s.items).map((i) => i.s)) : 0;
  let onward = "";
  if (first) {
    const issues = s.issues.length ? ` · ${plural(s.issues.length, "compromise")}` : "";
    onward = `<a class="onward" href="#/m/${route.id}/plan"><span>First job ${when(first, s.serve)}${issues}</span><b>See the plan ${icon("go")}</b></a>`;
  }
  const describeButton = aiReady() ? `<button class="btn" data-act="describe">${icon("spark")} Describe the meal</button>` : "";
  return `${headline(m)}
  ${onward}
  ${frozenBox(m)}
  ${m.lastTime ? `<p class="aside keep"><b>Notes from last time</b>\n${esc(m.lastTime)}</p>` : ""}
  ${["Before the meal", "With the meal", "After the meal"].map((g) => {
    const here = list.filter((d) => group(d) === g);
    return here.length ? `<h2>${g}</h2><ul class="cards">${here.map(row).join("")}</ul>` : "";
  }).join("")}
  ${list.length ? `<a class="btn wide" href="#/m/${route.id}/shopping">${icon("list")} Shopping list</a>${dietBox(m)}` : ""}
  ${list.length ? "" : `<div class="empty"><p>Add each thing you're cooking. Common dishes come with suggested timings you can change.</p>${describeButton}</div>`}
  <div class="dock"><button class="btn primary" data-act="add-dish">${icon("plus")} Add a dish</button></div>`;
}

/** The default kitchen on its own page, the same as a meal's but without the parts that belong to one day. */
function kitchenView(m) {
  const body = m ? `<p class="hint">New meals start with this. Changing it here doesn't change meals you've already made.</p>${kitchenTab(m)}`
    : `<div class="empty"><p>Set your kitchen up once, and every new meal starts with it: ovens and rings, who's cooking, and how long you like for dishing up.</p>
      <button class="btn primary" data-act="set-up-kitchen">Set up your kitchen</button></div>`;
  return `${bar("Your kitchen")}<main class="kitchen">${body}</main>`;
}

/** At the end of a meal's Kitchen tab: how it stands against the default, and what can be done about it. */
function defaultKitchenBox(m) {
  const mine = store.get(KITCHEN);
  const make = '<button class="btn small" data-act="make-default">Make this the default</button>';
  if (!mine) return `<div class="aside usual"><p><b>Cook here often?</b> Make this your default kitchen, and new meals start with it.</p>${make}</div>`;
  if (sameKitchen(m, mine)) return `<div class="aside usual"><p>${icon("check")} This is your default kitchen. New meals start with it.</p></div>`;
  return `<div class="aside usual"><p>This isn't the same as <a href="#/kitchen">your default kitchen</a>.</p><div class="acts">${m.live ? "" : '<button class="btn small" data-act="use-default">Use the default here</button>'}${make}</div></div>`;
}
const kitLine = (m) => `${inOrder(m.resources).map((r) => r.name).join(", ")}, ${plural(cookCount(m), "cook")}`;

function kitchenTab(m) {
  const day = route.view === "meal";          // busy times are about one day
  const row = (r) => {
    const k = KINDS[r.kind];
    const num = (f, label, v, o = "") => `<label>${label}<input type="number" inputmode="decimal" data-res="${esc(r.id)}" data-f="${f}" value="${esc(v)}" ${o}></label>`;
    const room = num("capacity", k.units[0].toUpperCase() + k.units.slice(1), r.capacity, 'min="0.5" max="20" step="0.5"');
    const kind = r.kind === "oven" || r.kind === "hob" ? r.kind : "kit";
    const fanSel = r.fan === false ? "" : "selected", conventionalSel = r.fan === false ? "selected" : "";
    const type = r.kind === "oven" ? `<label>Type<select data-res="${esc(r.id)}" data-f="fan"><option value="1" ${fanSel}>Fan</option><option value="" ${conventionalSel}>Conventional</option></select></label>` : "";
    const heat = num("preheat", "Heat-up, min", r.preheat ?? k.preheat, 'min="0" max="60"');
    const fields = isHot(r) ? `<div class="fields">${room}${heat}
      ${type}</div>` : "";
    return `<li class="card res"><div class="line">${tile(kind)}<label class="grow">Name<input data-res="${esc(r.id)}" data-f="name" value="${esc(r.name)}" maxlength="40"></label>${isHot(r) ? "" : room}
      <button class="btn icon" data-act="del-res" data-id="${esc(r.id)}" aria-label="Remove ${esc(r.name)}">${icon("bin")}</button></div>
      ${fields}</li>`;
  };
  const kit = inOrder(m.resources);
  const minutes = (k, label, v, hint, max = 60) => `<label>${label}<input type="number" inputmode="numeric" data-meal="${k}" min="0" max="${max}" value="${esc(v)}"><small>${hint}</small></label>`;
  const fanNote = kit.some((r) => r.kind === "oven" && r.fan === false) ? " Dish temperatures are for fan ovens; the plan adds 20°C for a conventional one." : "";
  const shelves = kit.some((r) => r.kind === "oven") ? `<p class="hint">Shelves means how many trays fit at once with room to brown. Things in one oven have to share a temperature.${fanNote}</p>` : "";
  const option = (b) => ([k, t]) => `<option value="${k}" ${String(b.who || "") === k ? "selected" : ""}>${esc(t)}</option>`;
  const whoField = (b) => (cookCount(m) > 1 ? `<label>Who<select data-busy="${esc(b.id)}" data-f="who">${[["", "Everyone"], ...cookList(m)].map(option(b)).join("")}</select></label>` : "");
  const busyRow = (b) => `<li class="card res"><div class="line"><label class="grow">What<input data-busy="${esc(b.id)}" data-f="name" value="${esc(b.name)}" maxlength="40"></label>
    <button class="btn icon" data-act="del-busy" data-id="${esc(b.id)}" aria-label="Remove ${esc(b.name)}">${icon("bin")}</button></div>
    <div class="fields times"><label>From<input type="time" data-busy="${esc(b.id)}" data-f="from" value="${esc(b.from)}"></label><label>To<input type="time" data-busy="${esc(b.id)}" data-f="to" value="${esc(b.to)}"></label>
    ${whoField(b)}</div></li>`;
  const busyList = Object.keys(m.busy || {}).length ? `<ul class="cards">${inOrder(m.busy).map(busyRow).join("")}</ul>` : "";
  const busy = day ? `<h2>Busy times</h2>
  ${busyList}
  <button class="btn small" data-act="add-busy">${icon("plus")} Add a busy time</button>
  <p class="hint">Church, presents, a walk. On the day of the meal, no hands-on job is planned in these, and nothing has to go in or come out of the oven if everybody's away.</p>` : "";
  return `<h2>Equipment</h2><ul class="cards">${kit.map(row).join("")}</ul>
  ${shelves}
  <div class="addkit"><span>Add</span>${Object.entries(KINDS).map(([k, v]) => `<button class="btn small" data-act="add-res" data-id="${k}">${v.name}</button>`).join("")}</div>
  <h2>Who's cooking</h2>
  <div class="card fields"><label>Cooks<input type="number" inputmode="numeric" data-meal="cooks" min="1" max="6" value="${esc(cookCount(m))}"></label>
  ${cookCount(m) > 1 ? Array.from({ length: Math.min(6, cookCount(m)) }, (_, k) => `<label>Cook ${k + 1}<input data-cook="${k + 1}" value="${esc(m.names?.[k + 1] || "")}" maxlength="20" placeholder="Name"></label>`).join("") : ""}</div>
  <p class="hint">Only as many hands-on jobs as cooks are planned at once.</p>
  ${busy}
  <h2>Timing</h2>
  <div class="card fields two">${minutes("dishUp", "Dishing up, min", m.dishUp ?? DISH_UP, "Food for the table is ready before this starts.")}
  ${minutes("breather", "Breather, min", m.breather ?? BREATHER, "Left after each prep job.", 30)}
  <label>No jobs before<input type="time" data-meal="notBefore" value="${esc(m.notBefore || "")}"><small>Nothing hands-on starts earlier.</small></label>
  ${minutes("nag", "Chase every, min", m.nag ?? NAG, "A missed step is chased twice; 0 is never.")}</div>
  ${day ? defaultKitchenBox(m) : ""}`;
}
const cookList = (m) => Array.from({ length: cookCount(m) }, (_, k) => [String(k + 1), cookName(m, k + 1)]);

function issuesBox(s, { links = true } = {}) {
  if (!s?.issues.length) return "";
  const item = (i) => {
    const what = links && i.dish ? `<button class="link" data-act="edit-dish" data-id="${esc(i.dish)}">${esc(i.text)}</button>` : esc(i.text);
    const question = "How can I fix this? " + i.text;
    const ask = links && aiReady() ? `<button class="link ask" data-act="ask-about" data-q="${esc(question)}" aria-label="Ask Claude to fix this">${icon("spark")} Ask Claude</button>` : "";
    return `<li>${what}
    ${ask}</li>`;
  };
  return `<div class="issues quiet"><div class="line"><b class="grow">${plural(s.issues.length, "compromise")}</b>${links ? '<button class="btn small" data-act="what-helps">What would help?</button>' : ""}</div><ul>${s.issues.map(item).join("")}</ul></div>`;
}

function planTab(m) {
  const s = m.schedule;
  const items = m.live && s ? liveItems(m, Math.floor(nowMin())) : s?.items;
  // While cooking the plan stays when the last dish goes, with nothing in it.
  if (!items || !Object.keys(items).length) return `<div class="empty"><p>Add some dishes and the plan appears here.</p><a class="btn primary" href="#/m/${route.id}/dishes">Go to dishes</a></div>`;
  const first = Math.min(...Object.values(items).map((i) => i.s));
  let start = "";
  if (!m.live && !m.paused && !m.asap && nextJob(m, nowMin())?.it.s < nowMin() - 1 && s.serve > nowMin() && !stillFrozen(m, nowMin()).length) {
    const p = plan(m, { from: Math.floor(nowMin()) });
    const catchUp = p.serve > s.target ? "Starting now, everything could be ready at " + clock(p.serve) + "." : "There's still time: press Start cooking and the plan will catch up.";
    start = `<div class="issues"><b>${icon("warn")} The ${first < nowMin() - 1 && !earlyJobs(m, nowMin()).some((x) => x.state === "done") ? "first" : "next"} job was due ${when(nextJob(m, nowMin()).it.s, nowMin())}</b><p>${catchUp}</p></div>`;
  }
  const figs = [["First job", bigTime(when(first, s.serve))], [servingLabel(m), bigTime(clock(s.serve))]];
  if (s.serve - first < 1440 && !floating(m)) figs.push(["In all", bigTime(span(s.serve - first).replace(" min", "").replace(" h", "h"))]);
  return `${hero(figs)}${nudgeList(m)}
  ${frozenBox(m)}${start}${issuesBox(s)}${aheadList(m)}
  <div class="tools"><div class="seg" role="group" aria-label="Group the chart by">${[["dish", "By dish"], ["kit", "By equipment"]].map(([k, t]) => `<button data-act="gantt-by" data-id="${k}" aria-pressed="${ganttBy === k}">${t}</button>`).join("")}</div>
    <button class="btn icon" data-act="zoom" data-id="out" aria-label="Zoom out">−</button><button class="btn icon" data-act="zoom" data-id="in" aria-label="Zoom in">+</button></div>
  ${gantt(m, { ...s, items })}${pickedBar(m, items)}
  <div class="tools">${!m.live && !m.asap && couldGoAhead(m).length ? `<button class="btn small" data-act="ahead">Move what can wait to the day before</button>` : ""}
    <button class="btn small" data-act="ask">${icon("spark")} Ask Claude</button>${aiReady() ? `<button class="btn small" data-act="write-notes">${icon("spark")} Write the cook's notes</button>` : ""}</div>
  <div class="tools"><h2>Run sheet</h2><button class="btn small" data-act="print">Print</button></div>
  ${sheetList(m, { ...s, items })}`;
}

/** Reminders that have rung and haven't been dealt with, for a cook who's looking at the plan. The Cook tab has them under "Do now". */
function nudgeList(m) {
  if (!m.live) return "";
  const list = nudgesDue(m, nowMin());
  const due = list.length ? "<h2>Do now</h2>" + list.map(nudgeCard).join("") : "";
  return `<section class="nudges" aria-label="Reminders" data-next-focus tabindex="-1">${due}</section>`;
}
/** What's planned for before the day, to tick off without starting to cook. */
function aheadList(m) {
  const now = nowMin(), jobs = m.live || (m.cooked && !m.paused) ? [] : earlyJobs(m, now);
  if (!jobs.length) return "";
  const button = (st, state) => (state === "done" ? `<button class="btn small" data-act="early-undo" data-id="${esc(st.id)}">Undo</button>` : `<button class="btn small" data-act="early-done" data-id="${esc(st.id)}">Done</button>`);
  const job = ({ d, st, it, state }) => {
    const what = `<b>${esc(d.name)}</b>: ${esc(st.name)}<small>${esc([describe(m, st, it), st.note].filter(Boolean).join(". "))}</small>`;
    return `<li class="${state === "done" ? "done" : ""}"><time>${when(it.s, now)}</time>${icon(state === "done" ? "check" : typeOf(st))}<span>${readable(d, st, what, st.how?.length || d.recipe)}</span>${button(st, state)}</li>`;
  };
  return `<section class="early"><h2>Before the day</h2><ul class="next">${jobs.map(job).join("")}</ul></section>`;
}
/** Reminders before the day come from the server, so they need ntfy. */
const remindBox = (m) => {
  if (!settings?.ntfy_available) return "";
  if (settings.ntfy_topic) return `<label class="check"><input type="checkbox" data-remind ${m.quiet ? "" : "checked"}> Remind my phone about early jobs and the first one of the day</label>`;
  return '<p class="hint">Set up <a href="#/settings">phone alerts</a> to be reminded about early jobs and when to start.</p>';
};

/** What the bar that was tapped is. Most are too narrow on a phone to have their name on them. */
function pickedBar(m, items) {
  const f = findStage(m, barPicked), it = f && items[barPicked];
  if (!it) return '<p class="hint picked" role="status">Tap a bar to see what it is.</p>';
  return `<div class="picked" role="status">${tile(typeOf(f.st))}<div>${title(f.d, f.st)}<span class="sub">${when(it.s, m.schedule.serve)} to ${clock(it.e)} · ${esc(describe(m, f.st, it))}</span></div>
    <div class="acts"><button class="btn small" data-act="read" data-id="${esc(f.st.id)}">Instructions</button><button class="btn small" data-act="edit-dish" data-id="${esc(f.d.id)}">Edit dish</button></div></div>`;
}

/** What the chart runs from and to, how wide a minute is, and the times along the top. */
function ganttScale(shown, serve) {
  const t0 = Math.floor((Math.min(...shown.map((q) => q.it.s), serve) - 10) / 30) * 30;
  const t1 = Math.ceil((Math.max(...shown.map((q) => q.it.e), serve) + 5) / 30) * 30;
  const lead = innerWidth >= 800 ? 160 : 0;         // names have a column of their own where there's room (style.css)
  const width = Math.max(290, Math.min(innerWidth, 1040) - 32 - 24 - lead);
  const px = Math.max(1.05, width / (t1 - t0)) * ganttZoom;
  const step = px * 30 < 44 ? 60 : 30;
  const ticks = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
  return { t0, t1, lead, px, ticks, x: (t) => ((t - t0) * px).toFixed(1) };
}
/** One job's bar. `lane` is how far down its row it starts, `lanes` how many it takes up, and `stop` the one Tab goes to. */
function ganttBar(m, { px, x }, stop, { d, st, it }, { lane = 0, lanes = 1, label = st.name } = {}) {
  const w = (it.e - it.s) * px - 2;
  const fits = w > 44;
  const tip = `${d.name}: ${st.name}\n${clock(it.s)} to ${clock(it.e)}\n${describe(m, st, it)}`;
  const named = fits ? `<span>${esc(label)}</span>` : "";
  return `<button tabindex="${st.id === stop ? 0 : -1}" class="gb t-${typeOf(asPlaced(st, it))} ${st.hands && st.uses ? "both" : ""}" aria-pressed="${barPicked === st.id}" style="left:${x(it.s)}px;width:${Math.max(3, w).toFixed(1)}px;top:${lane * 26}px;height:${lanes * 26 - 4}px" data-act="pick-bar" data-id="${esc(st.id)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${named}</button>`;
}
/** A time nobody's in the kitchen, across a cook's row or the whole chart. */
const ganttShade = ({ px, x }, b, cls) => `<i class="${cls}" style="left:${x(b.s)}px;width:${((b.e - b.s) * px).toFixed(1)}px" title="${esc(b.name)}">${(b.e - b.s) * px > b.name.length * 6 + 8 ? esc(b.name) : ""}</i>`;
/** A row of the chart: its name, already escaped, and its bars. `temps` goes above them. */
const ganttRow = (name, bars, { lanes = 1, temps = "" } = {}) => `<div class="gr"><b>${name}</b><div class="gc">${temps}<div class="gl" style="height:${lanes * 26}px">${bars}</div></div></div>`;

/** By dish: a row for each, and one for dishing up. `draw` makes a bar. */
function dishRows({ dishes, shown, dishing, draw }) {
  const rows = dishes.map((d) => {
    const here = shown.filter((q) => q.d === d);
    return here.length ? ganttRow(esc(d.name), here.map((q) => draw(q)).join("")) : "";
  });
  return rows.join("") + (dishing ? ganttRow("Dish up", dishing) : "");
}
/** Jobs in the same equipment, each in the first of its `count` lanes with room for it. */
function laneBars(list, count, draw) {
  const free = [];
  return list.sort((a, b) => a.it.s - b.it.s).map((q) => {
    const need = Math.min(count, Math.max(1, Math.ceil(Number(asPlaced(q.st, q.it).space) || 1)));
    let at = 0;
    const clear = (k) => Array.from({ length: need }, (_, j) => free[k + j] ?? -Infinity).every((e) => e <= q.it.s);
    while (at + need < count && !clear(at)) at++;
    for (let j = 0; j < need; j++) free[at + j] = q.it.e;
    return draw(q, { lane: at, lanes: need, label: q.d.name });
  }).join("");
}
/** By equipment: a row for each thing that's used, with an oven's temperatures above it. */
function kitRows(m, items, { shown, scale, draw }) {
  const heats = ovenSteps(m, items);
  return inOrder(m.resources).map((r) => {
    const here = shown.filter((q) => q.it.res === r.id);
    if (!here.length) return "";
    const count = Math.max(1, Math.ceil(r.capacity));
    const temps = heats.filter((o) => o.res === r.id && o.t >= scale.t0).map((o) => `<i class="gt" style="left:${scale.x(o.t)}px">${o.kind === "off" ? "off" : dial(r, o.temp) + "°"}</i>`).join("");
    return ganttRow(esc(r.name), laneBars(here, count, draw), { lanes: count, temps: temps ? `<div class="gtemps">${temps}</div>` : "" });
  }).join("");
}
/** And a row for each cook, with their hands-on jobs and when they're away. */
function cookRows(m, { shown, away, dishing, scale, draw }) {
  const cooks = cookCount(m);
  let rows = "";
  for (let k = 1; k <= cooks; k++) {
    const jobs = shown.filter((q) => q.st.hands && (q.it.cook || 1) === k);
    const off = away.filter((b) => !b.who || Number(b.who) === k);
    if (!jobs.length && !off.length) continue;
    const bars = off.map((b) => ganttShade(scale, b, "gbusy")).join("") + jobs.map((q) => draw(q, { label: q.d.name })).join("");
    rows += ganttRow(cooks > 1 ? esc(cookName(m, k)) : "You", bars + (k === 1 ? dishing : ""));
  }
  return rows;
}

function gantt(m, s) {
  const dishes = inOrder(m.dishes);
  // Jobs done long before (the day before, say) would squash the chart; they're in the run sheet.
  const all = dishes.flatMap((d) => d.stages.map((st) => ({ d, st, it: s.items[st.id] }))).filter((q) => q.it);
  const shown = all.filter((q) => q.it.e > s.serve - 600 && q.it.e - q.it.s < 900);
  const scale = ganttScale(shown, s.serve), { t0, t1, lead, px, x, ticks } = scale;
  const stop = all.some((q) => q.st.id === barPicked && shown.includes(q)) ? barPicked : shown[0]?.st.id;
  const draw = (q, where) => ganttBar(m, scale, stop, q, where);
  const away = busyTimes(m).filter((b) => b.e > t0 && b.s < t1).map((b) => ({ ...b, s: Math.max(b.s, t0), e: Math.min(b.e, t1) }));
  const dishing = s.dishUp ? `<span class="gb t-hand" style="left:${x(s.serve - s.dishUp)}px;width:${Math.max(3, s.dishUp * px - 2).toFixed(1)}px;top:0;height:22px" title="Dish up"></span>` : "";
  const chart = { dishes, shown, away, dishing, scale, draw };
  const rows = ganttBy === "dish" ? dishRows(chart) : kitRows(m, s.items, chart) + cookRows(m, chart);
  const used = new Set(shown.filter((q) => ganttBy === "dish" || q.st.uses || q.st.hands).map((q) => typeOf(q.st)));
  const hidden = all.length - shown.length;
  const key = ([k, t]) => `<span><i class="sw t-${k}"></i>${t}</span>`;
  const earlier = hidden ? `<p class="hint">${plural(hidden, "earlier job")} not shown here; see the run sheet.</p>` : "";
  return `<div class="legend">${Object.entries(TYPES).filter(([k]) => used.has(k)).map(key).join("")}</div>
  <div class="gantt" tabindex="0" role="group" aria-label="Timeline. Arrow keys move between jobs. The run sheet below has the same information as a list."><div class="gi" style="width:${((t1 - t0) * px + lead).toFixed(0)}px">
    <div class="axis" style="left:${lead}px">${ticks.map((t) => `<span class="${t === t1 ? "last" : ""}" style="left:${x(t)}px">${clock(t)}</span>`).join("")}</div>
    <div class="grid" style="left:${lead}px">${ticks.map((t) => `<i style="left:${x(t)}px"></i>`).join("")}${away.filter((b) => !b.who || cookCount(m) === 1).map((b) => ganttShade(scale, { ...b, name: "" }, "away")).join("")}<i class="serve" style="left:${x(s.serve)}px"></i>${m.live ? `<i class="now" data-t0="${t0}" data-px="${px}"></i>` : ""}</div>${rows}</div></div>
  ${earlier}`;
}

/** The dishes on a line of the run sheet. Several at once are named by dish, with the stage only where there's more of
 *  that dish to come. */
function sheetDishes(r, word) {
  const stageOf = (x) => {
    if (!r.all) return ": " + esc(word(x));
    return r.type === "end" && !x.next ? "" : " (" + esc(word(x)) + ")";
  };
  return (r.all || [r]).map((x) => `<b>${esc(x.dish.name)}</b>${stageOf(x)}`).join(", ");
}
/** A line of the run sheet, by its type: [what it says, already escaped, its icon, what's under it]. */
const SHEET_LINES = {
  serve: () => ["Serve", "plate", ""],
  dishup: () => ["Dish up", "hand", ""],
  busy: ({ busy }, m) => [esc(`${busy.who ? cookName(m, busy.who) + ": " : ""}${busy.name}, until ${clock(busy.e)}`), "wait", ""],
  oven: (r, m) => [esc(ovenText(m, r.oven)), "oven", ""],
  start: ({ dish, stage, item }, m) => [readable(dish, stage, `<b>${esc(dish.name)}</b>: ${esc(stage.name)}`, dish.recipe), typeOf(asPlaced(stage, item)), [describe(m, stage, item), stage.note].filter(Boolean).join(". ")],
  end: (r) => { const each = sheetDishes(r, (x) => x.stage.name); return [r.all ? `Finished: ${each}` : `${each} finished`, "check", ""]; },
  remind: (r) => [sheetDishes(r, (x) => x.text), "bell", ""],
};
/** The cook's notes for a job that starts on this line. */
function sheetHow(r) {
  if (r.type !== "start" || !r.stage.how?.length) return "";
  const off = offText(r.dish);
  return (off ? `<small>${icon("warn")} ${esc(off)}</small>` : "") + stepList(r.stage);
}
/** Whether everything on a line of the run sheet has been done. */
const sheetDone = (m, r, live) => r.stage && (r.all || [r]).every((x) => {
  const v = live[x.stage.id];
  return v?.state === "done" || (x.type === "remind" && v?.state === "running" && nudged(m, x.stage.id, x.key, v.s));
});
function sheetList(m, s) {
  let day = "";
  const live = m.live ? liveStages(m, nowMin()) : {};
  let shown = null;
  const rows = tidyRows(runSheet(m, s), s.items).map((r) => {
    const k = dayKey(r.t);
    const head = k !== day ? `<li class="day">${esc(dayFmt.format(r.t * 60000))}</li>` : "";
    day = k;
    const again = r.t === shown && r.type !== "serve";
    shown = r.t;
    const [name, type, detail] = SHEET_LINES[r.type](r, m);
    const small = detail ? `<small>${esc(detail)}</small>` : "";
    return `${head}<li class="rs rs-${r.type} ${sheetDone(m, r, live) ? "done" : ""}"><time class="${again ? "again" : ""}">${clock(r.t)}</time>${icon(type)}<span>${name}${small}${sheetHow(r)}</span></li>`;
  });
  return `<ol class="runsheet">${rows.join("")}</ol>`;
}

const stepItem = (x) => `<li>${esc(x)}</li>`;
const stepList = (st) => `<ol class="steps">${st.how.map(stepItem).join("")}</ol>`;
/** Notes with amounts in them don't change by themselves when the number of people does, so they say so. */
const offText = (d) => { const x = notesOff(d, meal()?.guests); return x ? `The amounts in these are for ${x.was}, and it's being made for ${x.is}.` : ""; };
function putRightButton(d) {
  const q = `Put the amounts in the notes for ${esc(d.name)} right: they're for ${d.notesFor}, and it's being made for ${madeFor(d, meal().guests)}.`;
  return `<button class="btn small" data-act="ask-about" data-q="${q}">${icon("spark")} Put them right</button>`;
}
function howBox(d, st) {
  if (!st.how?.length) return "";
  const off = offText(d) ? `<p class="note care">${icon("warn")} ${esc(offText(d))}</p>` : "";
  const putRight = offText(d) && aiReady() && store.online ? putRightButton(d) : "";
  return `<details class="how" data-how="${esc(st.id)}" ${openHow.has(st.id) ? "open" : ""}><summary>How</summary>${off}${stepList(st)}${putRight}</details>`;
}

/** The recipe a dish came from, kept with it so that it's there with no signal, with its amounts for the people at this meal. */
const makes = (yields) => (/^(?:serves|makes|feeds|enough)\b/i.test(yields) ? yields : `Makes ${yields}`);
/** The cook's own recipe, kept inside one Claude has changed, to look at and go back to. */
function originalBox(d, original, key) {
  const yields = original.yields ? `<p class="hint">${esc(makes(original.yields))}. These are its own amounts.</p>` : "";
  return `<details class="how" data-how="original-${esc(key)}" ${openHow.has("original-" + key) ? "open" : ""}><summary>Your recipe, before that</summary>${yields}
    <ul class="ingredients">${(original.ingredients || []).map(stepItem).join("")}</ul>${stepList({ how: original.method || [] })}<button class="btn small" data-act="use-original" data-id="${esc(d.id)}">Go back to this recipe</button></details>`;
}
function recipeBox(d, key = d.id) {
  const r = d.recipe;
  if (!r) return "";
  const { feeds, guests, own, differs, lines } = recipeFor(d, meal()?.guests);
  const list = own ? r.ingredients : lines.map((x) => x.text), odd = !own && differs && lines.some((x) => !x.scaled);
  const says = r.ingredients?.length ? amountsNote(d, r, { feeds, guests, own, differs, odd }) : "";
  const ingredient = (x, k) => `<li>${esc(x)}${odd && !lines[k].scaled ? " *" : ""}</li>`;
  const ingredients = list?.length ? `<ul class="ingredients">${list.map(ingredient).join("")}</ul>` : "";
  const link = /^https?:\/\//.test(r.url) ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Open in Nimblist</a>` : "";
  let from = "";
  if (r.original) from = `<p class="hint">${icon("spark")} Claude changed this from your recipe. Check it makes sense before you rely on it.</p>`;
  else if (r.ai) from = `<p class="hint">${icon("spark")} Claude wrote this one to go with its timings. Check it makes sense before you rely on it.</p>`;
  const was = r.original ? originalBox(d, r.original, key) : "";
  // Not in the dish editor: leaving that for a question would lose what's been changed there.
  const ask = !draft && aiReady() && store.online ? `<button class="btn small" data-act="ask-about" data-q="${esc(d.name)}: ">${icon("spark")} Ask about this</button>` : "";
  return `<details class="how" data-how="recipe-${esc(key)}" ${openHow.has("recipe-" + key) ? "open" : ""}><summary>Recipe</summary><div class="recipe">
    ${from}${r.about ? `<p class="note">${esc(r.about)}</p>` : ""}${says}${ingredients}
    ${r.method?.length ? stepList({ how: r.method }) : ""}${link}${was}${ask}</div></details>`;
}
/** What a job is called in a list, which opens its instructions if it has any. */
const readable = (d, st, html, has = st.how?.length || st.note || d.recipe) => (has ? `<button class="read" data-act="read" data-id="${esc(st.id)}">${html}<i>Instructions</i></button>` : html);
/** A job's instructions, to look at without starting it. Nothing here changes the plan. */
let stepsOf = "";             // the stage whose instructions are open
function stepsHtml(m, { d, st }) {
  const v = m.live ? liveStages(m, nowMin())[st.id] : null, it = (m.live ? liveItems(m, Math.floor(nowMin())) : m.schedule?.items || {})[st.id], check = checkOf(d, st);
  const off = st.how?.length ? offText(d) : "";
  const rings = reminders(st, { s: 0, e: Number(asPlaced(st, it).min) || 0 }).map((x) => `<li>${icon("bell")}<span>${span(x.t)} in: ${esc(x.text)}</span></li>`).join("");
  let state = "";
  if (v?.state === "done") state = "Done. ";
  else if (v && v.state !== "waiting") state = "Under way. ";
  const times = it ? when(it.s, nowMin()) + " to " + clock(it.e) + " · " : "";
  const how = st.how?.length ? "<h3>How</h3>" + stepList(st) : "";
  const checkText = check ? esc([check.temp ? check.temp + "°C in the thickest part." : "", check.text].filter(Boolean).join(" ")) : "";
  const before = check ? `<h3>Before it's done</h3><p>${checkText}</p>` : "";
  const ringList = rings ? `<h3>Reminders</h3><ul class="next">${rings}</ul>` : "";
  return `<p class="hint">${state}${times}${esc(describe(m, st, it))}</p>
    ${st.note ? `<p class="note">${esc(st.note)}</p>` : ""}${careBox(m, d)}${off ? `<p class="note care">${icon("warn")} ${esc(off)}</p>` : ""}${how}
    ${before}${ringList}${recipeBox(d, "steps-" + st.id)}`;
}
function stepsSheet(sid) {
  const f = findStage(meal(), sid);
  if (!f) return;
  if (!f.st.how?.length) openHow.add(`recipe-steps-${sid}`);          // the recipe is all there is, so it's open
  openSheet(`${f.d.name}: ${f.st.name}`, `<div class="readsteps">${stepsHtml(meal(), f)}</div>`);
  stepsOf = sid;
}
/** The amounts may have been switched from inside it, or the dish changed on another phone. */
function stepsChanged() {
  const el = $("#sheet .readsteps"), f = el && sheet.open && meal() && findStage(meal(), stepsOf);
  if (f && !el.contains($("input:focus", el))) el.innerHTML = stepsHtml(meal(), f);
}
/** Who a recipe's amounts are for, and the button that switches between its own and the meal's. */
function amountsNote(d, r, { feeds, guests, own, differs, odd }) {
  if (!feeds) return `<label class="feeds">How many does it feed?<input type="number" inputmode="numeric" min="1" max="60" data-feeds="${esc(d.id)}"></label>`;
  const marked = odd ? " Those marked * are as written." : "";
  let which = "";
  if (differs) which = own ? " These are the recipe's own amounts, and so is the shopping list." : ` Amounts are for <b>${guests}</b>, here and on the shopping list.${marked} Times aren't scaled: a bigger one takes longer, but not in step.`;
  const toggle = own ? "Make it for " + guests : "Keep to the recipe's own, for " + feeds;
  const button = differs ? `<button class="btn small" data-act="as-written" data-id="${esc(d.id)}">${toggle}</button>` : "";
  return `<p class="hint">${esc(makes(r.yields || "enough for " + feeds))}.${which}</p>${button}`;
}

/* ---------- cooking ---------- */

function cookTab(m) {
  if (!m.schedule) return `${m.cooked ? afterView(m) : ""}${planTab(m)}`;
  if (m.paused) return pausedView(m);
  return m.live ? cookingView(m) : beforeView(m);
}

/** The Cook tab when it's been stopped for now. */
function pausedView(m) {
  const on = Object.values(liveStages(m, nowMin())).filter((v) => v.state === "running").length, finished = Object.values(m.paused.stages).filter((t) => t.e !== undefined).length;
  const upNext = nextJob(m, nowMin());
  const figs = [["Stopped for now", bigTime(plural(finished, "job") + " done")]];
  if (upNext) figs.push(["Next", bigTime(when(upNext.it.s, nowMin()))]);
  let going = "";
  if (on) {
    const were = on === 1 ? "was" : "were", times = on === 1 ? "its time has" : "their times have";
    going = `${plural(on, "thing")} ${were} still going, and ${times} been running since. `;
  }
  return `${hero(figs)}
      <p>${going}Carry on when you're ready: everything you've done stays done.</p>
      ${aheadList(m)}${remindBox(m)}
      <div class="menu"><button class="btn small" data-act="finish-paused">That's it: finish</button><button class="btn small" data-act="start-over">Start again from the beginning</button></div>
      <div class="dock"><button class="btn primary" data-act="resume">Carry on cooking</button></div>`;
}

/** The first few things to do, leaving out what's under "Before the day" if that's shown. */
function firstJobs(m, ahead) {
  const states = liveStages(m, nowMin()), day = new Date(m.serveAt).setHours(0, 0, 0, 0) / 60000;
  const toStart = (x) => x.type === "start" && states[x.stage.id].state === "waiting" && (x.stage.hands || x.stage.uses);
  return runSheet(m, m.schedule).filter((x) => (toStart(x) || x.type === "oven") && (!ahead || x.t >= day)).slice(0, 4);
}
/** The Cook tab before cooking has started, or once it's over. */
function beforeView(m) {
  const s = m.schedule;
  const start = `<button class="btn ${m.cooked ? "wide" : "primary"}" data-act="start-cooking">Start cooking${m.cooked ? " again" : ""}</button>`;
  if (m.cooked) return `${afterView(m)}${start}`;
  const first = nextJob(m, nowMin())?.it.s ?? s.serve;
  const early = first > nowMin();
  const ahead = aheadList(m);
  const wait = early ? span(first - nowMin()) : span(nowMin() - first) + " ago";
  const figs = m.asap && first <= nowMin() + 60 ? [[servingLabel(m), bigTime(clock(s.serve))], ["in", bigTime(span(s.serve - nowMin()))]] : [["First job", bigTime(when(first, nowMin()))], [early ? "in" : "was due", bigTime(wait)]];
  const what = (x) => (x.oven ? esc(ovenText(m, x.oven)) : readable(x.dish, x.stage, `<b>${esc(x.dish.name)}</b>: ${esc(x.stage.name)}<small>${esc(describe(m, x.stage, x.item))}</small>`));
  const firstUp = (x) => `<li><time>${when(x.t, s.serve)}</time>${icon(x.oven ? "oven" : typeOf(x.stage))}<span>${what(x)}</span></li>`;
  return `${hero(figs)}
      ${frozenBox(m)}
      <p>Cooking mode shows what to do now, runs the timers, and tells you when to start the next thing. If you slip, it can work the rest out again.</p>
      ${ahead}<h2>${ahead ? "Then" : "First up"}</h2><ul class="next">${firstJobs(m, ahead).map(firstUp).join("")}</ul>
      <p class="hint">${m.asap ? "The times are worked out again when you start." : "You can start early: it waits with you."} Keep the page open for sounds${settings?.ntfy_available ? `, or set up <a href="#/settings">phone alerts</a> for when the screen is off` : ""}.</p>
      ${floating(m) ? "" : remindBox(m)}${readyBox(m)}
      <div class="dock">${start}</div>`;
}

/** That the plan has slipped, or is missing something, and what can be done about it. */
function behindBox(m, slip) {
  const stale = m.schedule.of && m.schedule.of !== stampOf(m);
  if (!slip && !stale) return "";
  let trouble = "The plan doesn't include a recent change", heldUp = "Work the plan out again to fit it in.", cut = "";
  if (slip?.unplanned) trouble = esc(slip.dish.name) + " isn't in the plan yet";
  else if (slip) {
    trouble = "Running " + span(slip.by) + " behind";
    heldUp = "Held up by " + esc(slip.dish.name) + ": " + esc(slip.stage.name) + ".";
    const behind = slip.by ? "I'm running " + span(slip.by) + " behind. " : "";
    if (aiReady()) cut = `<button class="btn" data-act="ask-about" aria-label="What can I cut? Ask Claude" data-q="${behind}What can I cut or simplify?">What can I cut?</button>`;
  }
  return `<div class="issues behind"><b>${icon("warn")} ${trouble}</b>
    <p>${heldUp}</p>
    <div class="acts"><button class="btn primary" data-act="replan">Adjust the plan</button>${cut}</div></div>`;
}
/** While cooking: when dinner is, how long is left, and the sounds. */
function cookHead(s, slip) {
  const late = slip && !slip.unplanned;
  const speak = "speechSynthesis" in window ? `<button class="btn icon" data-act="speak" aria-pressed="${speaking()}" aria-label="Speak alerts">${icon("say")}</button>` : "";
  const sounds = `<div class="sounds">${speak}<button class="btn icon" data-act="mute" aria-label="${muted() ? "Turn sound on" : "Turn sound off"}">${icon(muted() ? "mute" : "bell")}</button></div>`;
  const serving = s.serve > s.target ? "Serving, was " + clock(s.target) : "Serving";
  const left = (late ? span(slip.by) + " behind, " : "") + "<span data-serve-label>in</span>";
  return hero([[serving, bigTime(clock(s.serve))], [left, `<b class="time" data-left="${s.serve}"></b>`]], sounds, `cookhead ${late ? "late" : ""}`);
}
/** Whose phone this is, when there's more than one cook. `picked` is the answer so far, null if there isn't one. */
function whoseBox(m, picked) {
  if (cookCount(m) <= 1) return "";
  const iAm = ([k, t]) => `<button data-act="i-am" data-id="${k}" aria-pressed="${Number(k) === picked}">${esc(t)}</button>`;
  return `<div class="iam"><span>This is</span><div class="seg" role="group" aria-label="Whose phone is this?">${[["0", "Everyone"], ...cookList(m)].map(iAm).join("")}</div></div>`;
}
/** What to do now, this cook's first, or when there'll be something. */
function doNowList(m, { due, next }, now, mine) {
  if (!due.length) {
    const nextAt = next[0] && next[0].t < Infinity ? " Next at " + when(next[0].t, now) + "." : "";
    return `<p class="calm">Nothing to do right now.${nextAt}</p>`;
  }
  const others = (r) => mine && r.st?.hands && r.it?.cook && r.it.cook !== mine;
  const card = (r) => dueCard(m, r);
  const theirs = due.filter(others);
  const forOthers = theirs.length ? `<h3>For the others</h3>${theirs.map(card).join("")}` : "";
  return `<h2>Do now</h2>${due.filter((r) => !others(r)).map(card).join("")}${forOthers}`;
}
/** What's next, in time order, with this cook's marked. */
function nextList(m, next, now, mine) {
  if (!next.length) return "";
  const shown = showAllNext ? next : next.slice(0, 5);
  const moreText = showAllNext ? "Show fewer" : `Show ${next.length - 5} more`;
  const more = next.length > 5 ? `<button class="btn small" data-act="more-next">${moreText}</button>` : "";
  return `<section><h2>Next</h2><ul class="next">${shown.map((r) => nextRow(m, r, now, mine)).join("")}</ul>${more}</section>`;
}
function doneList(m, done) {
  if (!done.length) return "";
  const open = openHow.has("list-done") ? "open" : "";
  return `<details class="donelist" data-how="list-done" ${open}><summary>Done (${done.length})</summary><ul class="next">${done.map((r) => doneRow(m, r)).join("")}</ul></details>`;
}
/** The Cook tab while cooking. */
function cookingView(m) {
  const now = nowMin(), jobs = agenda(m, now), { due, running, next, done } = jobs, slip = drift(m, now);
  const allDone = !due.length && !running.length && !next.length;
  const mine = me();
  // Asked at the top, or under what there is to do; once it's been answered it's kept at the end. The same goes for
  // sounds: any tap turns them on, so "Start" does too.
  const answered = localStorage.getItem("dt:me:" + route.id) !== null;
  const whose = whoseBox(m, answered ? mine : null);
  const askWhose = answered ? "" : whose;
  const unlock = `<button class="btn wide" id="unlock" data-act="unlock" hidden>${icon("bell")} Tap to turn on sounds</button>`;
  const tellIt = aiReady() && store.online ? `<button data-act="say-what">${icon("mic")}Tell it</button>` : "";
  return `${cookHead(m.schedule, slip)}
    ${due.length ? "" : askWhose + unlock}
    ${behindBox(m, slip)}
    ${allDone ? `<div class="empty"><p class="lead"><b>Everything's done.</b> Enjoy it.</p><button class="btn primary" data-act="end-cooking">Finish</button></div>` : ""}
    <div class="two"><div>
    <section aria-label="Do now" data-next-focus tabindex="-1">${allDone ? "" : doNowList(m, jobs, now, mine)}</section>
    <button class="status" data-act="say-status" data-status title="Tap to hear it"></button>
    ${due.length ? unlock + askWhose : ""}
    </div><div>
    ${running.length ? `<section><h2>On the go</h2>${running.map((r) => (r.timer ? timerCard(r.timer) : runCard(m, r))).join("")}</section>` : ""}
    ${nextList(m, next, now, mine)}
    ${ovenRows(m)}
    ${doneList(m, done)}
    </div></div>
    ${answered ? whose : ""}
    <div class="tools">${allDone ? "" : '<button class="btn small" data-act="end-cooking">Stop cooking</button>'}<a class="btn small" href="#/m/${route.id}/display">${icon("screen")} Kitchen display</a></div>
    <div class="dock tools4"><button data-act="timer">${icon("timer")}Timer</button>${tellIt}<button data-act="ask">${icon("spark")}Ask Claude</button><button data-act="shift">${icon("later")}Move dinner</button></div>`;
}

/** A line in the Cook tab's list of what's been done, with a way to undo it where there is one. */
function doneRow(m, r) {
  if (r.log) {
    const res = m.resources[r.log.res];
    const state = r.log.t ? "set to " + dial(res, r.log.t) + "°C" : "turned off";
    return `<li><time>${clock(r.t)}</time><span><b>${esc(res?.name || "Oven")}</b>: ${state}</span><button class="btn small" data-act="undo-dial" data-id="${esc(r.log.id)}">Undo</button></li>`;
  }
  if (r.served) return `<li><time>${clock(r.t)}</time><span><b>Dinner</b>: served</span><button class="btn small" data-act="undo-served">Undo</button></li>`;
  const undo = r.v.auto || !m.live.stages[r.st.id] ? "" : `<button class="btn small" data-act="undo" data-id="${esc(r.st.id)}">Undo</button>`;
  return `<li><time>${clock(r.t)}</time><span><b>${esc(r.d.name)}</b>: ${esc(r.st.name)}</span>${undo}</li>`;
}

/** The ovens, and what they were last said to be at. Tapping one says something else. */
function ovenRows(m) {
  const used = new Set(Object.values(m.schedule.items).map((it) => it.res));
  const rows = inOrder(m.resources).filter((x) => isHot(x) && (used.has(x.id) || m.live.dials?.[x.id]?.t));
  if (!rows.length) return "";
  const row = (x) => {
    const t = m.live.dials?.[x.id]?.t;
    return `<li>${icon("oven")}<span><b>${esc(x.name)}</b>: ${t ? dial(x, t) + "°C" : "off, as far as you've said"}</span><button class="btn small" data-act="set-oven" data-id="${esc(x.id)}">Change</button></li>`;
  };
  return `<section><h2>Ovens</h2><ul class="next">${rows.map(row).join("")}</ul></section>`;
}
function ovenSheet(id) {
  const x = meal().resources[id], t = meal().live.dials?.[id]?.t;
  openSheet(x.name, `<form id="oven-form"><label>What the dial says, °C<input type="number" inputmode="numeric" name="t" min="50" max="300" step="5" value="${t ? dial(x, t) : ""}" placeholder="180"></label></form><p class="hint">Use this when it isn't what the plan asked for. It changes what the plan knows, not the times.</p>`,
    { actions: `<button class="btn" data-act="oven-off" data-id="${esc(id)}">It's off</button><button class="btn primary" data-act="oven-on" data-id="${esc(id)}">Set</button>` });
}

const hm = (t) => { const d = new Date(t * 60000); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
/** "13:10" as the time nearest to `near`, so that it works either side of midnight. */
function timeNear(value, near) {
  const [h, m] = value.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const d = new Date(near * 60000);
  d.setHours(h, m, 0, 0);
  const t = d.getTime() / 60000;
  if (t - near > 720) return t - 1440;
  return near - t > 720 ? t + 1440 : t;
}
/** Where a stage can go: [its id, its name, whether that's the other thing it could go in]. */
function placesFor(m, st) {
  const places = (x, alt) => resourcesFor(m, x).map((r) => [r.id, r.name, alt]);
  return [...places(st, false), ...(st.alt ? places({ ...st, ...st.alt }, true) : [])];
}
/** Put a running stage right: when it started, when it'll finish, where it is, and what the thermometer says. */
function timesSheet(sid) {
  const m = meal(), f = findStage(m, sid), v = f && liveStages(m, nowMin())[sid];
  if (v?.state !== "running" || v.auto) return;
  const tap = m.live.stages[sid], st = f.st, check = checkOf(f.d, st);
  const places = placesFor(m, st);
  const at = places.findIndex(([id, , alt]) => id === tap.res && alt === !!tap.alt);
  const list = readings(m, sid);
  const option = ([, name], k) => `<option value="${k}" ${k === at ? "selected" : ""}>${esc(name)}</option>`;
  const where = places.length > 1 ? `<label>It's in<select name="place">${places.map((p, k) => option(p, k)).join("")}</select></label>` : "";
  const thermometer = check?.temp ? thermometerBox(sid, list, check.temp) : "";
  openSheet(`${f.d.name}: ${st.name}`, `<form id="times-form" data-sid="${esc(sid)}"><div class="row"><label>Started at<input type="time" name="start" value="${hm(v.s)}" data-was="${hm(v.s)}"></label><label>Finishes at<input type="time" name="end" value="${hm(v.e)}" data-was="${hm(v.e)}"></label></div>
      <div class="row">${[5, 10, 20].map((n) => `<button type="button" class="btn small" data-act="started-ago" data-id="${esc(sid)}" data-v="${n}">Started ${n} min earlier</button>`).join("")}</div>
      ${where}</form>
    ${thermometer}`,
  { actions: '<button class="btn primary" data-act="save-times">Save</button>' });
}
/** `ops`, and putting the stage in the `k`th place it can go, if that isn't where it is. A different time for a different
 *  place, unless the cook has just said when it'll be ready (`end`). */
function placeOps(m, sid, k, ops, end) {
  const [res, , alt] = placesFor(m, findStage(m, sid).st)[k], tap = m.live.stages[sid], sameWay = alt === !!tap.alt;
  if (res === tap.res && sameWay) return ops;
  const to = applyOps(m, ops), was = liveStages(to, nowMin())[sid];
  const moved = [...ops, ...moveOps(to, sid, res, alt)];
  return end !== null || sameWay ? [...moved, ...adjustOps(applyOps(m, moved), sid, nowMin(), { end: was.e })] : moved;
}
/** Where to log what the thermometer says, what it's said so far, and what that means. */
function thermometerBox(sid, list, target) {
  const row = (x) => `<li><time>${clock(x.at)}</time><span>${x.t}°C</span></li>`;
  const taken = list.length ? `<ul class="next">${[...list].reverse().map(row).join("")}</ul>` : "";
  return `<h3>Thermometer</h3><div class="row"><label>What it says, °C<input type="number" inputmode="decimal" id="reading" data-sid="${esc(sid)}" min="1" max="120"></label><button class="btn" data-act="log-reading" data-id="${esc(sid)}">Log it</button></div>
      ${taken}<p class="hint" data-estimate role="status">${esc(estimateText(list, target))}</p>`;
}
const estimateText = (list, target) => {
  if (!list.length) return `It's done at ${target}°C. Two readings, ten minutes or more apart, give an idea of when.`;
  const e = estimate(list, target);
  if (!e) return "Not enough to go on yet: take another in ten minutes or so.";
  return e.reached ? `That's ${target}°C: check it in the thickest part, and press Done.`
    : `Going by the last two, about ${clock(e.at)}, maybe as late as ${clock(e.by)}. It's only a guide: check again at ${clock(e.again)}.`;
};

/** Say or type what's happened. Offered only with a key and a server: the buttons work without either. */
function saidSheet() {
  const mic = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  const some = !!said.list?.length;
  const heard = said.reply ? heardBox(some) : '<p class="hint">You\'ll see what it understood before anything changes.</p>';
  const forget = some ? "Cancel" : "OK";
  const apply = some ? '<button class="btn primary" data-act="apply-said">Apply all</button>' : "";
  openSheet("What's happened?", `<div class="said"><label>In your own words<textarea id="said" rows="2" maxlength="500" autocomplete="off" placeholder="Turkey's in, potatoes are parboiled…">${esc(said.text)}</textarea></label>
    <div class="acts">${mic ? `<button class="btn" data-act="listen">${icon("mic")} Say it</button>` : ""}<button class="btn ${some ? "" : "primary"}" data-act="tell" ${said.busy ? "disabled" : ""}>Tell it</button></div>
    ${said.busy ? '<p class="hint thinking" role="status">Working out what that means…</p>' : ""}
    ${heard}</div>`,
  { actions: said.reply ? `<button class="btn" data-act="forget-said">${forget}</button>${apply}` : "" });
}
/** What Claude understood from what the cook said, before any of it is applied. */
function heardBox(some) {
  const item = (x) => `<li>${icon("check")}<span>${esc(x.text)}</span></li>`;
  const list = some ? `<ul>${said.list.map(item).join("")}</ul>` : "";
  const dropped = (said.dropped || []).map((t) => '<p class="hint">Left out: ' + esc(t) + "</p>").join("");
  return `<div class="heard" role="status"><p>${esc(said.reply)}</p>${list}${dropped}</div>`;
}

/** Something to do partway through a stage: it has rung, and stays until it's been done or the stage has. */
const nudgeCard = ({ t, d, st, nudge }) => `<article class="do"><div class="what">${tile(typeOf(st), "bell")}<div>${title(d, { name: nudge.text[0].toUpperCase() + nudge.text.slice(1) })}<span class="sub"><span data-ago="${t}"></span> · During "${esc(st.name)}"</span></div></div>
    <div class="acts"><button class="btn primary" data-act="nudged" data-id="${esc(st.id)}" data-v="${esc(nudge.key)}">Done</button></div></article>`;

function dueCard(m, r) {
  if (r.nudge) return nudgeCard(r);
  if (r.oven) return `<article class="do"><div class="what">${tile("oven")}<div><b>${esc(ovenText(m, r.oven))}</b><span class="sub" data-ago="${r.t}"></span></div></div>
    <div class="acts"><button class="btn primary" data-act="dial" data-id="${esc(r.oven.res)}" data-v="${r.oven.temp}">Done</button></div></article>`;
  if (r.dishup) return `<article class="do"><div class="what">${tile("hand", "plate")}<div><b>Dish up</b><span class="sub">Everything for the table, for ${clock(m.schedule.serve)}</span><span class="sub" data-ago="${r.t}"></span></div></div>
    <div class="acts"><button class="btn primary" data-act="served">Dinner's served</button></div></article>`;
  const { d, st, it, prev } = r;
  const after = prev?.v.state === "running" ? `<span class="sub">After "${esc(prev.st.name)}" finishes</span>` : "";
  const note = st.note ? `<p class="note">${esc(st.note)}</p>` : "";
  return `<article class="do"><div class="what">${tile(typeOf(st))}<div>${title(d, st)}<span class="sub"><span data-ago="${it.s}"></span> · ${esc(describe(m, st, it))}</span>${after}${note}${careBox(m, d)}${howBox(d, st)}${recipeBox(d, st.id)}</div></div>
    <div class="acts"><button class="btn primary" data-act="start" data-id="${esc(st.id)}">Start</button><button class="btn" data-act="done" data-id="${esc(st.id)}">Already done</button></div></article>`;
}

const careBox = (m, d) => { const t = careWith(m, d); return t ? `<p class="note care">${icon("warn")} ${esc(t)}</p>` : ""; };

const timerCard = (x) => `<article class="run t-wait" data-end="${x.s + x.min}"><div class="what">${tile("wait", "timer")}<div><b>${esc(x.name)}</b><span class="sub">until ${clock(x.s + x.min)}</span></div><b class="count" data-left="${x.s + x.min}" role="timer"></b></div>
    <div class="track"><i data-from="${x.s}" data-to="${x.s + x.min}"></i></div>
    <div class="acts"><button class="btn primary" data-act="del-timer" data-id="${esc(x.id)}">Done</button><button class="btn" data-act="ext-timer" data-id="${esc(x.id)}">+5 min</button></div></article>`;

/** The last thing the thermometer said, and when that suggests it'll be done. */
function readingLine(m, { d, st, v }) {
  const temps = readings(m, st.id);
  if (!temps.length) return "";
  const target = checkOf(d, st)?.temp, e = target ? estimate(temps, target) : null, last = temps.at(-1);
  const soon = e && !e.reached ? ", so about " + clock(e.at) + " to " + clock(e.by) : "";
  const useIt = e?.by && e.by - v.e > 5 ? `<button class="btn small" data-act="use-estimate" data-id="${esc(st.id)}">Plan for ${clock(e.by)}</button>` : "";
  return `<span class="sub">${last.t}°C at ${clock(last.at)}${soon}</span>${useIt}`;
}
/** What can be done to a stage that's running, unless it looks after itself. */
function runButtons(st, check) {
  const label = check?.temp ? "Change its times, or log a temperature" : "Change its times";
  const timesIcon = icon(check?.temp ? "heat" : "edit");
  return `<button class="btn primary" data-act="done" data-id="${esc(st.id)}">Done</button><button class="btn" data-act="ext" data-id="${esc(st.id)}">+5 min</button><button class="btn icon" data-act="times" data-id="${esc(st.id)}" aria-label="${label}">${timesIcon}</button><button class="btn quiet" data-act="undo" data-id="${esc(st.id)}">Undo</button>`;
}
function runCard(m, r) {
  const { d, st, v, it } = r;
  const next = d.stages[d.stages.indexOf(st) + 1];
  const nudges = reminders(st, v);
  const check = checkOf(d, st);
  const then = next ? "then " + next.name.toLowerCase() : "then it's ready";
  const nudging = nudges.length ? `<span class="sub" data-nudges="${esc(JSON.stringify(nudges.map((x) => [x.t, x.text])))}"></span>` : "";
  const acts = v.auto ? "" : runButtons(st, check);
  const startNext = v.auto && next ? `<button class="btn" data-act="start" data-id="${esc(next.id)}">${esc(next.name)} now</button>` : "";
  return `<article class="run t-${typeOf(asPlaced(st, m.live.stages[st.id]))}" data-end="${v.e}"><div class="what">${tile(typeOf(st))}<div>${title(d, st)}<span class="sub">${esc([place(m, st, it), "until " + clock(v.e), then].filter(Boolean).join(" · "))}</span>
    ${nudging}${check?.temp ? `<span class="sub">Done at ${check.temp}°C inside</span>` : ""}${readingLine(m, r)}${st.note ? `<p class="note">${esc(st.note)}</p>` : ""}${careBox(m, d)}${howBox(d, st)}${recipeBox(d, st.id)}</div>
    <b class="count" data-left="${v.e}" role="timer"></b></div>
    <div class="track"><i data-from="${v.s}" data-to="${v.e}"></i></div>
    <div class="acts">${acts}
    ${startNext}</div></article>`;
}

function nextRow(m, r, now, mine) {
  if (r.oven) {
    const done = r.oven.kind === "off" ? "" : `<button class="btn small" data-act="dial" data-id="${esc(r.oven.res)}" data-v="${r.oven.temp}">Done</button>`;
    return `<li><time>${when(r.t, now)}</time>${icon("oven")}<span>${esc(ovenText(m, r.oven))}</span>${done}</li>`;
  }
  if (r.dishup) return `<li><time>${when(r.t, now)}</time>${icon("plate")}<span>Dish up</span><button class="btn small" data-act="served">Served</button></li>`;
  const can = r.prev?.v.state !== "waiting";
  const yours = mine && r.st.hands && r.it?.cook === mine;
  const start = can ? `<button class="btn small" data-act="start" data-id="${esc(r.st.id)}">Start</button>` : "";
  const what = `<b>${esc(r.d.name)}</b>: ${esc(r.st.name)}${yours ? '<i class="tag">You</i>' : ""}<small>${esc(describe(m, r.st, r.it))}</small>`;
  return `<li class="${yours ? "yours" : ""}"><time>${r.t < Infinity ? when(r.t, now) : "—"}</time>${icon(typeOf(r.st))}<span>${readable(r.d, r.st, what)}</span>${start}</li>`;
}

/** For a tablet on the worktop: what matters, large enough to read from the sink. A tap opens the ordinary page. */
function displayView(m) {
  const back = `<a class="btn icon" href="#/m/${route.id}/cook" aria-label="Back to the Cook tab">${icon("back")}</a>`;
  if (!m.live) return `<main class="display"><header>${back}<h1>${esc(m.name)}</h1></header><p class="empty">Start cooking and this shows what to do, large enough to read from across the room.</p></main>`;
  const now = nowMin(), { due, running, next } = agenda(m, now), slip = drift(m, now), late = slip && !slip.unplanned;
  const label = (r) => {
    if (r.oven) return ["", ovenText(m, r.oven)];
    if (r.dishup) return ["", "Dish up"];
    return r.timer ? ["Timer", r.timer.name] : [r.d.name, r.nudge?.text ?? r.st.name];
  };
  const button = (r) => {
    if (r.nudge) return `data-act="nudged" data-id="${esc(r.st.id)}" data-v="${esc(r.nudge.key)}">Done`;
    if (r.oven) return `data-act="dial" data-id="${esc(r.oven.res)}" data-v="${r.oven.temp}">Done`;
    return r.dishup ? 'data-act="served">Served' : `data-act="start" data-id="${esc(r.st.id)}">Start`;
  };
  const type = (r) => {
    if (r.oven) return "oven";
    if (r.dishup) return "hand";
    return r.timer ? "wait" : typeOf(asPlaced(r.st, r.it));
  };
  const name = (r) => { const [of, what] = label(r); return `<span class="name">${of ? "<small>" + esc(of) + "</small>" : ""}<b>${esc(what)}</b></span>`; };
  const ovens = inOrder(m.resources).filter((x) => isHot(x) && m.live.dials?.[x.id]?.t).map((x) => `${esc(x.name)} ${dial(x, m.live.dials[x.id].t)}°C`);
  const job = (r) => `<article class="job t-${type(r)}">${icon(type(r) === "wait" ? "timer" : type(r))}${name(r)}<button class="btn primary" ${button(r)}</button></article>`;
  const more = due.length > 3 ? `<p>and ${due.length - 3} more</p>` : "";
  const doNow = due.length ? due.slice(0, 3).map(job).join("") + more : `<p class="calm">Nothing to do right now</p>`;
  const going = (r) => `<li class="t-${type(r)}" data-end="${r.t}">${icon(type(r) === "wait" ? "timer" : type(r))}${name(r)}<b class="count" data-left="${r.t}"></b><i class="track"><i data-from="${r.timer ? r.timer.s : r.v.s}" data-to="${r.t}"></i></i></li>`;
  const coming = (r) => `<span><b>${r.t < Infinity ? when(r.t, now) : ""}</b> ${esc(label(r).filter(Boolean).join(": "))}</span>`;
  const behind = late ? span(slip.by) + " behind, " : "";
  const ovenList = ovens.length ? `<span class="ovens">${icon("oven")} ${ovens.join(", ")}</span>` : "";
  return `<main class="display"><header class="${late ? "late" : ""}">${back}<h1 class="vh">${esc(m.name)}, kitchen display</h1><div><small>Now</small><b class="time" data-clock></b></div><div><small>Serving</small><b class="time">${clock(m.schedule.serve)}</b></div><div><small>${behind}<span data-serve-label>in</span></small><b class="time" data-left="${m.schedule.serve}"></b></div></header>
    <section aria-label="Do now" data-next-focus tabindex="-1">${doNow}</section>
    ${running.length ? `<ul class="going">${running.slice(0, 6).map(going).join("")}</ul>` : ""}
    <footer>${next.slice(0, 3).map(coming).join("")}${ovenList}</footer></main>`;
}

/* ---------- is this phone ready? ---------- */

const phone = { kept: null, stays: null };           // what has to be looked up: whether the app's files are stored, and whether they'll be kept
async function checkPhone() {
  try { phone.kept = !!(await caches.match("./")) && !!(await caches.match("app.js")); } catch { phone.kept = false; }
  try { phone.stays = await navigator.storage?.persisted?.() ?? null; } catch { phone.stays = null; }
  render();
}
/** What the day depends on, for this phone: [{ok: true | false | null, text, button}]. null is something only the cook can say. */
function readyChecks(m) {
  const ios = /iPhone|iPad/.test(navigator.userAgent), installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const permission = globalThis.Notification?.permission, s = settings || {};
  const btn = (act, text) => `<button class="btn small" data-act="${act}">${text}</button>`;
  const iSay = ([k, t]) => `<button data-act="i-am" data-id="${k}" aria-pressed="${localStorage.getItem("dt:me:" + route.id) === k}">${esc(t)}</button>`;
  return [
    muted() ? { ok: false, text: "Sound is turned off here.", button: btn("mute", "Turn it on") }
      : { ok: localStorage.getItem("dt:heard") === "1" || null, text: "Sound. Play the alarm and see that you can hear it." + (ios ? " The switch on the side of an iPhone silences it." : ""), button: btn("hear", "Play it") },
    ntfyCheck(m, s, btn),
    notificationCheck(permission, ios && !installed, btn),
    { ok: "wakeLock" in navigator, text: "wakeLock" in navigator ? "The screen stays on while cooking" : "This browser can't keep the screen on: set it to stay on longer in the phone's settings." },
    offlineCheck(),
    cookCount(m) > 1 ? { ok: localStorage.getItem("dt:me:" + route.id) !== null || null, text: "Whose phone is this?", button: `<div class="seg" role="group" aria-label="Whose phone is this?">${[["0", "Everyone"], ...cookList(m)].map(iSay).join("")}</div>` } : null,
  ].filter(Boolean);
}
function ntfyCheck(m, s, btn) {
  if (!s.ntfy_available) return null;
  if (!s.ntfy_topic) return { ok: false, text: "Alerts with the screen off need an ntfy topic.", button: '<a class="btn small" href="#/settings">Set it up</a>' };
  return { ok: localStorage.getItem("dt:arrived") === "1" || null, text: `Alerts with the screen off. In the ntfy app, subscribe to <b>${esc(myTopic(m) || s.ntfy_topic)}</b> on <b>${esc(s.ntfy_server)}</b>, then send one here.`, button: btn("try-ntfy", "Send one") + (sentTest ? btn("arrived", "It arrived") : "") };
}
function notificationCheck(permission, needsHomeScreen, btn) {
  if (permission === "granted") return { ok: true, text: "Notifications" };
  if (permission === "denied") return { ok: false, text: "Notifications are blocked. Allow them for this site in the browser's settings." };
  if (permission === "default") return { ok: null, text: "Notifications, for when this page is open behind something else.", button: btn("allow", "Allow them") };
  return needsHomeScreen ? { ok: false, text: "Notifications need the app on your Home Screen: press Share, then Add to Home Screen." } : null;
}
function offlineCheck() {
  if (phone.kept === null) return null;
  return phone.kept ? { ok: true, text: "It works here with no signal" } : { ok: false, text: "The app isn't stored on this phone yet, so it needs a signal. Load it once over https and it will be." };
}
let sentTest = false;
const myTopic = (m) => { const k = me(); return (k && m.names?.[k] && settings?.ntfy_people?.[m.names[k].trim().toLowerCase()]) || ""; };
function readyBox(m) {
  const list = readyChecks(m), left = list.filter((x) => !x.ok);
  if (!left.length) return `<p class="ready">${icon("check")} This phone is ready.</p>`;
  return `<section class="card readybox"><h2>Is this phone ready?</h2><ul class="next">${[...left, ...list.filter((x) => x.ok)].map(readyRow).join("")}</ul></section>`;
}
function readyRow(x) {
  let cls = "", sign = "wait";
  if (x.ok) [cls, sign] = ["ok", "check"];
  else if (x.ok === false) [cls, sign] = ["bad", "warn"];
  const acts = !x.ok && x.button ? `<div class="acts">${x.button}</div>` : "";
  return `<li class="${cls}">${icon(sign)}<span>${x.text}</span>${acts}</li>`;
}

/* ---------- after the meal ---------- */

function afterView(m) {
  const c = m.cooked;
  const late = c.served ? c.served - c.target : 0;
  let onTime = 0;
  const rows = inOrder(m.dishes).map((d) => {
    const x = d.stages.map((st) => c.stages[st.id]).findLast(Boolean);
    if (!x) return "";
    const by = x.e - x.pe;
    if (Math.abs(by) < 3) { onTime++; return ""; }
    return `<li><time>${clock(x.e)}</time><span><b>${esc(d.name)}</b><small>planned for ${clock(x.pe)}, ${span(Math.abs(by))} ${by > 0 ? "late" : "early"}</small></span></li>`;
  }).join("");
  const learnt = surprises(m).map(({ d, st, took, was }) => {
    // One quick roast is no reason to plan a shorter one: a thermometer decides, and the timings stay sourced.
    const offer = took > was || !checkOf(d, st);
    let save = "";
    if (offer) save = c.stages[st.id].saved ? `<span class="tag">${icon("check")} Saved</span>` : `<button class="btn small" data-act="save-took" data-id="${esc(st.id)}">Save to your dishes</button>`;
    return `<li><span>${esc(d.name)}: ${esc(st.name)} took <b>${span(took)}</b>, not ${span(was)}.${offer ? "" : " Left as it is: go by the thermometer."}</span>${save}</li>`;
  }).join("");
  let served = `Planned for ${clock(c.target)}.`;
  if (c.served) {
    const way = late > 0 ? "later" : "earlier";
    const by = Math.abs(late) < 3 ? "on time" : `${span(Math.abs(late))} ${way} than planned`;
    served = `Served at <b>${clock(c.served)}</b>, ${by}.`;
  }
  const asPlanned = rows ? plural(onTime, "other dish", "other dishes") + " finished as planned." : "Every dish finished as planned.";
  const debrief = aiReady() ? '<button class="btn small" data-act="ask-about" data-q="How did it go, what caused any delay, and what should I change in the saved dishes for next time?">' + icon("spark") + " Ask Claude for a debrief</button>" : "";
  return `<section class="after"><h2>How it went</h2><p class="lead">${served}</p>
    ${rows ? `<ul class="next">${rows}</ul>` : ""}${onTime ? `<p class="hint">${asPlanned}</p>` : ""}${learnt ? `<h3>For next time</h3><ul class="next learnt">${learnt}</ul>` : ""}
    <label>Notes for next time<textarea data-meal="notes" rows="3" maxlength="4000" placeholder="Order a smaller bird. Start the gravy earlier.">${esc(m.notes || "")}</textarea></label>
    <p class="hint">Shown at the top when you copy this meal to a new one.</p>
    <div class="tools"><button class="btn small" data-act="copy-meal">Copy to a new meal</button>${debrief}</div></section>`;
}

/** Seconds as "4:05", or "1:04:05" from an hour up. */
function hms(sec) {
  const a = Math.abs(Math.round(sec));
  const h = Math.floor(a / 3600), mm = Math.floor((a % 3600) / 60), ss = a % 60;
  return h ? `${h}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${mm}:${String(ss).padStart(2, "0")}`;
}
/** What a countdown says: how long is left, or how long it's over by. */
const leftText = (left) => (left < -0.5 ? "+" : "") + hms(left);
const dueText = (by) => (by >= 1 ? `Due ${span(by)} ago` : "Due now");
/** The next of a running stage's reminders, from [[time, text]]. */
const nudgeText = (list, now) => { const n = list.find(([t]) => t > now); return n ? `${n[1]} in ${span(Math.max(1, n[0] - now))}` : ""; };
/* Live numbers are written into the page each second rather than re-rendering it. */
function tick() {
  const now = nowMin();
  const set = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  for (const el of $$("[data-left]")) set(el, leftText((Number(el.dataset.left) - now) * 60));
  for (const el of $$("[data-status]")) set(el, statusLine(meal(), now));
  for (const el of $$("[data-serve-label]")) set(el, (meal()?.schedule?.serve ?? 0) < now ? "over by" : "in");
  for (const el of $$("[data-end]")) el.classList.toggle("over", Number(el.dataset.end) <= now);
  for (const el of $$("[data-from]")) el.style.width = Math.min(100, Math.max(0, ((now - el.dataset.from) / (el.dataset.to - el.dataset.from)) * 100)) + "%";
  for (const el of $$("[data-ago]")) { const by = Math.floor(now - Number(el.dataset.ago)); set(el, dueText(by)); el.classList.toggle("overdue", by >= 3); }
  for (const el of $$("[data-nudges]")) set(el, nudgeText(JSON.parse(el.dataset.nudges), now));
  for (const el of $$("[data-clock]")) set(el, clock(now));
  for (const el of $$(".gantt .now")) el.style.left = (now - el.dataset.t0) * el.dataset.px + "px";
}

/* ---------- alarms ---------- */

let audio = null;
const muted = () => localStorage.getItem("dt:mute") === "1";
const speaking = () => localStorage.getItem("dt:speak") === "1";
const rung = new Set(JSON.parse(localStorage.getItem("dt:rung") || "[]"));

function unlockAudio() {
  try { audio ||= new AudioContext(); audio.resume(); } catch { /* no sound here */ }
  if (speaking()) say("");        // speech needs a tap first too
}
function say(text) {
  if (muted() || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-GB";
  speechSynthesis.speak(u);
}
/** Browsers only ask from a tap, and only once: from Start cooking, or the first tap on a meal already under way. */
let askedToNotify = false;
function askToNotify() {
  if (askedToNotify || globalThis.Notification?.permission !== "default") return;
  askedToNotify = true;
  void Notification.requestPermission();
}
function chime() {
  if (muted() || audio?.state !== "running") return;
  [0, 0.22, 0.44, 1.1, 1.32, 1.54].forEach((d, k) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = [660, 880, 1100][k % 3];
    g.gain.setValueAtTime(0.0001, audio.currentTime + d);
    g.gain.exponentialRampToValueAtTime(0.35, audio.currentTime + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + d + 0.2);
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + d);
    o.stop(audio.currentTime + d + 0.22);
  });
}
/** Rings for the meal this device is cooking, whichever screen it's on. reconcile() remembers which that is, until
 *  nothing in it can ring any more. */
async function ring() {
  const id = localStorage.getItem("dt:cooking");
  if (!id) return;
  const m = store.get(id);
  const t = Date.now();
  const mine = (a) => { const k = Number(localStorage.getItem("dt:me:" + id)) || 0; return !k || !a.cook || a.cook === k || k > cookCount(m); };
  const list = (m?.alerts || []).filter((a) => (m.live || a.keep) && a.at > t - 90000);
  if (!m || (!m.live && !list.length)) { localStorage.removeItem("dt:cooking"); return; }
  const due = list.filter((a) => a.at <= t && !rung.has(a.id + a.at) && mine(a));
  if (!due.length) return;
  for (const a of due) rung.add(a.id + a.at);
  localStorage.setItem("dt:rung", JSON.stringify([...rung].slice(-200)));
  chime();
  if (speaking()) setTimeout(() => say(due.map((a) => spoken(a.title)).join(". ")), audio?.state === "running" ? 1900 : 0);
  if (!muted()) navigator.vibrate?.([300, 150, 300, 150, 300]);
  const here = route.id === id && cookingPage();
  toast(due.map((a) => a.title).join(" · "), { ms: 8000, alarm: true, ...(here ? {} : { action: "Open", run: () => { location.hash = `#/m/${id}/cook`; } }) });
  if (document.hidden && globalThis.Notification?.permission === "granted") {
    const reg = await navigator.serviceWorker?.getRegistration();
    for (const a of due) void reg?.showNotification(a.title, { body: a.body, icon: "icon-192.png", tag: a.id, data: { to: `#/m/${id}/cook` } });
  }
}

const cookingPage = () => route.tab === "cook" || route.tab === "display";
let wakeLock = null;
async function keepAwake() {
  const want = !!meal()?.live && cookingPage() && !document.hidden;
  if (want && !wakeLock) {
    try {
      wakeLock = await navigator.wakeLock?.request("screen") || null;
      wakeLock?.addEventListener("release", () => { wakeLock = null; });
    } catch { wakeLock = null; }
  } else if (!want && wakeLock) wakeLock.release();
}

/* ---------- sheets ---------- */

const sheet = $("#sheet");
/** A modal sheet covers the rest of the page and takes its taps, so while one is open messages go inside it. */
const placeToast = (inside) => (inside && $("#toast").classList.contains("on") ? sheet : document.body).append($("#toast"));
function openSheet(heading, html, { actions: buttons = "" } = {}) {
  placeToast(false);
  const footer = buttons ? `<footer>${buttons}</footer>` : "";
  sheet.innerHTML = `<header><h2 id="sheet-title">${esc(heading)}</h2><button class="btn icon" data-act="close" aria-label="Close">${icon("close")}</button></header><div class="body">${html}</div>${footer}`;
  if (!sheet.open) sheet.showModal();
  placeToast(true);
}
function closeSheet() {
  if (sheet.open) sheet.close();
  tidySheet();
}
function tidySheet() {
  placeToast(false);
  // A change that was shown and turned down leaves its new value in the field it was typed in.
  if (proposal) { proposal = null; lastHtml = ""; }
  const left = draft;
  draft = null;
  photos = [];
  render();
  if (left && JSON.stringify(left.dish) !== left.was) {
    toast(left.isNew ? `${left.dish.name || "The dish"} wasn't added` : `Your changes to ${left.dish.name || "the dish"} weren't saved`,
      left.at === route.id ? { ms: 8000, action: "Go back", run: () => { if (left.at === route.id) { draft = left; dishSheet(); } } } : {});
  }
}
// For Escape and the back gesture. The event comes late: by then another sheet may be open, and it isn't that one's business.
sheet.addEventListener("close", () => { if (!sheet.open) tidySheet(); });
sheet.addEventListener("click", (e) => { if (e.target === sheet && !draft) closeSheet(); });

let toastTimer = 0;
/** A message at the bottom of the screen. With `action`, it has a button that does `run`. */
function toast(text, { ms = 3500, action = "", run = null, alarm = false } = {}) {
  const el = $("#toast");
  // An alarm mustn't take away an Undo that's about to be pressed: it's put in front of it.
  if (alarm && el.matches(".on.acts-on") && $("button", el)?.textContent === "Undo") {
    el.firstChild.textContent = `${text}. ${el.firstChild.textContent}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove("on"); placeToast(false); }, ms);
    return;
  }
  el.textContent = text;
  if (action) {
    const b = Object.assign(document.createElement("button"), { textContent: action, className: "btn small" });
    b.addEventListener("click", () => { el.classList.remove("on"); run(); });
    el.append(b);
  }
  el.classList.toggle("acts-on", !!action);
  el.classList.add("on");
  placeToast(sheet.open);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove("on"); placeToast(false); }, ms);
}

const mealFields = (m) => {
  const checked = m.asap ? "checked" : "";
  return `<label>Name<input name="name" value="${esc(m.name)}" maxlength="80" required></label>
  <label>Serve at<input type="datetime-local" name="serveAt" value="${esc(m.serveAt)}" required ${m.asap ? "disabled" : ""}></label>
  ${m.live || m.paused ? "" : `<label class="check"><input type="checkbox" name="asap" ${checked}> As soon as possible</label>`}
  <label>People eating<input type="number" inputmode="numeric" name="guests" min="1" max="60" value="${esc(m.guests)}" required></label>`;
};

function newMealSheet() {
  const d = new Date();
  const xmas = new Date(d.getFullYear(), 11, 25, 14, 0);
  const festive = xmas - d > 0 && xmas - d < 50 * 864e5;
  const sunday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + ((7 - d.getDay()) % 7 || 7), 14, 0);
  const last = store.list()[0], mine = store.get(KITCHEN);
  let kitchen = "";
  if (mine) kitchen = `In your default kitchen: ${kitLine(mine)}.`;
  else if (last) kitchen = `The kitchen is copied from ${last.name}. You can set a default one from its Kitchen tab.`;
  const kitchenHint = kitchen ? `<p class="hint">${esc(kitchen)}</p>` : "";
  openSheet("New meal", `<form id="meal-form">${mealFields({ name: festive ? "Christmas dinner" : "Sunday roast", serveAt: localInput(festive ? xmas : sunday), guests: 6 })}
    <label class="check"><input type="checkbox" name="starter" ${festive ? "checked" : ""}> Start with a typical Christmas dinner, which I'll edit</label>
    <label id="describe" ${aiReady() ? "" : "hidden"}>Or describe it, and Claude drafts a menu to pick from<textarea name="describe" rows="3" maxlength="8000" placeholder="Boxing Day for 10, two vegetarians. Glazed ham, a nut roast, dauphinoise, something green, trifle."></textarea></label>${kitchenHint}</form>`,
  { actions: '<button class="btn primary" data-act="create-meal">Create</button>' });
}

/** The next time this meal could be: the 25th for a Christmas dinner, otherwise the same day of the week, at the same time. */
function nextDate(m) {
  const was = new Date(m.serveAt), d = new Date();
  if (/christmas|xmas/i.test(m.name) && was.getMonth() === 11) { d.setMonth(11, was.getDate()); d.setHours(was.getHours(), was.getMinutes(), 0, 0); if (d < new Date()) d.setFullYear(d.getFullYear() + 1); }
  else { d.setHours(was.getHours(), was.getMinutes(), 0, 0); d.setDate(d.getDate() + (((was.getDay() - d.getDay() + 7) % 7) || 7)); }
  return localInput(d);
}
function copySheet(m) {
  const busy = Object.keys(m.busy || {}).length, mine = store.get(KITCHEN);
  openSheet("Copy to a new meal", `<form id="meal-form" data-copy="1">${mealFields({ ...m, name: m.name.replace(/( \(copy\))+$/, ""), serveAt: nextDate(m), asap: null, live: null, paused: null })}
    ${busy ? `<label class="check"><input type="checkbox" name="busy"> Keep its busy times (${inOrder(m.busy).map((b) => esc(b.name)).join(", ")})</label>` : ""}
    ${mine && !sameKitchen(m, mine) ? '<label class="check"><input type="checkbox" name="mine"> Use your default kitchen, not this meal\'s</label>' : ""}</form>
    <p class="hint">Its dishes come too, and your notes from it. If the number of people changes, you'll be offered new timings for the dishes that depend on it.</p>`,
    { actions: '<button class="btn primary" data-act="make-copy">Make the copy</button>' });
}

function editMealSheet(m) {
  openSheet("Meal details", `<form id="meal-form">${mealFields(m)}</form><p class="hint">If the number of people changes, you'll be offered new timings for the dishes that depend on it.</p>`,
    { actions: '<button class="btn primary" data-act="save-meal">Save</button>' });
}

function menuSheet() {
  const last = byWhom(route.id) ? `<button class="btn wide left danger" data-act="leave-meal">${icon("close")} Leave this meal</button>` : `<button class="btn wide left danger" data-act="delete-meal">${icon("bin")} Delete this meal</button>`;
  openSheet("Meal", `<div class="menu"><button class="btn wide left" data-act="edit-meal">${icon("edit")} Name, time and people</button><button class="btn wide left" data-act="copy-meal">${icon("copy")} Copy to a new meal</button>
    <button class="btn wide left" data-act="share-meal">${icon("people")} Share with somebody here</button>
    <a class="btn wide left" href="#/m/${route.id}/shopping">${icon("list")} Shopping list</a>${meal().schedule ? `<button class="btn wide left" data-act="calendar">${icon("timer")} Add to a calendar</button>` : ""}
    <button class="btn wide left" data-act="print">${icon("print")} Print the run sheet</button><button class="btn wide left" data-act="export-meal">${icon("down")} Save a copy as a file</button>${last}</div>`);
}

/* ---------- adding and editing dishes ---------- */

const kgOf = (d) => Number(d.kg) || 0;
const myDishes = () => inOrder(store.get(LIBDOC)?.dishes).map((d) => ({ ...d, mine: true, cat: "Your dishes" }));

/** Keep a copy of a dish for next time. One with the same name is replaced, and "Keep both" brings the old one back. */
function saveMine(dish, { id = "", quiet = false } = {}) {
  const { name, readyBefore, stages, main, recipe } = dish;
  const lib = store.get(LIBDOC);
  const same = id ? lib?.dishes[id] : inOrder(lib?.dishes).find((x) => x.name === name);
  const d = { id: same?.id || uid(), order: Date.now(), name, readyBefore, stages: stages.map((s) => ({ ...s, after: "" })), ...savedFields({ forN: Number(meal()?.guests) || undefined, ...dish }), ...(main ? { main } : {}), ...(recipe ? { recipe } : {}), ...(same?.last ? { last: same.last } : {}) };
  store.commit(LIBDOC, [...(lib ? [] : [{ p: [], v: { kind: "library", dishes: {} }, new: true }]), { p: ["dishes", d.id], v: d }]);
  if (quiet) return;
  const plain = (x) => JSON.stringify([x.readyBefore, x.stages.map(({ id: _, ...s }) => s), x.kg]);
  if (!id && same && plain(same) !== plain(d)) toast(`${name} replaced in your dishes`, { ms: 8000, action: "Keep both", run: () => {
    const old = { ...structuredClone(same), id: uid(), name: `${name} (before)`.slice(0, 80) };
    store.commit(LIBDOC, [{ p: ["dishes", old.id], v: old }]);
    toast(`The old one is "${old.name}"`);
  } });
  else toast(`${name} saved to your dishes`);
}
const forText = (d) => [d.kg ? `${d.kg} kg` : "", d.forN && !d.kg ? `for ${plural(d.forN, "person", "people")}` : "", d.done && d.done !== "medium" ? { rare: "rare", well: "well done" }[d.done] : ""].filter(Boolean).join(", ");

/** Everything saved for next time, to look at and put right without a meal. */
function mineView() {
  const list = myDishes().sort((a, b) => a.name.localeCompare(b.name));
  const total = (d) => span(d.stages.filter((s) => !s.thaw).reduce((a, s) => a + (Number(s.min) || 0), 0));
  const card = (d) => `<li class="card res"><div class="line"><button class="open grow" data-act="edit-mine" data-id="${esc(d.id)}"><b>${esc(d.name)}</b><span class="sub">${esc([total(d), plural(d.stages.length, "stage"), forText(d)].filter(Boolean).join(" · "))}</span>
      ${lastCooked(d)}</button>
      <button class="btn icon" data-act="copy-mine" data-id="${esc(d.id)}" aria-label="Duplicate ${esc(d.name)}">${icon("copy")}</button><button class="btn icon" data-act="forget-dish" data-id="${esc(d.id)}" aria-label="Delete ${esc(d.name)}">${icon("bin")}</button></div></li>`;
  const body = list.length ? `<p class="hint">Your own timings, first in the list when you add a dish. Changing one here doesn't change meals it's already in.</p>
    <ul class="cards">${list.map(card).join("")}</ul>`
    : '<div class="empty"><p>When you\'ve got a dish how you like it, press "Save to your dishes" and it\'s kept here, with its timings, for the next meal.</p></div>';
  return `${bar("Your dishes")}<main class="mine">${body}</main>`;
}
/** When a saved dish was last cooked, and which stages took longer or shorter than planned. */
function lastCooked(d) {
  if (!d.last) return "";
  const took = (t) => `${t.stage.toLowerCase()} took ${span(t.took)}, planned ${span(t.was)}`;
  const how = d.last.took?.length ? ": " + esc(d.last.took.map(took).join("; ")) : ", as planned";
  return `<span class="sub">Last cooked ${esc(d.last.on)}${how}</span>`;
}

/* ---------- shopping ---------- */

function shoppingTab(m) {
  const list = shoppingList(m), left = list.filter((r) => !r.ticked);
  const row = (r) => {
    const amount = r.amount ? `<b>${esc(r.amount)}</b> ` : "";
    const dishes = r.dishes.length ? `<small>${esc(r.dishes.join(", "))}</small>` : "";
    const remove = r.own ? `<button class="btn icon" data-act="del-item" data-id="${esc(r.key)}" aria-label="Remove ${esc(r.name)}">${icon("bin")}</button>` : "";
    return `<li><label class="check"><input type="checkbox" data-tick="${esc(r.key)}" ${r.ticked ? "checked" : ""}><span>${amount}${esc(r.name)}${dishes}</span></label>${remove}</li>`;
  };
  const nothingLeft = list.length ? "That's everything." : "Nothing yet. Dishes bring their ingredients with them.";
  const toGet = left.length ? `<ul class="next shop">${left.map(row).join("")}</ul>` : `<p class="calm">${nothingLeft}</p>`;
  const gotOpen = openHow.has("list-got") ? "open" : "";
  const got = list.length > left.length ? `<details class="donelist" data-how="list-got" ${gotOpen}><summary>Got it (${list.length - left.length})</summary><ul class="next shop">${list.filter((r) => r.ticked).map(row).join("")}</ul></details>` : "";
  const forgotten = aiReady() && Object.keys(m.dishes).length ? `<button class="btn small" data-act="ask-about" data-q="What have I forgotten to put on the shopping list? Check it against every recipe and dish.">${icon("spark")} What have I forgotten?</button>` : "";
  let dock = "";
  if (left.length) {
    const send = nimblistReady() ? '<button class="btn primary" data-act="to-nimblist">Send to Nimblist</button>' : "";
    dock = `<div class="dock">${send}<button class="btn ${nimblistReady() ? "" : "primary"}" data-act="share-list">${navigator.share ? "Share" : "Copy"} the list</button></div>`;
  }
  return `<h2>Shopping for ${plural(Number(m.guests) || 6, "person", "people")}</h2>
    <form class="row additem" id="item-form"><label class="grow">Add something<input name="item" maxlength="100" autocomplete="off" placeholder="Foil, crackers, a thermometer"></label><button class="btn" data-act="add-item">Add</button></form>
    ${toGet}
    ${got}
    ${forgotten}
    <p class="hint">Amounts come from your recipes, scaled to the number of people unless you've kept to the recipe's own, and for a few things from a portion guide. Where there's no amount, nobody's guessed one: check your recipe.</p>
    ${dock}`;
}
let sendKey = "";
async function nimblistSheet() {
  const m = meal(), items = nimblistItems(m), all = shoppingList(m).filter((r) => !r.ticked).length;
  const show = (inner, buttons = "") => openSheet("Send to Nimblist", inner, { actions: buttons });
  const option = (l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`;
  show('<p class="hint" role="status">Getting your lists…</p>');
  try {
    const lists = await api("lists", { timeout: 15000 });
    if ($("#sheet-title")?.textContent !== "Send to Nimblist" || !sheet.open) return;
    sendKey = uid() + uid();
    show(`<form id="send-form"><label>Add to<select name="list">${lists.map(option).join("")}<option value="">A new list</option></select></label>
      <label data-newlist ${lists.length ? "hidden" : ""}>Call it<input name="name" maxlength="100" value="${esc(m.name)}"></label></form>
      <h3>${plural(items.length, "thing")} to add${all > items.length ? `, the first ${items.length} of ${all}` : ""}</h3><ul class="ingredients">${items.map((x) => `<li>${esc([x.quantity, x.name].filter(Boolean).join(" "))}</li>`).join("")}</ul>
      <p class="hint">Something that's on the list already is added to, not repeated. Nothing there is removed.</p>`, '<button class="btn primary" data-act="send-list">Add them</button>');
  } catch (e) { if (sheet.open) show(`<p role="status">${esc(store.online ? e.message : "This needs the server, which can't be reached right now.")}</p>`); }
}
/** Ops that make room for ticks and things typed in, on a meal that has none yet. */
const shopOps = (m, ops) => [{ p: ["shop"], v: { ticked: {}, own: {} }, init: true }, ...ops];

/* ---------- who can't eat what ---------- */

function dietBox(m) {
  const list = people(m), report = dietReport(m);
  const notFor = (x) => `${x.d.name} (${x.why.join(", ")})`;
  const warning = (w) => `<p class="note care">${icon("warn")} ${esc(w)}</p>`;
  const card = (p, k) => {
    const option = ([v, [t]]) => `<option value="${v}" ${v === p.need ? "selected" : ""}>${esc(t[0].toUpperCase() + t.slice(1))}</option>`;
    const not = report[k].not.length ? " Not for them: " + esc(report[k].not.map(notFor).join(", ")) + "." : "";
    return `<li class="card res"><div class="line"><label class="grow">Who<input data-diet="${esc(p.id)}" data-f="name" value="${esc(p.name)}" maxlength="30" placeholder="Name"></label>
      <label class="grow">What<select data-diet="${esc(p.id)}" data-f="need">${Object.entries(NEEDS).map(option).join("")}</select></label>
      <button class="btn icon" data-act="del-diet" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name || "this person")}">${icon("bin")}</button></div>
      <p class="hint">${esc(dietLine(report[k]))}${not}</p>${report[k].warnings.map(warning).join("")}</li>`;
  };
  const cards = list.length ? `<ul class="cards">${list.map((p, k) => card(p, k)).join("")}</ul>
    <p class="hint">This goes by what each dish is marked as containing, which can be wrong. Always check the labels.</p>` : "";
  return `<h2>Who can't eat what</h2>${cards}
    <button class="btn small" data-act="add-diet">${icon("plus")} Add someone</button>`;
}
/** In the dish editor: what's in it. "Not said" is different from nothing. */
function containsBox(d) {
  const known = Array.isArray(d.contains), hint = !known && d.recipe?.ingredients ? suggestContains(d.recipe.ingredients) : [];
  const box = (list, f, on) => {
    const choice = (x) => `<label class="check"><input type="checkbox" data-contains="${f}" value="${x}" ${on.includes(x) ? "checked" : ""}> ${x[0].toUpperCase() + x.slice(1)}</label>`;
    return `<div class="picksome">${list.map(choice).join("")}</div>`;
  };
  const perhaps = hint.length ? `<p class="hint">Going by the ingredients, perhaps ${esc(hint.join(", "))}. Tick what's right.</p>` : "";
  const without = d.contains?.length ? '<p class="hint">Making some without? Tick what\'s left out of it.</p>' + box(d.contains, "some", d.some || []) : "";
  return `<details data-how="contains" ${openHow.has("contains") ? "open" : ""}><summary>Contains: ${known ? esc(d.contains.join(", ") || "none of these") : "not said"}</summary>
    ${perhaps}${box(CONTAINS, "contains", d.contains || [])}
    <label class="check"><input type="checkbox" data-contains="none" ${known && !d.contains.length ? "checked" : ""}> None of these, as far as I know</label>
    ${without}</details>`;
}

/** Taking or choosing photos. They wait in `photos` until they're sent. */
const photoButtons = () => `<div class="row photos"><label class="btn small">${icon("camera")} Take a photo<input type="file" accept="image/*" capture="environment" multiple data-photos></label>
  <label class="btn small">Choose photos<input type="file" accept="image/*" multiple data-photos></label><span class="hint" data-photo-count role="status">${photos.length ? plural(photos.length, "photo") + " ready" : ""}</span></div>`;

/** A picture scaled down to something quick to send: at most 1600 px and about 330 kB, as base64 JPEG. */
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  for (let side = 1600, quality = 0.8; ; side *= 0.85, quality -= 0.1) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", Math.max(0.4, quality)).split(",")[1];
    if (data.length < 440_000 || side < 500) return { type: "image/jpeg", data };
  }
}
async function addPhotos(files) {
  const count = (t) => { for (const el of $$("[data-photo-count]")) el.textContent = t; };
  count("Getting the photo ready…");
  try {
    for (const f of files) if (photos.length < 4) photos.push(await shrink(f));
    count(plural(photos.length, "photo") + " ready");
  } catch { count("That isn't a picture this browser can open."); }
}

function addSheet() {
  openSheet("Add a dish", `<label class="search">What are you cooking?<input id="find" type="search" placeholder="Roast potatoes, trifle, …" autocomplete="off"></label><div id="found"></div>`);
  recipes.all = false;
  showFound("");
  $("#find").focus();
  void loadRecipes();
}

async function loadRecipes() {
  if (!nimblistReady()) return;
  try { recipes = { ...recipes, list: await api("recipes", { timeout: 15000 }), error: "" }; } catch (e) { recipes.error = store.online ? e.message : "Nimblist needs the server, which can't be reached right now."; }
  showRecipes();
}
/** Nimblist's part of the list. It arrives later than the rest, and mustn't disturb what's being typed. */
function showRecipes() {
  const el = $("#recipes");
  if (!el) return;
  const words = $("#find").value.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (recipes.list || []).filter((r) => words.every((w) => r.title.toLowerCase().includes(w)));
  const shown = recipes.all || words.length ? hits.slice(0, 200) : hits.slice(0, 6);
  if (!nimblistReady()) el.innerHTML = settings?.nimblist_available && !words.length ? '<p class="hint"><a href="#/settings" data-act="close-link">Connect Nimblist in Settings</a> to add your own recipes.</p>' : "";
  else if (!recipes.list) el.innerHTML = `<h3>From Nimblist</h3><p class="hint" role="status">${esc(recipes.error || "Getting your recipes…")}</p>`;
  else if (!hits.length) el.innerHTML = words.length ? "" : '<h3>From Nimblist</h3><p class="hint">There are no recipes there yet.</p>';
  else {
    const error = recipes.error ? `<p class="hint" role="status">${esc(recipes.error)}</p>` : "";
    const pick = (r) => `<li><button class="btn wide left" data-act="pick-recipe" data-id="${esc(r.id)}">${esc(r.title)}</button></li>`;
    const more = shown.length < hits.length ? `<button class="btn small more" data-act="all-recipes">Show all ${hits.length}</button>` : "";
    el.innerHTML = `<h3>From Nimblist</h3>${error}<ul class="picks">${shown.map(pick).join("")}</ul>${more}`;
  }
}

function showFound(q) {
  const mine = find(q, myDishes());
  const lib = find(q);
  const item = (e) => {
    const sub = e.mine && forText(e) ? `<small>${esc(forText(e))}</small>` : "";
    const forget = e.mine ? `<button class="btn icon" data-act="forget-dish" data-id="${esc(e.id)}" aria-label="Forget ${esc(e.name)}">${icon("bin")}</button>` : "";
    return `<li><button class="btn wide left" data-act="pick" data-id="${esc(e.mine ? "mine:" + e.id : e.key)}"><span>${esc(e.name)}${sub}</span></button>${forget}</li>`;
  };
  const name = q.trim();
  const notFound = lib.length + mine.length ? "Not what you meant?" : "Not one I know.";
  const own = name ? `<div class="own"><p>${notFound} Add <b>${esc(name)}</b> with starter timings:</p>
    <div class="row"><button class="btn" data-act="pick-generic" data-id="oven">Oven</button><button class="btn" data-act="pick-generic" data-id="hob">Hob</button><button class="btn" data-act="pick-generic" data-id="cold">No cooking</button></div></div>` : "";
  const byClaude = aiReady() ? `<textarea id="ai-dish" rows="3" maxlength="20000" placeholder="2.4 kg boned turkey crown, packet says 190°C for 2 h 10">${esc(name)}</textarea>${photoButtons()}<button class="btn" data-act="ai-dish">Suggest timings</button><p id="ai-status" class="hint" role="status"></p>`
    : `<p class="hint">${claudeHelp()}</p>`;
  const ai = `<div class="own"><p>${icon("spark")} Or let Claude work out the timings. Give a name, a weight, or paste the packet or recipe, or photograph it. The recipe is kept with the dish.</p>
    ${byClaude}</div>`;
  const paste = `<div class="own"><p>Have the recipe on a page? Paste it in, and its stages are read here on your phone.</p><button class="btn" data-act="paste">Paste a recipe</button></div>`;
  const group = (list, heading) => (list.length ? `<h3>${heading}</h3><ul class="picks">${list.map(item).join("")}</ul>` : "");
  const fromNimblist = '<div id="recipes"></div>';
  $("#found").innerHTML = name
    ? group(mine, "Your dishes") + fromNimblist + group(lib, "Suggestions") + own + paste + ai
    : group(mine, "Your dishes") + fromNimblist + CATEGORIES.map((c) => group(lib.filter((e) => e.cat === c), c)).join("") + paste + ai;
  showRecipes();
}

/** Start editing a dish. `was` is what it's compared with when the sheet is closed without saving. */
function openDraft(dish, o = {}) {
  draft = { dish, isNew: false, at: route.id, was: JSON.stringify(dish), ...o };
  openStages.clear();
  dishSheet();
}

/** How a dish's "ready" time is put: with the meal, after it, or so many days, hours or minutes before. */
function readyUnit(r) {
  if (!r) return "with";
  if (r < 0) return "after";
  if (r % 1440 === 0) return "days";
  return r % 60 === 0 ? "hours" : "before";
}
/** In the dish editor: asking Claude to check the timings, or to work the stages out from the recipe. */
function claudeCheck(d) {
  const [lead, label, placeholder, button] = d.recipe
    ? ["Claude can read the whole recipe and work out the stages. Say anything you're doing differently, and it changes the recipe to match.", "What you're doing differently", "Doubling it, in two tins", "Work out the stages"]
    : ["Check these timings with Claude. Say what's different, paste the packet, or photograph it.", "What the packet or recipe says", "Packet says 190°C for 2 h 10", "Check with Claude"];
  return `<div class="own"><p>${icon("spark")} ${lead}</p>
      <textarea id="ai-check" rows="2" maxlength="5000" aria-label="${label}" placeholder="${placeholder}"></textarea>${photoButtons()}<button class="btn" data-act="ai-check">${button}</button><p id="check-status" class="hint" role="status"></p></div>`;
}
/** In the dish editor, for a dish from the library: its weight and how it's done, and the suggested times for them. */
function libraryFields(d, lib, eating) {
  const weight = lib.kg ? `<label>Weight, kg<input type="number" inputmode="decimal" step="0.1" min="0.3" max="20" data-d="kg" value="${esc(d.kg || lib.kg)}"></label>` : "";
  const doneOption = ([v, t]) => `<option value="${v}" ${v === (d.done || "medium") ? "selected" : ""}>${t}</option>`;
  const done = lib.done ? `<label>Done<select data-d="done">${doneChoices(lib, d.rolled).map(doneOption).join("")}</select></label>` : "";
  const forWhat = lib.kg ? "this weight" : plural(eating, "person", "people");
  const isRolled = d.rolled ? "checked" : "", isFrozen = d.frozen ? "checked" : "";
  const rolled = lib.done ? `<label class="check"><input type="checkbox" data-d="rolled" ${isRolled}> It's rolled or boned, so it's cooked right through</label>` : "";
  const frozen = lib.freezes ? `<label class="check"><input type="checkbox" data-d="frozen" ${isFrozen}> It's frozen, and needs defrosting</label>` : "";
  return `<div class="row">${weight}${done}<button class="btn" data-act="resuggest">Use the suggested times for ${forWhat}</button></div>
      ${rolled}${frozen}
      <div id="retimed" role="status">${retimedText()}</div>`;
}

function dishSheet() {
  const { dish: d, isNew, comment, mine } = draft;
  const lib = libraryEntry(d), n = Number(d.forN) || Number(meal().guests) || 6;
  const r = Number(d.readyBefore) || 0;
  const unit = readyUnit(r);
  const amount = Math.abs(r) / ({ days: 1440, hours: 60 }[unit] || 1);
  const claude = aiReady() && !mine ? claudeCheck(d) : "";
  let heading = "Edit dish";
  if (mine) heading = "Your dish";
  else if (isNew) heading = "Add a dish";
  let intro = "";
  if (comment) intro = `<p class="aside">${draft.read ? "" : icon("spark") + " "}${esc(comment)}</p>`;
  else if (isNew) intro = '<p class="hint">These are suggested timings. Change anything that doesn\'t match your recipe or packet.</p>';
  const eating = mine ? n : Number(meal().guests) || 6;
  openSheet(heading, `<div id="dish-form">
    ${intro}
    <label>Name<input data-d="name" value="${esc(d.name)}" maxlength="80"></label>
    ${recipeBox(d)}
    ${lib ? libraryFields(d, lib, eating) : ""}
    <fieldset class="row"><legend>Ready</legend><input type="number" inputmode="numeric" min="0" max="999" data-d="amount" value="${amount}" aria-label="How long before or after" ${unit === "with" ? "hidden" : ""}>
      <select data-d="unit" aria-label="When it's ready">${[["with", "With the meal"], ["before", "min before serving"], ["hours", "hours before serving"], ["days", "days before serving"], ["after", "min after serving"]].map(([k, t]) => `<option value="${k}" ${k === unit ? "selected" : ""}>${t}</option>`).join("")}</select></fieldset>
    <h3>Stages, in order</h3><ol class="stages">${d.stages.map(stageCard).join("")}</ol>
    <button class="btn wide" data-act="add-stage">${icon("plus")} Add a stage</button>
    <label class="check"><input type="checkbox" data-d="serveLast" ${d.serveLast ? "checked" : ""}> Straight to the table: finish it while the rest is dished up</label>
    ${containsBox(d)}
    ${claude}
    <div class="menu">${mine ? "" : '<button class="btn small" data-act="save-mine">Save to your dishes for next time</button>'}${isNew || mine ? "" : '<button class="btn small danger" data-act="del-dish">Remove from this meal</button>'}</div></div>`,
  { actions: `<button class="btn primary" data-act="save-dish">${isNew ? "Add to the meal" : "Save"}</button>` });
}

/** What a new weight has done to the times, or that some are the cook's own and stay. */
function retimedText() {
  const { changed = [], kept = [], dish: d } = draft;
  const forKg = d.kg ? `for ${d.kg} kg ` : "";
  const keptLine = (k) => `${k.stage} is your own ${span(k.mine)}; ${forKg}the suggestion is ${span(k.suggested)}`;
  const changedNote = changed.length ? `<p class="aside">Changed: ${esc(changed.join(", "))}.</p>` : "";
  const keptNote = kept.length ? `<p class="issues"><b>${icon("warn")} Check the time.</b> ${esc(kept.map(keptLine).join(". "))}.</p>` : "";
  return changedNote + keptNote;
}
/** Work the times out again as the weight (or how it's done) changes, and show them where they are: redrawing would take the field away. */
function retimeDraft(what) {
  const { dish, changed, kept } = retime(draft.dish, what, Number(meal().guests) || 6);
  Object.assign(draft, { dish, kept, changed: changed.length ? changed : draft.changed });
}
function showTimes() {
  $$(".stage", sheet).forEach((card, i) => { const st = draft.dish.stages[i]; for (const k of ["min", "note"]) { const el = $(`[data-f="${k}"]`, card); if (el && st) el.value = st[k] ?? ""; } if (st) sumUp(i); });
  if ($("#retimed")) $("#retimed").innerHTML = retimedText();
}

const conventional = (st) => `${(Number(st.temp) || 180) + 20}°C in a conventional oven`;
/** The limits of a field for a stage's minutes. */
const minuteLimits = `min="1" max="${MAX_STAGE}"`;

/** Makers of a stage's fields in the dish editor, for stage `i`: a number, and a choice from a list. */
const stageNum = (i) => (f, label, v, o = "") => `<label>${label}<input type="number" inputmode="decimal" data-s="${i}" data-f="${f}" value="${esc(v)}" ${o}></label>`;
const stagePick = (i) => (f, label, list, v) => {
  const option = ([k, t]) => `<option value="${esc(k)}" ${k === String(v || "") ? "selected" : ""}>${esc(t)}</option>`;
  return `<label>${label}<select data-s="${i}" data-f="${f}">${list.map(option).join("")}</select></label>`;
};
/** The kinds of equipment there are, and the one this stage uses even if it's been removed. */
function kindsWith(kits, st) {
  const kinds = [...new Set(kits.map((r) => r.kind))];
  if (st.uses && !st.uses.startsWith("res:") && !kinds.includes(st.uses)) kinds.push(st.uses);
  return kinds;
}
/** What a stage can use: any of a kind, or one in particular where there are several. */
function usesField(st, i, kits, kinds) {
  const options = [["", "Nothing"], ...kinds.map((k) => [k, KINDS[k].name]), ...kits.filter((r) => kits.filter((x) => x.kind === r.kind).length > 1).map((r) => ["res:" + r.id, "Only " + r.name])];
  if (!options.some(([v]) => v === st.uses)) options.push([st.uses, "Removed equipment"]);
  const option = ([v, t]) => `<option value="${esc(v)}" ${v === st.uses ? "selected" : ""}>${esc(t)}</option>`;
  return `<label>Uses<select data-s="${i}" data-f="uses">${options.map(option).join("")}</select></label>`;
}
/** Who does it, and whether it's done ahead. */
function whoAndWhen(m, st, i) {
  const pick = stagePick(i), cooks = cookList(m);
  const whoPick = st.hands && cooks.length > 1 ? pick("who", "Who", [["", "Anyone"], ...cooks.map(([k, t]) => [k, t]), ...cooks.map(([k, t]) => ["-" + k, "Anyone but " + t])], st.who) : "";
  const ahead = st.hands || st.uses ? pick("ahead", "Do this ahead", [["", "No, as late as it can be"], ...Object.entries(AHEAD)], st.ahead) : "";
  const at = st.ahead === "at" ? pick("aheadDays", "Day", [["", "The day of the meal"], ["1", "The day before"], ...[2, 3, 4, 5, 6, 7].map((k) => [String(k), `${k} days before`])], Number(st.aheadDays) || "") + `<label>Start at<input type="time" data-s="${i}" data-f="aheadAt" value="${esc(st.aheadAt || "")}"></label>` : "";
  return `<div class="row">${whoPick}
      ${ahead}
      ${at}</div>`;
}
/** What to be reminded of partway through: every so often, and once at a time. */
function reminderFields(st, i) {
  const num = stageNum(i), once = st.once || [];
  const onceRow = (x, k) => `<div class="line">${num("once-at-" + k, "After, min", x.at || "", minuteLimits)}<label class="grow">Once, to<input data-s="${i}" data-f="once-text-${k}" value="${esc(x.text)}" maxlength="60" placeholder="take the foil off"></label><button class="btn icon" data-act="del-once" data-id="${i}" data-v="${k}" aria-label="Remove this reminder">${icon("bin")}</button></div>`;
  const add = once.length < 8 ? `<button class="btn small" data-act="add-once" data-id="${i}">${icon("bell")} Remind me once, partway through</button>` : "";
  return `<div class="row">${num("every", "Remind every, min", st.every || "", 'min="0" max="600" placeholder="never"')}<label class="grow">To<input data-s="${i}" data-f="everyText" value="${esc(st.everyText || "")}" maxlength="60" placeholder="baste, turn, stir…"></label></div>
      ${once.map(onceRow).join("")}
      ${add}`;
}
/** A note, what shows it's done, and how to do it. */
function noteFields(st, i, check) {
  return `<label>Note<input data-s="${i}" data-f="note" value="${esc(st.note || "")}" maxlength="300"></label>
      <div class="row">${stageNum(i)("checkTemp", "Done at, °C inside", check?.temp || "", 'min="0" max="100" placeholder="none"')}<label class="grow">Also check<input data-s="${i}" data-f="checkText" value="${esc(check?.text || "")}" maxlength="120" placeholder="The juices run clear"></label></div>
      <label>How, one step to a line<textarea data-s="${i}" data-f="how" rows="${Math.max(2, st.how?.length || 0)}" maxlength="1500">${esc((st.how || []).join("\n"))}</textarea></label>`;
}
/** The stage of another dish this one has to wait for. */
function afterField(m, st, i) {
  const others = inOrder(m.dishes).filter((d) => d.id !== draft.dish.id).flatMap((d) => d.stages.map((s) => [s.id, `${d.name}: ${s.name}`]));
  const option = ([v, t]) => `<option value="${esc(v)}" ${v === st.after ? "selected" : ""}>${esc(t)}</option>`;
  return others.length ? `<label>Can't start until this is finished<select data-s="${i}" data-f="after"><option value="">Nothing</option>${others.map(option).join("")}</select></label>` : "";
}
/** Whether a stage has any of what's folded away under "Reminders, notes and limits". */
const hasLimits = (st, check) => st.alt || st.every || st.once?.length || st.note || st.after || check || st.how?.length || (st.tol !== undefined && st.tol !== TOLERANCE);
function stageButtons(i) {
  const { length } = draft.dish.stages;
  return `<div class="stagebtns"><button class="btn icon" data-act="move-stage" data-id="${i}" data-v="-1" aria-label="Move up" ${i ? "" : "disabled"}>${icon("up")}</button><button class="btn icon" data-act="move-stage" data-id="${i}" data-v="1" aria-label="Move down" ${i < length - 1 ? "" : "disabled"}>${icon("down")}</button>
      <button class="btn icon" data-act="del-stage" data-id="${i}" aria-label="Delete stage" ${length > 1 ? "" : "disabled"}>${icon("bin")}</button></div>`;
}

function stageCard(st, i) {
  const m = meal(), kits = inOrder(m.resources), kinds = kindsWith(kits, st);
  const info = KINDS[st.uses ? kindOf(st) : ""];
  const check = checkOf(draft.dish, st);
  const num = stageNum(i);
  return `<li class="card stage"><div class="row"><label class="grow">Stage ${i + 1}<input data-s="${i}" data-f="name" value="${esc(st.name)}" maxlength="80"></label>${num("min", "Minutes", st.min, minuteLimits)}</div>
    <details class="needs" data-stage="${esc(st.id)}" ${openStages.has(st.id) ? "open" : ""}><summary>${tile(typeOf(st))}<span>${esc(needsText(m, st))}</span></summary>
    <div class="row">${usesField(st, i, kits, kinds)}
      ${info ? num("space", info.units[0].toUpperCase() + info.units.slice(1), st.space || 1, 'min="0.5" max="20" step="0.5"') : ""}${info?.hot ? num("temp", "°C fan", st.temp || 180, 'min="50" max="300" step="5"') : ""}</div>
    ${info?.hot ? `<p class="hint" data-conv>${conventional(st)}</p>` : ""}
    <label class="check"><input type="checkbox" data-s="${i}" data-f="hands" ${st.hands ? "checked" : ""}> Keeps a cook busy the whole time</label>
    ${whoAndWhen(m, st, i)}
    <div class="row">${num("maxWait", i === draft.dish.stages.length - 1 ? "Can wait before serving, min" : "Can wait before the next stage, min", st.maxWait || 0, 'min="0" max="10000"')}</div>
    <details ${hasLimits(st, check) ? "open" : ""}><summary>Reminders, notes and limits</summary>
      ${reminderFields(st, i)}
      ${noteFields(st, i, check)}
      ${st.uses && !st.uses.startsWith("res:") ? altFields(st, i, kinds) : ""}
      ${info?.hot ? num("tol", "Temperature can differ by, ±°C", st.tol ?? TOLERANCE, 'min="0" max="60" step="5"') : ""}
      ${afterField(m, st, i)}</details>
    ${stageButtons(i)}</details></li>`;
}

/** Something else it could go in instead, with its own time there. The plan uses it only if it helps. */
function altFields(st, i, kinds) {
  const list = [["", "Nothing else"], ...[...new Set([...kinds, ...(st.alt ? [st.alt.uses] : [])])].filter((k) => k !== st.uses).map((k) => [k, KINDS[k].name])];
  const num = stageNum(i), info = KINDS[st.alt?.uses];
  const option = ([v, t]) => `<option value="${v}" ${v === (st.alt?.uses || "") ? "selected" : ""}>${t}</option>`;
  let there = "";
  if (info) {
    const temp = info.hot ? num("altTemp", "°C fan", st.alt.temp || 180, 'min="50" max="300" step="5"') : "";
    there = num("altMin", "Minutes there", st.alt.min, minuteLimits) + num("altSpace", info.units[0].toUpperCase() + info.units.slice(1), st.alt.space, 'min="0.5" max="20" step="0.5"') + temp;
  }
  return `<div class="row"><label>Or it could go in<select data-s="${i}" data-f="altUses">${list.map(option).join("")}</select></label>${there}</div>`;
}

/** Redraw the editor where it is, with the same field in hand. */
function redrawDish() {
  const top = $(".body", sheet).scrollTop;
  const { s: i, f, d } = document.activeElement?.dataset || {};
  openStages.clear();                                     // from the page: a "toggle" event comes late
  for (const el of $$(".needs[open]", sheet)) openStages.add(el.dataset.stage);
  if (draft.unfold) openStages.add(draft.unfold);
  draft.unfold = "";
  dishSheet();
  $(".body", sheet).scrollTop = top;
  $(f ? `[data-s="${i}"][data-f="${f}"]` : `[data-d="${d}"]`, sheet)?.focus({ preventScroll: true });
}

/** Bring a stage's summary up to date after typing. Redrawing would take away the field being tapped next. */
function sumUp(i) {
  const st = draft.dish.stages[i], card = $$(".stage", sheet)[i];
  $(".needs > summary > span:last-child", card).textContent = needsText(meal(), st);
  if ($("[data-conv]", card)) $("[data-conv]", card).textContent = conventional(st);
}

/** How many minutes before serving a dish is ready, from its two fields. `usual` is for coming from "with the meal". */
function readyFrom(changed) {
  const unit = $('[data-d="unit"]').value;
  const usual = changed === "unit" ? { before: 30, hours: 2, days: 1, after: 30 }[unit] : 0;
  const amount = Math.max(0, Number($('[data-d="amount"]').value) || usual || 0);
  return Math.round({ before: amount, hours: amount * 60, days: amount * 1440, after: -amount, with: 0 }[unit]);
}
/** Read one of the dish's own fields into the draft. */
function readDishField(d, el) {
  const f = el.dataset.d;
  if (f === "name") d.name = el.value;
  else if (f === "kg") { const kg = Number(el.value); if (kg >= 0.3 && kg <= 20) { retimeDraft({ kg }); showTimes(); } }
  else if (f === "done") retimeDraft({ done: el.value });
  else if (f === "rolled" || f === "frozen") retimeDraft({ [f]: el.checked });
  else if (f === "serveLast") d.serveLast = el.checked;
  else d.readyBefore = readyFrom(f);
}
/** Something else a stage could go in, or nothing. */
function readAltUses(st, uses) {
  const k = KINDS[uses];
  if (k) st.alt = { min: st.min, ...st.alt, uses, space: 1, temp: k.hot ? st.alt?.temp || st.temp || 180 : 0 };
  else delete st.alt;
}
/** A reminder's time or words: `f` is "once-at-0", "once-text-0" and so on. */
function readOnce(st, f, value) {
  const [, what, k] = f.split("-");
  st.once[k][what] = what === "at" ? Math.max(0, Math.round(Number(value) || 0)) : value;
}
/** What shows a stage is done: a temperature, some words, or neither. */
function readCheck(d, st, f, value) {
  const c = { temp: 0, text: "", ...checkOf(d, st), ...(f === "checkTemp" ? { temp: NUM(value, 0, 100) } : { text: value.trim() }) };
  st.check = c.temp || c.text ? c : null;
}
/** Read one of a stage's fields into the draft. */
function readStageField(d, st, el) {
  const f = el.dataset.f;
  if (f === "altUses") readAltUses(st, el.value);
  else if (f?.startsWith("alt")) st.alt[f.slice(3).toLowerCase()] = Math.max(0, Number(el.value) || 0);
  else if (f === "hands") st.hands = el.checked;
  else if (["name", "uses", "everyText", "note", "after", "who", "ahead", "aheadAt"].includes(f)) st[f] = el.value;
  else if (f?.startsWith("once-")) readOnce(st, f, el.value);
  else if (f === "how") { st.how = steps(el.value.split("\n")); delete d.notesFor; }      // the cook's seen to the amounts
  else if (f === "checkTemp" || f === "checkText") readCheck(d, st, f, el.value);
  else st[f] = Math.max(0, Number(el.value) || 0);
}
/** What a stage needs once it's been given something else to use. */
function fitToKit(st) {
  const k = KINDS[kindOf(st)];
  st.space = st.uses ? st.space || 1 : 0;
  st.temp = st.uses && k?.hot ? st.temp || 180 : 0;
}
function readDraft(el) {
  const d = draft.dish;
  if (el.dataset.d) { readDishField(d, el); return; }
  const st = d.stages[Number(el.dataset.s)];
  if (!st) return;
  readStageField(d, st, el);
  if (el.dataset.f === "ahead" && st.ahead === "at") st.aheadAt ||= "09:00";
  if (el.dataset.f === "uses") fitToKit(st);
}

const steps = (list) => (Array.isArray(list) ? list : []).map((x) => String(x).trim().slice(0, 200)).filter(Boolean).slice(0, 8);

function cleanDish(d) {
  d.name = d.name.trim() || "Untitled dish";
  for (const st of d.stages) {
    st.name = st.name.trim() || "Stage";
    st.min = Math.min(MAX_STAGE, Math.max(1, Math.round(st.min) || 1));
    if (st.once) { st.once = st.once.map((x) => ({ at: x.at, text: x.text.trim() || "check it" })).filter((x) => x.at >= 1).sort((a, b) => a.at - b.at); if (!st.once.length) delete st.once; }
    if (st.alt) Object.assign(st.alt, { min: Math.min(MAX_STAGE, Math.max(1, Math.round(st.alt.min) || 1)), space: Math.max(0.5, st.alt.space || 1) });
    if (st.uses) st.space = Math.max(0.5, st.space || 1);
  }
  return d;
}

/* ---------- Claude ---------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Whether a request is over. One that went wrong is thrown. */
function isOver(j) {
  if (j.state === "error") throw Object.assign(new Error(j.error), { final: true });
  return j.state === "done";
}
/** Wait for a request to finish. `onText` gets the reply so far, as it's written. Returns {result, usage}. */
async function followJob(job, onText) {
  let seen = -1;
  for (let misses = 0; ;) {
    try {
      const j = await api(`ai/jobs/${job}?seen=${seen}&wait=20`, { timeout: 30000 });
      misses = 0;
      if (isOver(j)) return j;
      if (j.text) onText?.(j.text);
      if (j.v === seen || j.v === undefined) await sleep(500);
      seen = j.v ?? -1;
    } catch (e) {
      if (e.status === 404) throw Object.assign(new Error("The answer was lost. Ask again."), { final: true });
      if (e.final || ++misses > 5) throw e;
      await sleep(1500);
    }
  }
}
/** Ask for something and wait for it. While cooking, the quick model answers. */
async function askClaude(kind, body, onText) {
  const { job } = await api("ai/" + kind, { method: "POST", body: { ...body, live: !!meal()?.live }, timeout: 30000 });
  return followJob(job, onText);
}
const patience = () => {
  if (!store.online) return "Waiting for the server, which can't be reached right now.";
  return meal()?.live ? "Claude is thinking…" : "Claude is thinking. This can take up to a minute.";
};

/* The conversation is kept in the meal, one op to a turn, so it survives a reload and the other cook can see it.
 * A question keeps its job's id until it's answered. Whoever's looking picks the answer up, and saves it under an id
 * made from the question's, so two devices doing so write the same thing. One that can't reach the server says nothing: it
 * doesn't know what the answer was, and another device may have it. */
const turnsOf = (m) => Object.values(m?.chat || {}).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
const following = new Map();      // question id -> the reply so far
const KEEP_TURNS = 40;

function followAnswer(id, q) {
  if (following.has(q.id)) return;
  following.set(q.id, "");
  const open = () => store.get(id)?.chat?.[q.id]?.job;        // not cleared or answered meanwhile
  const answer = (turn) => {
    const waiting = open();
    following.delete(q.id);
    if (!waiting) return;
    store.commit(id, [{ p: ["chat", q.id + "a"], v: { id: q.id + "a", at: q.at + 1, role: "assistant", ...turn } }, { p: ["chat", q.id, "job"], del: true }]);
  };
  const poll = () => followJob(q.job, (text) => { following.set(q.id, text); if (id === route.id) chatChanged(); })
    .then((j) => answer({ text: j.result.reply, changes: j.result.changes, ...(j.usage ? { usage: j.usage } : {}) }), async (e) => {
      if (!e.final) {
        if (open()) setTimeout(poll, 3000);
        else following.delete(q.id);
        return;
      }
      await store.pull(id);          // another device may have had the answer
      answer({ text: e.message === "Cancelled." ? "Cancelled." : "That didn't work: " + e.message, failed: true });
    });
  void poll();
}

const applyLabel = (m, c) => {
  const name = m.dishes[c.dish_id]?.name || "a dish";
  if (c.type === "remove_dish") return `Remove ${name}`;
  if (c.type === "shopping") return "Add to the shopping list";
  if (c.type === "recipe") return `Change the recipe for ${name}`;
  if (c.type === "notes" && !Object.values(notesIn(c)).some((x) => x.length)) return `Reminders for ${name}`;
  if (c.type === "notes") return `The cook's notes for ${name}${c.made_for > 0 ? ", with amounts for " + c.made_for : ""}`;
  if (c.type === "serve_at") return `Serve at ${/T\d\d:\d\d/.test(c.time) ? when(toMin(c.time), toMin(m.serveAt)) : c.time}`;
  if (c.type === "kitchen") return [Number(c.cooks) > 0 ? plural(c.cooks, "cook") : "", ...(c.equipment || []).map((r) => `${m.resources[r.resource_id]?.name || r.name || r.kind}: ${r.capacity}`)].filter(Boolean).join(", ") || "Change the kitchen";
  return `${m.dishes[c.dish_id] ? "Change" : "Add"} ${c.name}`;
};

function chatHtml(m) {
  const turns = turnsOf(m);
  const ideas = m.live ? ["I'm running late. What can I cut or simplify?", "What should I be getting ready next?", "What's coming up in the recipes that's easy to miss?"] : ["What can I do the day before?", "Which steps need a reminder partway through?", "Are any stages too short for everything in them?", "Where is this plan tight?", ...(inOrder(m.dishes).some((d) => d.recipe) ? ["Do the stages match the recipes? What's missing?"] : []), "Does anything look wrong or unsafe?"];
  const past = m.cooked && !m.live;
  const item = (x) => "<li>" + esc(x) + "</li>";
  const stageText = (s) => esc(s.name) + " " + span(NUM(s.minutes, 1, MAX_STAGE));
  const card = (t, c, j) => {
    const reason = c.reason ? "<p>" + esc(c.reason) + "</p>" : "";
    const items = c.type === "shopping" ? `<ul class="ingredients">${(c.items || []).map(item).join("")}</ul>` : "";
    const stages = c.stages ? `<p class="sub">${c.stages.map(stageText).join(", ")}</p>` : "";
    const recipe = c.recipe?.ingredients?.length || c.recipe?.method?.length ? newRecipe(m, t, c, j) : "";
    const applyText = past && forLater(c) ? "Save to your dishes" : "Apply";
    const apply = c.applied ? `<span class="tag">${icon("check")} Applied</span>` : `<button class="btn small primary" data-act="apply-change" data-id="${esc(t.id)}" data-v="${j}">${applyText}</button>`;
    return `<div class="change"><b>${esc(applyLabel(m, c))}</b>${reason}${c.type === "notes" ? newNotes(m, t, c, j) : ""}${items}${stages}${recipe}${apply}</div>`;
  };
  const took = (u) => {
    const tokens = (Number(u.input) + Number(u.output)).toLocaleString("en-GB");
    return `<p class="sub took">${esc(String(u.model).replace("claude-", "") + ", " + u.seconds + " s, " + tokens + " tokens")}</p>`;
  };
  const question = (t) => {
    const photo = t.photos ? `<p class="sub">${icon("camera")} ${plural(t.photos, "photo")}</p>` : "";
    const waiting = t.job ? `<div class="msg partial">${esc(following.get(t.id) || "")}<p class="hint thinking">${patience()}</p><button class="btn small" data-act="cancel-ask" data-id="${esc(t.id)}">Cancel</button></div>` : "";
    return `<div class="msg me">${esc(t.text)}${photo}</div>${waiting}`;
  };
  const reply = (t) => `<div class="msg">${esc(t.text)}${(t.changes || []).map((c, j) => card(t, c, j)).join("")}${t.usage ? took(t.usage) : ""}</div>`;
  const turn = (t) => (t.role === "user" ? question(t) : reply(t));
  const idea = (q) => '<button class="btn small" data-act="idea">' + esc(q) + "</button>";
  return turns.map(turn).join("") || `<p class="hint">Claude sees this meal, its recipes, your kitchen and the plan. It suggests changes; nothing changes until you apply it.</p><div class="ideas">${ideas.map(idea).join("")}</div>`;
}
/** Reminders that would be added to a stage. */
const bellItem = (y) => `<li>${icon("bell")}<span>${span(y.at)} in: ${esc(y.text)}</span></li>`;
const bells = (st, list, added = false) => { const x = added ? list || [] : newOnce(st, list); return x.length ? `<ul class="bells">${x.map(bellItem).join("")}</ul>` : ""; };
/** The notes in a proposal, and what goes with them if they settle how much is being made. */
function newNotes(m, t, c, j) {
  const d = m.dishes[c.dish_id], list = notesIn(c), remind = remindIn(c), key = `new-${t.id}-${j}`;
  if (!d) return "";
  const amounts = !c.applied && amountsFor(d, Number(c.made_for), m.guests) ? `<p class="hint">Its recipe and the shopping list go to amounts for ${esc(c.made_for)} too.</p>` : "";
  const rings = d.stages.map((st) => { const ul = bells(st, remind[st.id], c.applied); return ul && `<p class="sub">${esc(st.name)}</p>${ul}`; }).join("");
  const stageNotes = (st) => "<b>" + esc(st.name) + "</b>" + stepList({ how: list[st.id] });
  const isOpen = openHow.has(key) ? "open" : "";
  const notesBox = Object.values(list).some((x) => x.length) ? `<details class="how" data-how="${esc(key)}" ${isOpen}><summary>The notes</summary>${d.stages.filter((st) => list[st.id]?.length).map(stageNotes).join("")}</details>` : "";
  return amounts + rings + notesBox;
}
/** The recipe that comes with a proposal, with what isn't in the one it replaces marked. */
function newRecipe(m, t, c, j) {
  const old = m.dishes[c.dish_id]?.recipe, was = new Set([...(old?.ingredients || []), ...(old?.method || [])]), key = `new-${t.id}-${j}`;
  const line = (x) => "<li>" + (old && !c.applied && !was.has(x) ? `<b>${esc(x)}</b> <span class="sub">(changed)</span>` : esc(x)) + "</li>";
  const yields = c.recipe.yields ? '<p class="hint">' + esc(c.recipe.yields) + "</p>" : "";
  return `<details class="how" data-how="${esc(key)}" ${openHow.has(key) ? "open" : ""}><summary>${old && c.type === "dish" ? "Its recipe changes too" : "The recipe"}</summary><div class="recipe">${yields}
    <ul class="ingredients">${(c.recipe.ingredients || []).map(line).join("")}</ul><ol class="steps">${(c.recipe.method || []).map(line).join("")}</ol></div></details>`;
}
const waitingFor = (m) => turnsOf(m).find((t) => t.job);

function chatSheet(question = "") {
  const typed = question || $("#ask-text")?.value || "";
  const ready = photos.length ? plural(photos.length, "photo") + " ready" : "";
  openSheet("Ask Claude", aiReady() ? `<div class="chat" aria-live="polite"></div>` : `<p id="no-key">${claudeHelp()}</p>`,
    { actions: aiReady() ? `<p class="hint" data-photo-count role="status">${ready}</p><textarea id="ask-text" rows="2" maxlength="8000" aria-label="Your question" placeholder="Ask about this meal">${esc(typed)}</textarea><label class="btn icon addphoto"><span class="vh">Add a photo</span>${icon("camera")}<input type="file" accept="image/*" multiple data-photos></label><button class="btn primary" data-act="send-ask">Ask</button>` : "" });
  if (!aiReady()) return;
  chatChanged();
  if (question) { const el = $("#ask-text"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}
/** Redraw the conversation if it's open, leaving the question being typed alone. */
let chatShown = "";
function chatChanged() {
  const el = $("#sheet .chat"), m = meal();
  if (!el || !m || !sheet.open) return;
  const waiting = waitingFor(m);
  if (waiting) followAnswer(route.id, waiting);
  $('[data-act="send-ask"]').disabled = !!waiting;
  const html = chatHtml(m) + (turnsOf(m).length && !waiting ? '<button class="link" data-act="clear-chat">Clear conversation</button>' : "");
  if (html === chatShown && el.innerHTML) return;
  chatShown = el.innerHTML = html;
  sheet.querySelector(".body").scrollTop = 1e6;
}

let sending = false;
async function sendQuestion(question) {
  question = question.trim() || (photos.length ? "What do you make of this?" : "");
  const id = route.id, m = meal();
  if (!question || waitingFor(m) || sending) return;
  sending = true;
  // The photos go with this question only: they'd be far too big to keep in the meal, so it just says there were some.
  const pictures = photos;
  const q = { id: uid(), at: Date.now(), role: "user", text: question, ...(pictures.length ? { photos: pictures.length } : {}) };
  // What didn't work was never part of the conversation; what was proposed is, so "that, but shorter" means something.
  const turns = turnsOf(m);
  const failed = new Set(turns.filter((t) => t.failed).flatMap((t) => [t.id, t.id.slice(0, -1)]));
  const history = turns.filter((t) => !failed.has(t.id)).map((t) => ({ role: t.role, text: [t.text, ...(t.photos ? [`[Sent with ${plural(t.photos, "photo")}, which you can't see any more]`] : []), ...(t.changes || []).map((c) => changeText(m, c))].join("\n") }));
  const old = turns.slice(0, Math.max(0, turns.length - KEEP_TURNS)).map((t) => ({ p: ["chat", t.id], del: true }));
  store.commit(id, [...old, { p: ["chat"], v: {}, init: true }, { p: ["chat", q.id], v: q }]);
  if ($("#ask-text")) $("#ask-text").value = "";
  photos = [];
  for (const el of $$("[data-photo-count]")) el.textContent = "";
  try {
    const { job } = await api("ai/plan", { method: "POST", body: { meal: mealText(m, nowMin()), question, history, images: pictures, live: !!m.live }, timeout: pictures.length ? 60000 : 30000 });
    store.commit(id, [{ p: ["chat", q.id, "job"], v: job }]);
  } catch (e) {
    store.commit(id, [{ p: ["chat", q.id + "a"], v: { id: q.id + "a", at: q.at + 1, role: "assistant", text: `That didn't work: ${e.message}`, failed: true } }]);
    if (pictures.length && !photos.length && id === route.id && $("#ask-text")) { photos = pictures; $("#sheet [data-photo-count]").textContent = plural(photos.length, "photo") + " ready"; }      // to ask again with
  }
  sending = false;
}

/** Once the meal's over, what changes a dish is for the next time it's made. */
const forLater = (c) => ["dish", "recipe", "notes"].includes(c.type);
const remindIn = (c) => Object.fromEntries((c.notes || []).map((x) => [x.stage_id, onceFrom(x.reminders)]));
const notesIn = (c) => Object.fromEntries((c.notes || []).map((x) => [x.stage_id, steps(x.steps)]));
const NOT_THERE = { error: "That dish isn't in the meal any more." };
/** The ops for each type of proposal but a dish, which is dishChange(). `old` is the dish it's about, and `live` its meal's stages while cooking. */
const PROPOSED = {
  notes: (m, c, old) => {
    if (!old) return NOT_THERE;
    const list = notesIn(c), remind = remindIn(c), n = NUM(c.made_for, 0, 200), amounts = amountsFor(old, n, m.guests);
    return old.stages.some((st) => list[st.id]?.length || newOnce(st, remind[st.id]).length) ? { ops: [...notesOps(old, list, n, remind), ...(amounts ? [{ p: ["dishes", old.id, "amounts"], v: amounts }] : [])] } : { error: "There's nothing in that to add." };
  },
  recipe: (m, c, old) => {
    if (!old) return NOT_THERE;
    const changed = recipeChange(old, c);
    return changed.recipe === old.recipe ? { error: "There's nothing in that to change." } : { ops: ["recipe", "contains", "some"].filter((k) => changed[k] !== undefined).map((k) => ({ p: ["dishes", old.id, k], v: changed[k] })) };
  },
  remove_dish: (m, c, old, live) => {
    if (!old) return NOT_THERE;
    if (live && old.stages.some((st) => live[st.id].state === "running")) return { error: `${old.name} is already cooking, so it stays. Remove it from its own page if you mean to.` };
    return { ops: [{ p: ["dishes", old.id], del: true }] };
  },
  shopping: (m, c) => {
    const have = new Set(shoppingList(m).map((r) => r.name.toLowerCase())), items = (c.items || []).map((x) => String(x).trim().slice(0, 100)).filter((x) => x && !have.has(x.toLowerCase())).slice(0, 50);
    return items.length ? { ops: shopOps(m, items.map((name, k) => { const x = { id: uid(), name, order: Date.now() + k }; return { p: ["shop", "own", x.id], v: x }; })) } : { error: "That's all on the list already." };
  },
  serve_at: (m, c) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(c.time) && toMin(c.time) ? { ops: [{ p: ["serveAt"], v: c.time }] } : { error: "That isn't a time I can use." }),
  kitchen: (m, c) => {
    const ops = Number(c.cooks) > 0 ? [{ p: ["cooks"], v: NUM(c.cooks, 1, 6) }] : [];
    for (const r of c.equipment || []) {
      const capacity = Math.min(20, Math.max(0.5, Number(r.capacity) || 1));
      if (m.resources[r.resource_id]) ops.push({ p: ["resources", r.resource_id, "capacity"], v: capacity });
      else if (KINDS[r.kind]) { const n = newResource(m, r.kind, r.name, capacity); ops.push({ p: ["resources", n.id], v: n }); }
    }
    return ops.length ? { ops } : { error: "There's nothing in that to change." };
  },
};
/** A dish to add or change. What's done or running in it stays as it is. */
function dishChange(m, c, old, live) {
  let d = dishFromAi(c, m, old);
  if (live && old) {
    const r = protect(old, d, live);
    if (r.error) return { error: `That can't be applied while it's cooking. ${r.error}` };
    d = r.dish;
  }
  return { ops: [{ p: ["dishes", d.id], v: d }] };
}
/** The ops for one of Claude's proposals: { ops }, or { error } when it can't be done now. */
const opsFor = (m, c) => (PROPOSED[c.type] ?? dishChange)(m, c, m.dishes[c.dish_id], m.live ? liveStages(m, nowMin()) : null);

/* ---------- a described meal ---------- */

function menuDraft() {
  const r = menu.result;
  const pick = (d, k) => {
    const lib = LIBRARY.find((e) => e.key === d.library_key);
    const claudes = lib ? "" : `<span class="tag">${icon("spark")} Claude's timings</span>`;
    const weight = lib?.kg && d.kg > 0 ? d.kg + " kg" : "";
    return `<li class="card"><label class="check"><input type="checkbox" data-pick="${k}" checked><span><b>${esc(lib?.name || d.name)}</b>${claudes}<small>${esc([weight, d.reason].filter(Boolean).join(" · "))}</small></span></label></li>`;
  };
  const drafted = r ? `<p class="aside">${icon("spark")} ${esc(r.reply)}</p><ul class="cards draft">${r.dishes.map((d, k) => pick(d, k)).join("")}</ul>` : "";
  openSheet("Describe the meal",`<label>What are you cooking, and for whom?<textarea id="menu-text" rows="3" maxlength="8000" placeholder="Boxing Day for 10, two vegetarians. Glazed ham, a nut roast, dauphinoise, something green, trifle.">${esc(menu.text)}</textarea></label>
    <div class="acts"><button class="btn ${r ? "" : "primary"}" data-act="draft-menu" ${menu.busy ? "disabled" : ""}>${r ? "Draft it again" : "Draft a menu"}</button></div>
    ${menu.busy ? '<p class="hint thinking" role="status">Claude is drafting a menu. This can take up to a minute.</p>' : ""}${menu.error ? `<p class="hint" role="status">${esc(menu.error)}</p>` : ""}
    ${drafted}`, { actions: r?.dishes.length ? '<button class="btn primary" data-act="add-picked">Add selected</button>' : "" });
}
async function draftMenu(text) {
  if (!text.trim() || menu.busy) return;
  const mine = menu = { text: text.trim(), busy: true };
  menuDraft();
  const m = meal();
  try {
    const { result } = await askClaude("menu", { description: mine.text, kitchen: kitchenText(m), library: libraryText(), dishes: inOrder(m.dishes).map((d) => d.name).join("\n") });
    mine.result = result;
  } catch (e) { mine.error = e.message; }
  mine.busy = false;
  if (menu === mine && $("#menu-text")) menuDraft();
}

/* ---------- the cook's notes ---------- */

const short = (st) => longer(st, notes.needs?.[st.id]?.min);
const noted = (st) => notes.steps[st.id]?.length || newOnce(st, notes.remind[st.id]).length || short(st);
function notesSheet() {
  const m = meal();
  const tooShort = (st) => {
    if (!short(st)) return "";
    const why = notes.needs[st.id].why ? ", as " + esc(notes.needs[st.id].why) : "";
    return `<p class="note care">${icon("timer")} ${span(st.min)} looks too short: it needs about ${span(short(st))}${why}.</p>`;
  };
  const stageNotes = (st) => `<h3>${esc(st.name)}</h3>${stepList({ how: notes.steps[st.id] || [] })}${bells(st, notes.remind[st.id])}${tooShort(st)}`;
  const card = (d) => {
    const times = d.stages.filter(short).length > 1 ? "times" : "time";
    const useLonger = d.stages.some(short) ? `<div class="acts"><button class="btn small" data-act="use-times" data-id="${esc(d.id)}">Use the longer ${times}</button></div>` : "";
    const made = notes.made[d.id] ? `<p class="hint">Amounts for ${notes.made[d.id]}.</p>` : "";
    const keep = notes.kept.has(d.id) ? `<span class="tag">${icon("check")} Added</span>` : `<button class="btn small primary" data-act="keep-notes" data-id="${esc(d.id)}">Add these</button>`;
    return `<li class="card"><b>${esc(d.name)}</b>
    ${d.stages.filter(noted).map(stageNotes).join("")}
    ${useLonger}
    ${made}<div class="acts">${keep}</div></li>`;
  };
  const cards = inOrder(m.dishes).filter((d) => notes.steps && d.stages.some(noted)).map(card).join("");
  openSheet("The cook's notes", `<p class="hint">Short steps for each stage, kept in the meal so they're there with no signal. Nothing's added until you say so.${cards.includes("bells") ? " One with a bell is a new reminder, counted from when you press Start." : ""}</p>
    ${notes.busy ? '<p class="hint thinking" role="status">Claude is writing them. This can take a minute or two for a big meal.</p>' : ""}${notes.error ? `<p class="hint" role="status">${esc(notes.error)}</p>` : ""}
    <ul class="cards">${cards}</ul>`, { actions: cards && notes.kept.size < Object.keys(m.dishes).length ? '<button class="btn primary" data-act="keep-notes">Add them all</button>' : "" });
}
/** Notes have amounts in them, so whether to scale each recipe is asked first. */
function notesFirst() {
  const m = meal(), list = inOrder(m.dishes).filter((d) => recipeFor(d, m.guests).differs);
  if (!list.length) { void writeNotes(); return; }
  const choice = (d) => {
    const { feeds, own } = recipeFor(d, m.guests);
    const scaled = own ? "" : "selected", kept = own ? "selected" : "";
    return `<label>${esc(d.name)}<select data-amounts="${esc(d.id)}"><option value="all" ${scaled}>Enough for ${Number(m.guests)}: scale it</option><option value="own" ${kept}>The recipe's own amounts, for ${feeds}</option></select></label>`;
  };
  openSheet("The cook's notes", `<p>The notes will have amounts in them. How much of each are you making?</p>${list.map(choice).join("")}
    <p class="hint">The recipe and the shopping list use the same amounts.</p>`, { actions: '<button class="btn primary" data-act="write-notes-now">Write the notes</button>' });
}
async function writeNotes() {
  const m = meal();
  const mine = notes = { meal: route.id, busy: true, kept: new Set(), made: Object.fromEntries(Object.values(m.dishes).map((d) => [d.id, madeFor(d, m.guests)])) };
  notesSheet();
  try {
    const { result } = await askClaude("notes", { meal: mealText(meal(), nowMin()) });
    mine.steps = Object.fromEntries(result.notes.map((x) => [x.stage_id, steps(x.steps).slice(0, 5)]));
    mine.needs = Object.fromEntries(result.notes.map((x) => [x.stage_id, { min: x.minutes_needed, why: String(x.why || "").trim().replace(/\.$/, "").slice(0, 160) }]));
    mine.remind = Object.fromEntries(result.notes.map((x) => [x.stage_id, onceFrom(x.reminders)]));
  } catch (e) { mine.error = e.message; }
  mine.busy = false;
  if (notes === mine && route.id === mine.meal && sheet.open && $("#sheet-title")?.textContent === "The cook's notes") notesSheet();
}

/* ---------- settings ---------- */

async function loadSettings() {
  const had = nimblistReady();
  try { settings = await api("settings"); settingsFresh = true; } catch { /* offline: features that need it say so */ }
  localStorage.setItem("dt:settings", JSON.stringify(settings));
  // A sheet opened before the answer came may be missing what Claude adds to it.
  if ($("#describe")) $("#describe").hidden = !aiReady();
  if ($("#find")) showFound($("#find").value);
  if ($("#find") && !had) void loadRecipes();          // it couldn't be known then that there are any
  if (sheet.open && $("#no-key") && aiReady()) chatSheet();
  render();
}

/** Everyone who's been named as a cook, in the default kitchen or a meal on this device. */
const cooksKnown = () => {
  const seen = new Map();
  for (const m of [store.get(KITCHEN), ...store.list().slice(0, 10).map((x) => store.get(x.id))]) {
    for (const n of Object.values(m?.names || {})) {
      if (n?.trim()) seen.set(n.trim().toLowerCase(), n.trim());
    }
  }
  for (const k of Object.keys(settings?.ntfy_people || {})) {
    if (!seen.has(k)) seen.set(k, k[0].toUpperCase() + k.slice(1));
  }
  return [...seen.values()];
};

function settingsView() {
  const s = settings;
  if (!s) return `${bar("Settings")}<main><p class="empty">Settings are kept on the server, which can't be reached right now.</p></main>`;
  const secret = (k, label, hint) => {
    const placeholder = s[k].set ? "Set. Enter a new one to replace it" : "Not set";
    const remove = s[k].source === "app" ? `<button class="btn" data-act="clear-setting" data-id="${k}">Remove</button>` : "";
    return `<label>${label}<input type="password" id="set-${k}" autocomplete="off" placeholder="${placeholder}"></label><p class="hint">${hint}</p>
    <div class="row"><button class="btn primary" data-act="save-setting" data-id="${k}">Save</button>${remove}</div>`;
  };
  const inServer = s.ai_key.source === "server" ? " Currently set in the server's configuration." : "";
  const modelSelect = ([k, label]) => {
    const option = ([v, t]) => `<option value="${esc(v)}" ${v === s[k] ? "selected" : ""}>${esc(t)}</option>`;
    return `<label>${label}<select id="set-${k}" data-setting="${k}">${Object.entries(s.models).map(option).join("")}</select></label>`;
  };
  const testAi = s.ai_key.set ? '<button class="btn" data-act="test-ai">Check the key</button><div id="ai-checked" role="status"></div>' : "";
  const speech = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition ? '<p class="hint">The microphone button on the Cook tab uses this browser\'s own speech service, which may send what you say to its maker to be written down.</p>' : "";
  const person = (n) => {
    const topic = s.ntfy_people?.[n.toLowerCase()];
    const test = topic ? `<button class="btn" data-act="test-person" data-id="${esc(n)}">Send a test</button>` : "";
    const placeholder = (s.ntfy_topic || "dinnertime") + "-" + n.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return `<div class="row"><label class="grow">${esc(n)}'s topic<input data-person="${esc(n)}" value="${esc(topic || "")}" autocapitalize="off" autocomplete="off" placeholder="${esc(placeholder)}"></label>${test}</div>`;
  };
  const savePeople = cooksKnown().length ? '<button class="btn primary" data-act="save-people">Save the cooks\' topics</button>' : "";
  const ntfy = s.ntfy_available ? `<p class="hint">Browsers stop timers when the phone is locked. With an ntfy topic set, the server also sends each alert to the ntfy app while you're cooking. They go through <b>${esc(s.ntfy_server)}</b>, so in the ntfy app, subscribe to the topic on that server.</p>
      <label>ntfy topic<input id="set-ntfy_topic" value="${esc(s.ntfy_topic)}" autocapitalize="off" autocomplete="off" placeholder="dinnertime"></label><div class="row"><button class="btn primary" data-act="save-setting" data-id="ntfy_topic">Save</button><button class="btn" data-act="test-ntfy">Send a test</button></div>
      ${secret("ntfy_token", "ntfy access token", "One that can write to that topic, and to each cook's below.")}
      <h3>A topic for each cook</h3><p class="hint">With one of their own, a cook's phone gets their jobs and not everybody else's. They should follow the shared topic too: it has the oven, the timers and dishing up, and the last call for a job that's been missed.</p>
      ${cooksKnown().map(person).join("") || '<p class="hint">Name the cooks in your kitchen first.</p>'}
      ${savePeople}` : '<p class="hint">No ntfy server is configured (NTFY_URL).</p>';
  const testNimblist = s.nimblist_key.set ? '<button class="btn" data-act="test-nimblist">Check the connection</button>' : "";
  const nimblistHint = "Your recipes on " + esc(s.nimblist_server) + " then show up when you add a dish. There, open API Tokens from the menu and make one. It's kept on this server and never sent back to a browser. Nimblist's tokens can do anything your account can; Dinnertime only reads recipes.";
  const nimblist = s.nimblist_available ? `<h2>Nimblist</h2><div class="card form">${secret("nimblist_key", "Nimblist API token", nimblistHint)}
      ${testNimblist}</div>` : "";
  const claudeOn = s.ai_key.set ? "Claude is turned on for you, on this server's key. What you type there, any photos you add and the meal's details, with its recipes, go to Anthropic." : "Claude isn't turned on for you. Ask whoever runs this server.";
  const claudeCard = who?.admin === false ? `<h2>Claude</h2><div class="card form"><p>${claudeOn}</p>${speech}</div>` : `<h2>Claude</h2><div class="card form">${secret("ai_key", "Anthropic API key", "From console.anthropic.com. It's kept on this server and never sent back to a browser. Used to suggest timings and answer questions about a plan: what you type there, any photos you add and the meal's details, with its recipes, go to Anthropic." + inServer)}
      ${[["ai_model", "Model for planning"], ["ai_live_model", "Model while cooking"]].map(modelSelect).join("")}
      ${testAi}
      ${speech}</div>`;
  return `${bar("Settings")}<main>
    ${who ? accountCard(who) : ""}
    ${who?.admin ? peopleCard(users, who) : ""}
    ${claudeCard}
    <h2>Phone alerts</h2><div class="card form">${ntfy}</div>
    ${nimblist}
    <h2>Backup</h2><div class="card form"><p class="hint">Every meal, your dishes and your kitchen, in one file. Not the keys above. The server also keeps a copy of everything each night for two weeks.</p><button class="btn" data-act="export-all">Save everything as a file</button></div>
    <p class="hint">Dinnertime ${esc(s.version)}. Free software, under the AGPL-3.0: <a href="${SOURCE}" target="_blank" rel="noopener noreferrer">source code</a>.</p></main>`;
}

/* ---------- what the buttons do ---------- */

/** Shows a new plan and what it changes, and uses it only if that's accepted. `ops` are edits that come with it. */
function replanSheet(ops = [], after = null) {
  const now = nowMin(), was = meal().schedule;
  const m = applyOps(meal(), ops);
  const p = plan(m, { now });
  const next = { ...m, schedule: p };
  const mine = { ops: [...ops, { p: ["schedule"], v: p }, ...alertOps(next)], after, meal: next, moved: p.serve !== was.serve ? p.serve : 0 };
  const live = liveStages(m, now);
  const moved = inOrder(m.dishes).flatMap((d) => d.stages.map((st) => ({ d, st, was: was.items[st.id]?.s, is: p.items[st.id].s })))
    .filter((x) => live[x.st.id].state === "waiting" && (x.is > now - 1) && Math.abs(x.is - (x.was ?? 0)) > 1).sort((a, b) => a.is - b.is);
  const late = p.serve - was.serve > 15;
  const keepTime = late ? `<button class="btn small" data-act="ask-about" data-q="Dinner would move from ${clock(was.serve)} to ${clock(p.serve)}. How could I keep the original time?">${icon("spark")} Ask for ways to keep the time</button>` : "";
  const explain = aiReady() && store.online ? `<div class="acts"><button class="btn small" data-act="explain">${icon("spark")} Explain why</button>${keepTime}</div><p id="explained" class="aside" role="status" hidden></p>` : "";
  const movedRow = (x) => `<li><time>${clock(x.is)}</time><span><b>${esc(x.d.name)}</b>: ${esc(x.st.name)}<small>${x.was === undefined ? "new" : "was " + clock(x.was)}</small></span></li>`;
  const verb = moved.length === 1 ? "changes" : "change";
  const changes = moved.length ? `<h3>${plural(moved.length, "time")} ${verb}</h3><ul class="next">${moved.map(movedRow).join("")}</ul>` : "<p>No other times change.</p>";
  openSheet("Adjust the plan", `<p class="lead summary">${esc(replanSummary(m, p, now, was))}</p>
    ${explain}
    ${issuesBox(p, { links: false })}
    ${changes}`,
  { actions: `<button class="btn" data-act="close">${ops.length ? "Don't change it" : "Keep the old times"}</button><button class="btn primary" data-act="accept-plan">Use these times</button>` });
  proposal = mine;
}

async function tellEveryone(serve) {
  const text = `Dinner is now at ${clock(serve)}`;
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied. Paste it into a message"); }
  } catch { /* they changed their mind */ }
}

/** Ask what shows a stage is done before calling it done. Two answers, neither of them a dead end. */
function checkSheet({ d, st }, yes) {
  const c = checkOf(d, st);
  const running = liveStages(meal(), nowMin())[st.id].state === "running";
  checking = { sid: running ? st.id : null, yes };
  const text = c.text ? "<p>" + esc(c.text) + "</p>" : "";
  const reading = running && c.temp ? `<label>If not, what does it say, °C? (optional)<input type="number" inputmode="decimal" id="reading" data-sid="${esc(st.id)}" min="1" max="120"></label><p class="hint" data-more role="status"></p>` : "";
  openSheet(`${d.name}: ${st.name}`, `<p class="lead"><b>${esc(checkAsk(c))}</b></p>${text}${reading}`,
    { actions: `<button class="btn" data-act="not-yet">${notYetText(running ? st.id : null, 10)}</button><button class="btn primary" data-act="is-done">Yes, it's done</button>` });
}
/** What "Not yet" says it'll do. It never makes the time shorter: that's up to the cook. */
const notYetText = (sid, by) => {
  if (!sid) return "Not yet";
  const left = liveStages(meal(), nowMin())[sid].e - nowMin();
  return left >= by - 0.5 ? "Not yet, carry on" : `Not yet, +${by} min`;
};
/** How much longer to give it: by its readings if they can say, otherwise ten minutes. */
function moreTime(sid, t) {
  const f = sid && findStage(meal(), sid), now = nowMin();
  const e = f && t > 0 ? estimate([...readings(meal(), sid), { t, at: now }], checkOf(f.d, f.st)?.temp) : null;
  return e?.by ? Math.min(180, Math.max(5, Math.round(e.by - now))) : 10;
}
let checking = null;           // {sid, yes}: the stage being asked about, and what to do if it's done
/** Run `onPass` once any check on `list` ([{d, st}]) has been passed. */
function checkFirst(list, onPass) {
  const x = list.find(({ d, st }) => checkOf(d, st));
  if (x) checkSheet(x, onPass); else onPass();
}

function resizeSheet(rows) {
  const [same, edited, joints] = [rows.filter((r) => !r.edited && !r.joint), rows.filter((r) => r.edited), rows.filter((r) => r.joint)];
  const row = (r) => `<li class="card"><label class="check"><input type="checkbox" data-resize="${esc(r.d.id)}" ${r.edited || r.joint ? "" : "checked"}><span><b>${esc(r.d.name)}</b><small>${esc(r.text)}</small></span></label></li>`;
  resizing = rows;
  const cards = (list) => '<ul class="cards">' + list.map(row).join("") + "</ul>";
  const sameList = same.length ? "<p>These depend on how many people there are:</p>" + cards(same) : "";
  const jointList = joints.length ? "<h3>A different size of joint</h3><p class=\"hint\">Tick it if that's what you're buying. If you have it already, leave it.</p>" + cards(joints) : "";
  const editedList = edited.length ? "<h3>You've changed these yourself</h3>" + cards(edited) : "";
  openSheet(`Timings for ${plural(Number(meal().guests), "person", "people")}`, `${sameList}
    ${jointList}
    ${editedList}`,
  { actions: '<button class="btn" data-act="close">Leave them</button><button class="btn primary" data-act="resize">Update these</button>' });
}
let resizing = [];

const saveKitchen = (m) => store.commit(KITCHEN, [{ p: [], v: { kind: "kitchen", name: "Your kitchen", dishes: {}, live: null, schedule: null, ...kitchenOf(m) } }]);

function newResource(m, kind, name = "", capacity = 0) {
  const k = KINDS[kind];
  const same = inOrder(m.resources).filter((x) => x.kind === kind).length;
  const r = { id: uid(), name: String(name || (same ? `${k.name} ${same + 1}` : k.name)).slice(0, 40), kind, capacity: capacity || (kind === "oven" ? 1 : k.capacity), order: Date.now() };
  if (k.hot) r.preheat = k.preheat;
  if (kind === "oven") r.fan = true;
  return r;
}

/** Download something made here. A phone's installed app often can't, but it can share a file. */
async function saveFile(name, type, text) {
  const file = new File([text], name, { type });
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); } catch { /* they changed their mind */ } return; }
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const fileName = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "dinner";

async function importFile(file) {
  const got = unbundle(await file.text());
  if (!got || !(got.meals.length + got.dishes.length + (got.kitchen ? 1 : 0))) { toast("That isn't a file from Dinnertime.", { ms: 6000 }); return; }
  const ids = got.meals.map((m) => { const id = uid(); store.commit(id, [{ p: [], v: m }, ...planOps(m)]); return id; });
  if (got.dishes.length) {
    const lib = store.get(LIBDOC), have = new Set(inOrder(lib?.dishes).map((d) => d.name));
    const fresh = got.dishes.filter((d) => !have.has(d.name));          // what's here already is the one that's been kept up
    if (fresh.length) store.commit(LIBDOC, [...(lib ? [] : [{ p: [], v: { kind: "library", dishes: {} }, new: true }]), ...fresh.map((d) => { const id = uid(); return { p: ["dishes", id], v: { ...d, id } }; })]);
  }
  if (got.kitchen && !store.get(KITCHEN)) saveKitchen(got.kitchen);
  toast([got.meals.length ? plural(got.meals.length, "meal") : "", got.dishes.length ? plural(got.dishes.length, "saved dish", "saved dishes") : ""].filter(Boolean).join(" and ") + " imported");
  if (ids.length === 1) location.hash = `#/m/${ids[0]}/dishes`;
}

async function loadDeleted() {
  try { deleted = await api("deleted"); render(); } catch { /* offline: there's nothing to bring back from */ }
}

/** What would help with the compromises: each idea is tried, a few at a time so that the page stays quick. */
async function helpSheet() {
  const m = meal(), id = route.id, now = m.live ? nowMin() : null, was = m.live ? { ...m.schedule } : m.schedule;
  const list = candidates(m, now), found = [];
  const idea = (x, k) => {
    const settles = x.fixes.length ? '<p class="hint">Settles: ' + esc(x.fixes.slice(0, 3).join(" ")) + "</p>" : "";
    return `<li class="card"><b>${esc(x.text)}</b><p class="sub">From ${plural(x.before, "compromise")} to ${x.after || "none"}.</p>${settles}<button class="btn small primary" data-act="use-help" data-id="${k}">Use this</button></li>`;
  };
  const show = (done) => {
    helping = best(found);
    const trying = done ? "" : `<p class="hint thinking" role="status">Trying ${plural(list.length, "idea")}…</p>`;
    let ideas = "";
    if (helping.length) ideas = `<ul class="cards">${helping.map((x, k) => idea(x, k)).join("")}</ul>`;
    else if (done) ideas = "<p>Nothing small that I tried makes it better. Fewer dishes, or a simpler one, would.</p>";
    openSheet("What would help?", `${trying}
      ${ideas}`);
  };
  show(false);
  for (const x of list) {
    await sleep(0);
    if (route.id !== id || !sheet.open || $("#sheet-title")?.textContent !== "What would help?") return;
    const r = tryOne(m, was, x, now);
    if (r) { found.push(r); show(false); }
  }
  show(true);
}
let helping = [];

/** Ask when a joint went into the fridge, for one that nobody ticked off. */
function thawedSheet(d) {
  const eve = new Date(Date.now() - 864e5);
  openSheet(`${d.name}: defrosting`, `<form id="thaw-form" data-dish="${esc(d.id)}"><label>When did it go in the fridge?<input type="datetime-local" name="at" value="${localInput(eve)}" max="${localInput(new Date())}" required></label></form><p class="hint">The plan counts from then. Check there's no ice left inside before it goes in the oven.</p>`,
    { actions: '<button class="btn primary" data-act="thawed-at">Save</button>' });
}

function calendarSheet(m) {
  const cookJobs = ([k, t]) => `<option value="${k}">${esc(t)}'s jobs</option>`;
  const perCook = cookCount(m) > 1 ? cookList(m).map(cookJobs).join("") : "";
  openSheet("Add to a calendar", `<form id="cal-form"><label>What to put in it<select name="jobs"><option value="key">Dinner, the early jobs and the first one of the day</option><option value="all">Every job that needs hands</option>${perCook}</select></label></form>
    <p class="hint">It's a copy: it won't change when the plan does. If it does, add it again. Most calendars replace the old one.</p>`, { actions: '<button class="btn primary" data-act="save-calendar">Get the calendar file</button>' });
}

function pasteSheet() {
  openSheet("Paste a recipe", `<form id="paste-form"><label>Name<input name="name" maxlength="80" autocomplete="off" placeholder="Leek and potato pie"></label><label>The recipe<textarea name="text" rows="10" maxlength="20000" placeholder="Paste the whole page: the ingredients, then the method" required></textarea></label></form>
    <p class="hint">It's read here on your phone, and kept with the dish for while you're cooking.</p>`, { actions: '<button class="btn primary" data-act="read-paste">Read it</button>' });
}

/** Start cooking. Early jobs that nobody ticked off are asked about first: they'd be hours late otherwise. */
function begin(done = [], ops = []) {
  scrollTo(0, 0);
  const m = applyOps(meal(), ops);
  edit([...ops, ...beginOps(m, nowMin(), done)]);
  void keepAwake();
}
const record2last = (m, cooked) => {
  const lib = store.get(LIBDOC);
  const on = dayFmt.format(new Date(m.serveAt)) + " " + new Date(m.serveAt).getFullYear();
  const ran = surprises({ ...m, cooked });
  const ops = inOrder(m.dishes).flatMap((d) => { const x = inOrder(lib?.dishes).find((y) => y.name === d.name); return x && d.stages.some((s) => cooked.stages[s.id]) ? [{ p: ["dishes", x.id, "last"], v: { on, took: ran.filter((y) => y.d === d).map((y) => ({ stage: y.st.name, took: y.took, was: y.was })) } }] : []; });
  if (ops.length) store.commit(LIBDOC, ops);
};
/** The meal's over: keep what happened. `m` has `live` as it was when it stopped. */
function finish(m) {
  const now = nowMin(), cooked = record(m, now), some = Object.keys(cooked.stages).length;
  const back = asTheyAre([["live"], ["paused"], ["cooked"], ["early"], ["schedule"], ["alerts"], ["alertsFor"]]);
  // Leftovers still need putting away once everyone's stopped cooking, if there was a dinner.
  const keep = cooked.served ? alerts(m, now, alertWords(m)).filter((a) => a.keep && a.at > now * 60000) : [];
  const ops = [{ p: ["live"], v: null }, { p: ["paused"], del: true }, { p: ["early"], del: true }, { p: ["cooked"], v: some ? cooked : m.cooked || { stages: {}, target: cooked.target, startedAt: cooked.startedAt, finishedAt: cooked.finishedAt, served: cooked.served } }];
  edit(ops);
  commit([{ p: ["alerts"], v: keep }]);
  if (some) record2last(m, cooked);
  undoable(cooked.served ? "Finished. Well done!" : "Finished", back);
}
function stopSheet() {
  const m = meal(), on = agenda(m, nowMin()).running.length;
  const verb = on === 1 ? "is" : "are";
  const going = on ? plural(on, "thing") + " " + verb + " still going. " : "";
  openSheet("Stop cooking?", `<p>${going}<b>Stop for now</b> keeps everything as it is, so that you can carry on later: tomorrow, if this is the evening before. The alarms stop until you do.</p><p><b>Finish</b> ends it, and shows how it went.</p>`,
    { actions: '<button class="btn" data-act="finish">Finish</button><button class="btn primary" data-act="pause">Stop for now</button>' });
}

function timerSheet() {
  openSheet("Timer", `<form id="timer-form"><label>What for? (optional)<input name="name" maxlength="60" placeholder="Warm the plates" autocomplete="off"></label>
    <div class="row">${[5, 10, 15].map((n) => `<button type="button" class="btn" data-act="start-timer" data-id="${n}">${n} min</button>`).join("")}</div>
    <label>Or this many minutes<input type="number" inputmode="numeric" name="min" min="1" max="1440"></label></form>`, { actions: '<button class="btn primary" data-act="start-timer">Start</button>' });
}

function shiftSheet(m) {
  const by = (n) => `<button class="btn" data-act="shift-by" data-id="${n}">${n > 0 ? "+" : "−"}${Math.abs(n)} min</button>`;
  openSheet("Move dinner", `<p>Serving is set for ${clock(toMin(m.serveAt))}.</p><div class="row">${[-15, 15, 30, 45, 60].map(by).join("")}<button class="btn" data-act="soonest">As soon as possible</button></div>`);
}

const ovenSaid = (res) => { const x = meal().resources[res], t = meal().live.dials[res]?.t; return `${x.name}: ${t ? dial(x, t) + "°C" : "off"}`; };
const saveIfOpen = (id) => $("#set-" + id)?.value.trim();

const actions = {
  close: closeSheet,
  "close-link": closeSheet,
  "new-meal": newMealSheet,
  "edit-meal": () => editMealSheet(meal()),
  "meal-menu": menuSheet,
  import: () => $("#import").click(),        // it's outside what's redrawn, or a file chosen slowly would go to a field that's gone
  "what-helps": helpSheet,
  "use-help": (k) => { const x = helping[k]; closeSheet(); change(x.ops, () => toast("Changed")); },
  "as-written": (id) => {
    const flip = (d) => (d.amounts === "own" ? "all" : "own");
    if (draft?.dish.id === id) { draft.dish.amounts = flip(draft.dish); redrawDish(); } else commit([{ p: ["dishes", id, "amounts"], v: flip(meal().dishes[id]) }]);
  },
  /** The cook's own recipe again, in place of Claude's version of it. The stages are the plan's business, so they stay. */
  "use-original": (id) => {
    const msg = "Your own recipe is back. The stages haven't changed";
    if (draft?.dish.id === id) { draft.dish.recipe = draft.dish.recipe.original; redrawDish(); toast(msg); return; }
    const back = asTheyAre([["dishes", id, "recipe"]]);
    commit([{ p: ["dishes", id, "recipe"], v: meal().dishes[id].recipe.original }]);
    undoable(msg, back);
  },
  "early-done": (sid) => {
    const list = findStage(meal(), sid), markDone = () => {
      // only this phone's ticks: somebody else's may arrive before it's undone
      const at = route.id, ops = earlyOps(meal(), sid, nowMin()), back = asTheyAre(ops.filter((op) => !op.init).map((op) => op.p));
      edit(ops); undoable(`${list.d.name}: ${list.st.name} done`, back, at); };
    checkFirst([list], markDone);
  },
  "early-undo": (sid) => edit(undoEarlyOps(meal(), sid)),
  // The shorter of the times the guidance gives, since that's what there is; the plan would move dinner otherwise.
  "thaw-now": (id) => {
    const m = meal(), x = stillFrozen(m, nowMin()).find((y) => y.d.id === id), stages = x.d.stages.map((s) => (s.thaw ? { ...s, min: x.min } : s));
    const move = stages[stages.findIndex((s) => s.thaw) - 1], ops = [{ p: ["dishes", id, "stages"], v: stages }];
    edit([...ops, ...(x.since ? [] : earlyOps(applyOps(m, ops), move.id, nowMin()))]);
    toast(`In the fridge. It could be ready ${when(x.soonest, nowMin())}: check it for ice`, { ms: 6000 });
  },
  "is-thawed": (id) => thawedSheet(meal().dishes[id]),
  "thawed-at": () => {
    const f = $("#thaw-form");
    if (!f.reportValidity()) return;
    const d = meal().dishes[f.dataset.dish], move = d.stages[d.stages.findIndex((s) => s.thaw) - 1], at = Math.min(nowMin(), toMin(f.at.value));
    closeSheet();
    edit(earlyOps(meal(), move.id, at));
  },
  calendar: () => calendarSheet(meal()),
  "save-calendar": () => { const m = meal(), text = icsFor(m, route.id, nowMin(), $("#cal-form").jobs.value); closeSheet(); void saveFile(`${fileName(m.name)}.ics`, "text/calendar", text); },
  "export-meal": () => { const m = meal(); closeSheet(); void saveFile(`${fileName(m.name)}.json`, "application/json", bundle({ [route.id]: m })); },
  "export-all": async (_, btn) => {
    btn.disabled = true;
    const docs = {};
    try {
      const ids = [...(await api("docs")).map((x) => x.id), LIBDOC, KITCHEN];
      const got = await Promise.all(ids.map((id) => api("docs/" + id)));
      ids.forEach((id, k) => { if (got[k].doc) docs[id] = got[k].doc; });
      await saveFile(`dinnertime-${localInput(new Date()).slice(0, 10)}.json`, "application/json", bundle(docs));
    } catch { toast("The server can't be reached right now."); }
    btn.disabled = false;
  },
  undelete: async (id) => { try { await store.restore(id); deleted = deleted.filter((x) => x.id !== id); toast("It's back"); render(true); } catch (e) { toast(e.message, { ms: 6000 }); } },
  paste: pasteSheet,
  "read-paste": () => {
    const f = $("#paste-form");
    if (!f.reportValidity()) return;
    const { dish, comment } = dishFromRecipe(recipeFromText(f.text.value, f.name.value), meal());
    openDraft(dish, { isNew: true, comment, read: true, was: "" });
  },
  "edit-mine": (id) => { const d = store.get(LIBDOC)?.dishes[id]; if (d) openDraft(structuredClone(d), { mine: id }); },
  "copy-mine": (id) => {
    const d = structuredClone(store.get(LIBDOC).dishes[id]);
    const { last: _, ...x } = { ...d, id: uid(), order: Date.now(), name: `${d.name} (copy)`.slice(0, 80) };
    store.commit(LIBDOC, [{ p: ["dishes", x.id], v: x }]);
    render(true);
  },
  "add-item": () => {
    const el = $("#item-form").item, name = el.value.trim(), m = meal();
    if (!name) { el.focus(); return; }
    const x = { id: uid(), name, order: Date.now() };
    commit(shopOps(m, [{ p: ["shop", "own", x.id], v: x }]));
    render(true);
    $("#item-form").item.focus();
  },
  "del-item": (id) => commit([{ p: ["shop", "own", id], del: true }]),
  "share-list": async () => {
    const m = meal(), text = shoppingText(m);
    try { if (navigator.share) await navigator.share({ title: `${m.name}: shopping`, text }); else { await navigator.clipboard.writeText(text); toast("Copied"); } } catch { /* they changed their mind */ }
  },
  "to-nimblist": nimblistSheet,
  "send-list": async (_, btn) => {
    const f = $("#send-form"), list = f.list.value, name = f.name.value.trim();
    if (!list && !name) { f.name.focus(); return; }
    btn.disabled = true;
    try {
      const got = await api("lists", { method: "POST", body: { list, name, items: nimblistItems(meal()), key: sendKey }, timeout: 45000 });
      const merged = got.merged ? `, and ${got.merged} already there` : "";
      const link = /^https?:\/\//.test(got.url) ? `<p><a href="${esc(got.url)}" target="_blank" rel="noopener noreferrer">Open the list</a></p>` : "";
      openSheet("Sent to Nimblist", `<p class="lead">${plural(got.added, "thing")} added${merged}.</p>${link}`);
    } catch (e) {
      btn.disabled = false;
      // a new list was made before it went wrong: the next try adds to that one
      if (e.data?.list && !list) { f.list.prepend(Object.assign(document.createElement("option"), { value: e.data.list, textContent: name, selected: true })); $("[data-newlist]").hidden = true; }
      toast(e.message, { ms: 6000 });
    }
  },
  "add-diet": () => { const p = { id: uid(), name: "", need: "vegetarian", order: Date.now() }; commit([{ p: ["diets"], v: {}, init: true }, { p: ["diets", p.id], v: p }]); render(true); $(`[data-diet="${p.id}"]`)?.focus(); },
  "del-diet": (id) => { const back = asTheyAre([["diets", id]]); commit([{ p: ["diets", id], del: true }]); undoable("Removed", back); },
  hear: () => { unlockAudio(); setTimeout(chime, 200); localStorage.setItem("dt:heard", "1"); render(true); },
  allow: () => { void Notification.requestPermission().then(() => render(true)); },
  "try-ntfy": async () => {
    const m = meal(), cook = myTopic(m) ? m.names[me()] : "";
    try { await api("settings/test-ntfy", { method: "POST", body: cook ? { who: cook } : {}, timeout: 15000 }); sentTest = true; toast("Sent. Did it arrive?"); render(true); } catch (e) { toast(e.message, { ms: 6000 }); }
  },
  arrived: () => { localStorage.setItem("dt:arrived", "1"); render(true); },
  "test-ai": async (_, btn) => {
    btn.disabled = true;
    $("#ai-checked").innerHTML = '<p class="hint thinking">Asking both models…</p>';
    let html;
    const row = (x) => {
      const result = x.ok ? `works, ${esc(x.seconds)} s` : esc(x.error);
      return `<li>${icon(x.ok ? "check" : "warn")}<span><b>${esc(x.what)}</b>: ${result}</span></li>`;
    };
    try {
      const { results } = await api("settings/test-ai", { method: "POST", body: {}, timeout: 45000 });
      html = `<ul class="next">${results.map(row).join("")}</ul>`;
    } catch (e) { html = `<p class="hint">${esc(e.message)}</p>`; }
    if ($("#ai-checked")) $("#ai-checked").innerHTML = html;
    btn.disabled = false;
  },
  "save-people": async () => {
    const rows = Object.fromEntries($$("[data-person]").map((el) => [el.dataset.person, el.value.trim()]));
    try { settings = await api("settings", { method: "POST", body: { ntfy_people: rows } }); toast("Saved"); render(true); } catch (e) { toast(e.message); }
  },
  "test-person": async (person) => { try { await api("settings/test-ntfy", { method: "POST", body: { who: person }, timeout: 15000 }); toast(`Sent to ${person}'s topic`); } catch (e) { toast(e.message, { ms: 6000 }); } },

  times: timesSheet,
  "started-ago": (sid, btn) => { closeSheet(); edit(adjustOps(meal(), sid, nowMin(), { start: meal().live.stages[sid].s - Number(btn.dataset.v) })); toast(`Started at ${clock(meal().live.stages[sid].s)}, so it's until ${clock(liveStages(meal(), nowMin())[sid].e)}`); },
  "save-times": () => {
    const f = $("#times-form"), sid = f.dataset.sid, m = meal(), v = liveStages(m, nowMin())[sid];
    if (v?.state !== "running") { closeSheet(); return; }
    const moved = (el) => el.value !== el.dataset.was;
    const start = moved(f.start) ? timeNear(f.start.value, v.s) : null, end = moved(f.end) ? timeNear(f.end.value, v.e) : null;
    if (start !== null && start > nowMin()) { toast("It can't have started in the future."); return; }
    if (end !== null && end <= (start ?? v.s)) { toast("That's before it started."); return; }
    let ops = start !== null || end !== null ? adjustOps(m, sid, nowMin(), { start, end }) : [];
    if (f.place) ops = placeOps(m, sid, Number(f.place.value), ops, end);
    const t = Math.round(Number($("#reading")?.value) * 10) / 10;           // typed, and Save pressed instead of "Log it"
    if (t > 0 && t <= 120) ops = [...ops, ...readingOps(m, sid, t, nowMin(), uid())];
    closeSheet();
    if (ops.length) edit(ops);
  },
  "log-reading": (sid) => {
    const t = Math.round(Number($("#reading").value) * 10) / 10;
    if (!(t > 0 && t <= 120)) { $("#reading").focus(); return; }
    edit(readingOps(meal(), sid, t, nowMin(), uid()));
    timesSheet(sid);
  },
  "use-estimate": (sid) => { const m = meal(), e = estimate(readings(m, sid), checkOf(findStage(m, sid).d, findStage(m, sid).st)?.temp); if (e?.by) edit(adjustOps(m, sid, nowMin(), { end: e.by })); },
  "set-oven": ovenSheet,
  "oven-on": (id) => { const x = meal().resources[id], t = NUM($("#oven-form").t.value, 0, 300); if (t < 50) { $("#oven-form").t.focus(); return; } closeSheet(); edit(dialLogOps(meal(), id, t - dial(x, 0), nowMin(), uid())); },
  "oven-off": (id) => { closeSheet(); edit(dialLogOps(meal(), id, null, nowMin(), uid())); },
  "undo-dial": (id) => edit(undoDialOps(meal(), id)),
  "undo-served": () => edit([{ p: ["live", "served"], del: true }]),
  "add-dish": addSheet,
  describe: () => menuDraft(),
  "draft-menu": () => draftMenu($("#menu-text").value),
  "add-picked": () => {
    const picked = menu.result.dishes.filter((_, k) => $(`[data-pick="${k}"]`).checked);
    if (!picked.length) return;
    const list = menuDishes(picked, meal());
    menu = { text: "", busy: false };
    closeSheet();
    change(list.map((d) => ({ p: ["dishes", d.id], v: d })), () => toast(`${plural(list.length, "dish", "dishes")} added`));
  },
  print: () => { closeSheet(); location.hash = `#/m/${route.id}/plan`; setTimeout(() => print(), 150); },

  "create-meal": async () => {
    const f = $("#meal-form");
    if (!f.reportValidity()) return;
    const mine = store.get(KITCHEN);
    const recent = mine ? null : store.list()[0]?.id;
    if (recent && !store.get(recent)) await store.pull(recent);
    const last = recent ? store.get(recent) : null;
    const from = mine || last;
    const id = uid();
    const m = {
      kind: "meal", name: f.name.value.trim(), serveAt: f.serveAt.value, guests: Number(f.guests.value), ...(f.asap.checked ? { asap: Math.floor(nowMin()) } : {}),
      ...(from ? kitchenOf(from) : { cooks: 1, resources: DEFAULT_KITCHEN() }), ...(last?.busy ? { busy: structuredClone(last.busy) } : {}), dishes: {}, schedule: null, live: null, alerts: [],
    };
    if (f.starter.checked) for (const [k, key] of ["turkey", "roasties", "parsnips", "pigs", "stuffing", "sprouts", "carrots", "redcabbage", "gravy", "breadsauce", "cranberry", "xmaspud"].entries()) {
      const d = dishFrom(LIBRARY.find((e) => e.key === key), m);
      d.order = k;
      m.dishes[d.id] = d;
    }
    store.commit(id, [{ p: [], v: m }, ...planOps(m)]);
    closeSheet();
    location.hash = `#/m/${id}/dishes`;
    const words = f.describe?.value.trim();
    if (words) addEventListener("hashchange", () => draftMenu(words), { once: true });      // go() closes any sheet first
  },
  "save-meal": () => {
    const f = $("#meal-form");
    if (!f.reportValidity()) return;
    const guests = Number(f.guests.value);
    const rows = guests === Number(meal().guests) ? [] : resize(meal(), guests);
    const ops = [{ p: ["name"], v: f.name.value.trim() }, { p: ["guests"], v: guests }];
    if (!f.asap?.checked) ops.push({ p: ["serveAt"], v: f.serveAt.value });          // which ends "as soon as possible", if it was that: edit()
    else if (!meal().asap) ops.push({ p: ["asap"], v: Math.floor(nowMin()) });
    closeSheet();
    change(ops, () => { if (rows.length) resizeSheet(rows); });
  },
  resize: () => {
    const rows = resizing.filter((r) => $(`[data-resize="${r.d.id}"]`).checked && meal().dishes[r.d.id]);
    closeSheet();
    // what each was worked out for goes with it, so that the next change starts from there
    const forN = Number(meal().guests);
    if (rows.length) change(rows.flatMap((r) => [{ p: ["dishes", r.d.id, "stages"], v: r.stages }, { p: ["dishes", r.d.id, "forN"], v: forN }, ...(r.kg ? [{ p: ["dishes", r.d.id, "kg"], v: r.kg }] : [])]), () => toast(`${plural(rows.length, "dish", "dishes")} updated`));
  },
  "copy-meal": () => copySheet(meal()),
  "make-copy": () => {
    const f = $("#meal-form");
    if (!f.reportValidity()) return;
    const was = Number(meal().guests), m = structuredClone(meal()), id = uid();
    Object.assign(m, { name: f.name.value.trim(), serveAt: f.serveAt.value, guests: Number(f.guests.value), live: null, alerts: [], alertsFor: null, schedule: null, cooked: null, chat: {}, notes: "", lastTime: m.notes || m.lastTime || "" });
    if (f.asap.checked) m.asap = Math.floor(nowMin()); else delete m.asap;
    for (const k of ["paused", "early", "shop", ...(f.busy?.checked ? [] : ["busy"])]) delete m[k];
    for (const d of Object.values(m.dishes)) if (d.lib) d.forN ??= was;
    const made = f.mine?.checked ? applyOps(m, kitchenOps(m, store.get(KITCHEN))) : m;
    store.commit(id, [{ p: [], v: made }, ...planOps(made)]);
    closeSheet();
    const rows = made.guests === was ? [] : resize({ ...made, guests: was }, made.guests);
    if (rows.length) addEventListener("hashchange", () => resizeSheet(rows), { once: true });      // go() closes any sheet first
    location.hash = `#/m/${id}/dishes`;
  },
  "try-again": () => { door = null; render(true); void findOut(); },
  "set-up": (_, f) => enter("setup", f, { code: f.code.value, name: f.name.value, password: f.password.value }),
  "sign-in": (_, f) => enter("login", f, { name: f.name.value, password: f.password.value }),
  join: (_, f) => enter("join", f, { token: joining.token, name: f.name.value, password: f.password.value }),
  "sign-out": async (_, btn) => {
    await store.flush();
    if (store.queue.length && btn.dataset.id !== "sure") {
      openSheet("Sign out?", `<p>${plural(store.queue.length, "change")} made on this device ${store.queue.length === 1 ? "hasn't" : "haven't"} reached the server yet, and would be lost.</p>`,
        { actions: '<button class="btn" data-act="close">Stay signed in</button><button class="btn danger" data-act="sign-out" data-id="sure">Sign out anyway</button>' });
      return;
    }
    try { await api("logout", { method: "POST", body: {} }); } catch (e) { if (!e.data?.signin) { toast("Couldn't sign out: the server can't be reached."); return; } }
    startAgain();
  },
  "sign-out-others": async () => { try { await api("logout", { method: "POST", body: { others: true } }); toast("Your other devices are signed out"); } catch (e) { toast(e.message); } },
  "new-password": () => openSheet("Change password", `${passwordForm(who.name)}<p class="bad" role="alert" hidden></p>`, { actions: '<button class="btn primary" data-act="save-password">Save</button>' }),
  "save-password": async (_, btn) => {
    const f = $("#password-form"), bad = $(".bad", sheet);
    if (!f.reportValidity()) return;
    btn.disabled = true;
    try {
      await api("me/password", { method: "POST", body: { old: f.old.value, new: f.new.value }, timeout: 20000 });
      closeSheet();
      toast("Password changed");
    } catch (e) { bad.textContent = e.message; bad.hidden = false; btn.disabled = false; }
  },
  "make-feed": async () => {
    try {
      const { key } = await api("me/feed", { method: "POST", body: { on: true } });
      openSheet("Dashboard key", secretBox("The key", key, "It isn't shown again, and any key you had before has stopped working."), { actions: '<button class="btn primary" data-act="pass-on">Copy it</button>' });
      void findOut();
    } catch (e) { toast(e.message); }
  },
  "drop-feed": async () => { try { await api("me/feed", { method: "POST", body: { on: false } }); toast("Turned off"); void findOut(); } catch (e) { toast(e.message); } },
  invite: () => openSheet("Invite somebody", inviteForm(), { actions: '<button class="btn primary" data-act="make-invite">Make the link</button>' }),
  "make-invite": async () => {
    try { const { token } = await api("users", { method: "POST", body: { claude: $("#invite-form").claude.checked } }); linkSheet(token); void loadUsers(); } catch (e) { toast(e.message); }
  },
  "reset-user": async (id) => {
    try { const { token } = await api(`users/${id}/reset`, { method: "POST", body: {} }); linkSheet(token, users.users.find((u) => u.id === id)?.name); void loadUsers(); } catch (e) { toast(e.message); }
  },
  "remove-user": (id) => {
    const name = users.users.find((u) => u.id === id)?.name;
    openSheet(`Remove ${name}?`, `<p>Their meals, dishes, kitchen and settings are deleted, and this can't be undone. A meal they've shared stays with whoever they shared it with first.</p>`,
      { actions: `<button class="btn" data-act="close">Keep them</button><button class="btn danger" data-act="really-remove" data-id="${esc(id)}">Remove</button>` });
  },
  "really-remove": (id) => { closeSheet(); return changeUsers(`users/${id}`, { method: "DELETE" }); },
  "drop-link": (id) => changeUsers(`invites/${id}`, { method: "DELETE" }),
  "pass-on": () => passOn($("#secret").value),
  "share-meal": shareSheet,
  "leave-meal": async () => {
    const id = route.id, { name } = meal(), by = byWhom(id);
    try { await store.flush(); await api(`docs/${id}/shares/${who.id}`, { method: "DELETE" }); store.forget(id); closeSheet(); location.hash = "#/"; toast(`You've left ${name}. ${by} can share it with you again`, { ms: 6000 }); } catch { toast("Couldn't leave it: the server can't be reached."); }
  },
  "delete-meal": async () => {
    const id = route.id, { name } = meal();
    try { await store.remove(id); closeSheet(); location.hash = "#/"; toast(`${name} deleted`, { ms: 8000, action: "Undo", run: () => actions.undelete(id) }); } catch { toast("Couldn't delete it: the server can't be reached."); }
  },

  "add-res": (id) => { const r = newResource(meal(), id); change([{ p: ["resources", r.id], v: r }]); },
  "del-res": (id) => {
    const at = route.id, r = structuredClone(meal().resources[id]);
    change([{ p: ["resources", id], del: true }], () => toast(`${r.name} removed`, { ms: 8000, action: "Undo", run: () => putBack(at, ["resources", id], r) }));
  },
  "set-up-kitchen": async () => {
    await store.pull(KITCHEN);           // another device may have set it up
    if (store.get(KITCHEN)) return;
    const recent = store.list()[0]?.id;
    if (recent && !store.get(recent)) await store.pull(recent);
    saveKitchen(store.get(recent) || { cooks: 1, resources: DEFAULT_KITCHEN() });
  },
  "make-default": () => {
    const old = structuredClone(store.get(KITCHEN));
    saveKitchen(meal());
    toast("New meals will start with this kitchen", old ? { ms: 8000, action: "Undo", run: () => store.commit(KITCHEN, [{ p: [], v: old }]) } : {});
  },
  "use-default": () => {
    const at = route.id, m = structuredClone(meal());
    change(kitchenOps(m, store.get(KITCHEN)), () => toast("Your default kitchen is used here", { ms: 8000, action: "Undo", run: () => {
      if (route.id === at && !meal().live) edit(["resources", "cooks", "names", "dishUp", "breather", "nag", "notBefore"].map((k) => (m[k] === undefined ? { p: [k], del: true } : { p: [k], v: m[k] }))
        .concat(inOrder(m.dishes).filter((d) => meal().dishes[d.id]).map((d) => ({ p: ["dishes", d.id, "stages"], v: d.stages }))));
    } }));
  },
  "add-busy": () => {
    const b = { id: uid(), name: "Busy", from: "10:00", to: "11:00", who: "", order: Date.now() };
    change([{ p: ["busy"], v: {}, init: true }, { p: ["busy", b.id], v: b }]);
  },
  "del-busy": (id) => change([{ p: ["busy", id], del: true }]),

  pick: (id) => {
    const entry = id.startsWith("mine:") ? myDishes().find((d) => "mine:" + d.id === id) : LIBRARY.find((e) => e.key === id);
    openDraft(dishFrom(entry, meal()), { isNew: true });
  },
  "pick-generic": (id) => {
    openDraft({ id: uid(), name: $("#find").value.trim(), order: Date.now(), readyBefore: 0, stages: GENERIC[id]().map((s) => ({ ...s, id: uid(), after: "" })) }, { isNew: true });
  },
  "pick-recipe": async (id, btn) => {
    btn.disabled = true;
    try {
      const { dish, comment } = dishFromRecipe(await api("recipes/" + id, { timeout: 15000 }), meal());
      if ($("#recipes")) openDraft(dish, { isNew: true, comment, read: true, was: "" });
    } catch (e) { btn.disabled = false; toast(e.message, { ms: 6000 }); }
  },
  "all-recipes": () => { recipes.all = true; showRecipes(); },
  "forget-dish": (id) => {
    const d = structuredClone(store.get(LIBDOC).dishes[id]);
    const show = () => { if ($("#find")) showFound($("#find").value); else render(true); };
    store.commit(LIBDOC, [{ p: ["dishes", id], del: true }]);
    show();
    toast(`${d.name} deleted from your dishes`, { ms: 8000, action: "Undo", run: () => { store.commit(LIBDOC, [{ p: ["dishes", id], v: d }]); show(); } });
  },
  "ai-dish": async (_, btn) => {
    const text = $("#ai-dish").value.trim();
    if (!text && !photos.length) return;
    btn.disabled = true;
    $("#ai-status").textContent = "Claude is working out the timings. This can take up to a minute.";
    try {
      const { result: r } = await askClaude("dish", { kitchen: kitchenText(meal()), dish: text, images: photos });
      if (!$("#ai-dish")) return;      // the sheet was closed meanwhile
      photos = [];
      openDraft(dishFromAi(r, meal()), { isNew: true, comment: r.comment, was: "" });
    } catch (e) {
      if ($("#ai-status")) $("#ai-status").textContent = e.message;
      btn.disabled = false;
    }
  },

  "ai-check": async (_, btn) => {
    const text = $("#ai-check").value.trim();
    const mine = draft, m = meal();
    btn.disabled = true;
    $("#check-status").textContent = patience();
    try {
      const now = mealText({ ...m, dishes: { [mine.dish.id]: mine.dish }, schedule: null, live: null, cooked: null }, nowMin(), { full: false });
      const { result: r } = await askClaude("dish", { kitchen: kitchenText(m), dish: [text, recipeText(mine.dish, m.guests)].filter(Boolean).join("\n\n"), current: now, images: photos });
      if (draft !== mine) return;
      let d = dishFromAi(r, m, mine.dish);
      if (m.live && !mine.isNew) {
        const kept = protect(m.dishes[d.id] || mine.dish, d, liveStages(m, nowMin()));
        if (kept.error) throw new Error(`That can't be used while it's cooking. ${kept.error}`);
        d = kept.dish;
      }
      photos = [];
      Object.assign(mine, { dish: d, comment: r.comment, read: false });
      dishSheet();
    } catch (e) {
      if ($("#check-status")) $("#check-status").textContent = e.message;
      btn.disabled = false;
    }
  },

  "edit-dish": (id) => { const d = meal().dishes[id]; if (d) openDraft(structuredClone(d)); },
  "pick-bar": (sid) => { barPicked = barPicked === sid ? "" : sid; render(); },
  resuggest: () => {
    const e = libraryEntry(draft.dish), d = draft.dish;
    if (!draft.mine) d.forN = Number(meal().guests) || 6;
    if (e.kg && !kgOf(d)) d.kg = weightFor(e, d.forN);
    const fresh = stagesFrom(e, meal(), kgOf(d), { n: d.forN || 6, done: d.done, rolled: d.rolled, frozen: d.frozen });
    Object.assign(draft, { changed: [], kept: [] });
    // keep ids where the stages line up, so links from other dishes and timers survive
    fresh.forEach((s, i) => { const old = draft.dish.stages[i]; if (old) { s.id = old.id; s.after = old.after || ""; if (old.name === s.name) for (const f of ["how", "once", "who", "ahead", "aheadAt", "aheadDays"]) if (old[f] !== undefined) s[f] = old[f]; } });
    draft.dish.stages = fresh;
    redrawDish();
    toast("Suggested timings filled in");
  },
  "add-stage": () => { const id = uid(); draft.unfold = id; draft.dish.stages.push({ id, name: "", min: 10, hands: true, uses: "", space: 0, temp: 0, maxWait: 10, after: "" }); redrawDish(); $(`[data-s="${draft.dish.stages.length - 1}"][data-f="name"]`).focus(); },
  "add-once": (i) => { const st = draft.dish.stages[Number(i)]; st.once ||= []; st.once.push({ at: 0, text: "" }); redrawDish(); $(`[data-s="${i}"][data-f="once-at-${st.once.length - 1}"]`).focus(); },
  "del-once": (i, btn) => { draft.dish.stages[Number(i)].once.splice(Number(btn.dataset.v), 1); redrawDish(); },
  "del-stage": (i) => { draft.dish.stages.splice(Number(i), 1); redrawDish(); },
  "move-stage": (i, btn) => { const l = draft.dish.stages; const [s] = l.splice(Number(i), 1); l.splice(Number(i) + Number(btn.dataset.v), 0, s); redrawDish(); },
  "save-dish": () => {
    const d = cleanDish(draft.dish);
    const { isNew, mine } = draft;
    draft = null;
    if (mine) { closeSheet(); saveMine(d, { id: mine }); render(true); return; }
    closeSheet();
    change([{ p: ["dishes", d.id], v: d }], () => toast(isNew ? `${d.name} added` : "Saved"));
  },
  "del-dish": () => {
    const { id } = draft.dish;
    draft = null;
    const at = route.id, d = structuredClone(meal().dishes[id]);
    closeSheet();
    change([{ p: ["dishes", id], del: true }], () => toast(`${d.name} removed`, { ms: 8000, action: "Undo", run: () => putBack(at, ["dishes", id], d) }));
  },
  "save-mine": () => saveMine({ forN: draft.dish.lib ? draft.dish.forN : undefined, ...cleanDish(structuredClone(draft.dish)) }),

  ahead: () => {
    const rows = couldGoAhead(meal()).map(({ d, st }) => `<li class="card"><label class="check"><input type="checkbox" data-ahead="${esc(st.id)}"><span><b>${esc(d.name)}: ${esc(st.name)}</b><small>${esc([span(st.min), st.note].filter(Boolean).join(". "))}</small></span></label></li>`).join("");
    openSheet("Do more the day before", `<p>These keep for a day or more. Tick the ones to do the evening before.</p><ul class="cards">${rows}</ul>`,
      { actions: '<button class="btn primary" data-act="go-ahead">Move them</button>' });
  },
  "go-ahead": () => {
    const ticked = new Set($$("[data-ahead]:checked").map((el) => el.dataset.ahead));
    const ops = inOrder(meal().dishes).filter((d) => d.stages.some((st) => ticked.has(st.id)))
      .map((d) => ({ p: ["dishes", d.id, "stages"], v: d.stages.map((st) => (ticked.has(st.id) ? { ...st, ahead: "eve" } : st)) }));
    closeSheet();
    if (ops.length) change(ops, () => toast(`${plural(ticked.size, "job")} moved to the evening before`));
  },
  "write-notes": notesFirst,
  "write-notes-now": () => {
    const ops = $$("[data-amounts]").filter((el) => meal().dishes[el.dataset.amounts]).map((el) => ({ p: ["dishes", el.dataset.amounts, "amounts"], v: el.value }));
    commit(ops);
    void writeNotes();
  },
  /** Longer times move the plan, so they're used on their own, with what that does to the day. */
  "use-times": (id) => {
    const d = meal().dishes[id], before = meal().schedule, back = asTheyAre([["dishes", id, "stages"]]);
    change([{ p: ["dishes", id, "stages"], v: d.stages.map((st) => (short(st) ? { ...st, min: short(st) } : st)) }], () => {
      const m = meal(), now = m.schedule, first = nextJob(m, nowMin())?.it.s, more = (now?.issues.length || 0) - (before?.issues.length || 0);
      const next = first ? ` The next job is at ${when(first, nowMin())}.` : "";
      const worse = more > 0 ? ` That brings ${plural(more, "more compromise", "more compromises")}: see the plan.` : "";
      if (!m.live) undoable(`${d.name}: times changed.${next}${worse}`, back);
      notesSheet();
    });
  },
  "keep-notes": (id) => {
    const list = inOrder(meal().dishes).filter((d) => (id ? d.id === id : !notes.kept.has(d.id)) && d.stages.some(noted));
    edit(list.flatMap((d) => notesOps(d, notes.steps, notes.made[d.id], notes.remind)));
    for (const d of list) notes.kept.add(d.id);
    if (id) notesSheet(); else { closeSheet(); toast("Notes added"); }
  },

  "gantt-by": (id) => { ganttBy = id; render(); },
  zoom: (id) => { ganttZoom = Math.min(6, Math.max(1, ganttZoom * (id === "in" ? 1.5 : 1 / 1.5))); render(); },

  "start-cooking": () => {
    unlockAudio();
    askToNotify();
    const late = meal().asap ? [] : missed(meal(), nowMin());
    if (!late.length) { begin(); return; }
    const rows = late.map(({ d, st, it }) => `<li class="card"><label class="check"><input type="checkbox" data-missed="${esc(st.id)}" checked><span><b>${esc(d.name)}: ${esc(st.name)}</b><small>${when(it.s, nowMin())}</small></span></label></li>`).join("");
    openSheet("Have these been done?", `<p>They were planned for before now. Untick anything that hasn't been.</p><ul class="cards">${rows}</ul>`,
      { actions: '<button class="btn primary" data-act="begin">Start cooking</button>' });
  },
  begin: () => { const done = $$("[data-missed]:checked").map((el) => el.dataset.missed); closeSheet(); begin(done); },
  resume: () => { unlockAudio(); askToNotify(); scrollTo(0, 0); edit(resumeOps(meal(), nowMin())); void keepAwake(); },
  "start-over": () => { const back = asTheyAre([["live"], ["paused"], ["early"], ["schedule"], ["alerts"], ["alertsFor"]]); begin([], startOverOps(meal())); undoable("Started again", back); },
  "finish-paused": () => finish({ ...meal(), live: meal().paused }),
  "end-cooking": () => {
    const m = meal(), a = agenda(m, nowMin());
    if (a.next.length + a.due.length + a.running.length) stopSheet(); else finish(m);
  },
  pause: () => { const back = asTheyAre([["live"], ["paused"], ["schedule"], ["alerts"], ["alertsFor"]]); closeSheet(); edit(pauseOps(meal(), nowMin())); undoable("Stopped for now", back); },
  finish: () => { closeSheet(); finish(meal()); },
  served: () => { const back = asTheyAre([["live", "served"]]); edit([{ p: ["live", "served"], v: nowMin() }]); undoable("Dinner's served. Enjoy it", back); },
  "save-took": (sid) => {
    const { d, st } = findStage(meal(), sid);
    const mine = myDishes().find((x) => x.name === d.name) || d;
    const { took } = surprises(meal()).find((x) => x.st.id === sid);
    const timed = (x) => {
      if (x.name !== st.name) return x;
      return meal().cooked.stages[sid].alt && x.alt ? { ...x, alt: { ...x.alt, min: took } } : { ...x, min: took };
    };
    saveMine({ ...mine, main: d.main, stages: mine.stages.map(timed) }, { quiet: true });
    toast(`${d.name} saved to your dishes`);
    commit([{ p: ["cooked", "stages", sid, "saved"], v: true }]);
  },
  unlock: () => { unlockAudio(); askToNotify(); setTimeout(chime, 200); },
  speak: () => {
    localStorage.setItem("dt:speak", speaking() ? "0" : "1");
    unlockAudio();
    if (speaking()) say("Alerts will be read out");
    render(true);
  },
  "say-status": () => say(spoken(statusLine(meal(), nowMin()))),
  "i-am": (k) => { localStorage.setItem("dt:me:" + route.id, k); render(true); },
  mute: () => { localStorage.setItem("dt:mute", muted() ? "0" : "1"); if (!muted()) { unlockAudio(); setTimeout(chime, 200); } render(true); },
  start: (sid) => {
    checkFirst(endedBy(meal(), sid, nowMin()), () => {
      edit(startOps(meal(), sid, nowMin(), { cook: me() }));
      const { d, st } = findStage(meal(), sid);
      toast(`${d.name}: ${st.name} started`, { ms: 5000, action: "Earlier?", run: () => timesSheet(sid) });
    });
  },
  done: (sid) => {
    checkFirst([...endedBy(meal(), sid, nowMin()), findStage(meal(), sid)], () => edit(doneOps(meal(), sid, nowMin())));
  },
  "is-done": () => { const { yes } = checking; closeSheet(); yes(); },
  "not-yet": () => {
    const { sid } = checking, t = Math.round(Number($("#reading")?.value) * 10) / 10, m = meal(), now = nowMin();
    const by = moreTime(sid, t);
    closeSheet();
    if (!sid || liveStages(m, now)[sid].auto) return;
    const ops = t > 0 && t <= 120 ? readingOps(m, sid, t, now, uid()) : [];
    // `by` is from now, not from when its time was up
    edit([...ops, ...adjustOps(applyOps(m, ops), sid, now, { end: Math.max(liveStages(m, now)[sid].e, now + by) })]);
  },
  read: (sid) => stepsSheet(sid),
  nudged: (sid, btn) => {
    const m = meal(), key = btn.dataset.v, x = nudgesDue(m, nowMin()).find((y) => y.st.id === sid && y.nudge.key === key);
    if (!x) return;
    const back = asTheyAre([["live", "nudged", sid, key]]);
    edit(nudgeOps(sid, key, nowMin()));
    undoable(`${x.d.name}: ${x.nudge.text}: done`, back);
  },
  undo: (sid) => edit(undoOps(meal(), sid)),
  ext: (sid) => edit(extendOps(meal(), sid, nowMin())),
  dial: (res, btn) => { const id = uid(); edit(dialLogOps(meal(), res, Number(btn.dataset.v), nowMin(), id)); const at = route.id;
    toast(ovenSaid(res), { ms: 8000, action: "Undo", run: () => { if (route.id === at && meal().live?.log?.[id]) edit(undoDialOps(meal(), id)); } }); },
  timer: timerSheet,
  "start-timer": (n) => {
    const f = $("#timer-form");
    const min = Number(n) || NUM(f.min.value, 0, 1440);
    if (!min) { f.min.focus(); return; }
    const name = f.name.value.trim() || `${min} min timer`;
    closeSheet();
    edit(timerOps(meal(), { id: uid(), name, s: nowMin(), min }));
  },
  "del-timer": (id) => { const back = asTheyAre([["live", "timers", id]]), { name } = meal().live.timers[id]; edit([{ p: ["live", "timers", id], del: true }]); undoable(`${name}: done`, back); },
  "ext-timer": (id) => { const x = meal().live.timers[id]; edit([{ p: ["live", "timers", id, "min"], v: x.min + 5 + Math.max(0, nowMin() - x.s - x.min) }]); },
  "more-next": () => { showAllNext = !showAllNext; render(); },
  replan: () => replanSheet(),
  "accept-plan": () => {
    const { ops, after, moved } = proposal;
    commit(ops);
    proposal = null;
    closeSheet();
    after?.();
    if (moved) toast(`Dinner is now at ${clock(moved)}`, { ms: 12000, action: "Tell everyone", run: () => tellEveryone(moved) });
    else if (!after) toast("Plan updated");
  },
  explain: async (_, btn) => {
    const el = $("#explained"), m = proposal.meal;
    btn.disabled = true;
    el.hidden = false;
    el.textContent = patience();
    const show = (t) => { el.textContent = t; };
    try {
      const { result } = await askClaude("plan", { meal: mealText(m, nowMin(), { full: false }), history: [], question: `This plan has just been worked out but not accepted yet. In at most three short sentences: which dish is driving it, and what's a good use of any free time? Don't propose changes. What it changes: ${$(".summary").textContent}` }, show);
      show(result.reply);
    } catch (e) { show(`That didn't work: ${e.message}`); }
  },
  shift: () => shiftSheet(meal()),
  soonest: () => replanSheet(soonestOps(meal(), nowMin())),
  "shift-by": (n) => replanSheet([{ p: ["serveAt"], v: localInput(new Date((toMin(meal().serveAt) + Number(n)) * 60000)) }]),

  "say-what": () => { saidSheet(); if (!$('[data-act="listen"]')) $("#said").focus(); },
  tell: async () => {
    const text = said.text.trim();
    if (!text || said.busy) return;
    const mine = said = { text, busy: true, at: nowMin(), id: route.id };
    saidSheet();
    try {
      const { result } = await askClaude("progress", { meal: mealText(meal(), mine.at, { full: false }), said: text });
      Object.assign(mine, { actions: result.actions, reply: result.reply || "Here's what I understood.", ...readActions(meal(), result.actions, mine.at, uid) });
    } catch (e) { mine.reply = `That didn't work: ${e.message}`; }
    mine.busy = false;
    if (said !== mine || route.id !== mine.id) return;
    if ($("#said")) saidSheet();
    else if (!sheet.open) toast("It's worked out what happened", { ms: 8000, action: "Show", run: () => { if (said === mine) saidSheet(); } });
  },
  listen: (_, btn) => {
    const r = new (globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition)();
    r.lang = "en-GB";
    r.onresult = (e) => {
      if (!$("#said")) return;
      said = { text: e.results[0][0].transcript, busy: false };
      void actions.tell();
    };
    r.onerror = () => toast("I couldn't hear that. Try again, or type it.");
    r.onend = () => btn.classList.remove("on");
    btn.classList.add("on");
    r.start();
  },
  "apply-said": () => {
    // Worked out again: something may have been tapped since. Dinner moves last, and only through its own preview.
    const { list } = readActions(meal(), said.actions, said.at, uid);
    const move = list.reduce((a, x) => a + (x.move || 0), 0);
    const ops = list.flatMap((x) => x.ops || []);
    said = { text: "", busy: false };
    closeSheet();
    if (ops.length) edit(ops);
    if (move) actions["shift-by"](move);
  },
  "forget-said": () => { const some = said.list?.length; said = { text: some ? "" : said.text, busy: false }; if (some) closeSheet(); else saidSheet(); },

  ask: () => chatSheet(),
  "ask-about": (_, btn) => { const q = btn.dataset.q; closeSheet(); chatSheet(q); },
  idea: (_, btn) => sendQuestion(btn.textContent),
  "send-ask": () => sendQuestion($("#ask-text").value),
  "cancel-ask": (qid) => { const job = meal().chat[qid]?.job; if (job) api("ai/jobs/" + job, { method: "DELETE" }).catch(() => {}); },
  "clear-chat": () => commit([{ p: ["chat"], v: {} }]),
  "apply-change": (tid, btn) => {
    const m = meal(), j = Number(btn.dataset.v);
    const changes = structuredClone(m.chat[tid].changes);
    const c = changes[j];
    const { ops, error } = opsFor(m, c);
    if (error) {
      btn.replaceWith(Object.assign(document.createElement("p"), { className: "hint", textContent: error }));
      return;
    }
    c.applied = true;
    const mark = { p: ["chat", tid, "changes"], v: changes };
    if (m.cooked && !m.live && forLater(c)) { saveMine(applyOps(m, ops).dishes[c.dish_id] || ops[0].v); commit([mark]); return; }     // the meal's over: it's for next time
    change([...ops, mark], () => chatSheet());
  },

  "save-setting": async (id) => {
    const v = saveIfOpen(id);
    if (!v && id !== "ntfy_topic") return;
    try { settings = await api("settings", { method: "POST", body: { [id]: v } }); toast("Saved"); render(true); } catch (e) { toast(e.message); }
  },
  "clear-setting": async (id) => { try { settings = await api("settings", { method: "POST", body: { [id]: "" } }); toast("Removed"); render(true); } catch (e) { toast(e.message); } },
  "test-nimblist": async () => { try { toast(`Connected: ${plural((await api("recipes", { timeout: 15000 })).length, "recipe")}`); } catch (e) { toast(e.message, { ms: 6000 }); } },
  "test-ntfy": async () => { try { await api("settings/test-ntfy", { method: "POST", body: {}, timeout: 15000 }); toast("Sent. Check your phone"); } catch (e) { toast(e.message, { ms: 6000 }); } },
};

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]") || nearestBar(e);
  if (!btn || btn.disabled) return;
  $("#tip").hidden = true;
  if (meal()?.live && cookingPage()) { askToNotify(); if (!muted() && audio?.state !== "running") unlockAudio(); }
  else if (audio?.state === "suspended") audio.resume();
  actions[btn.dataset.act]?.(btn.dataset.id, btn);
});
document.addEventListener("input", (e) => {
  if (e.target.id === "find") showFound(e.target.value);
  if (e.target.id === "reading" && $("[data-more]")) {
    const by = moreTime(e.target.dataset.sid, Number(e.target.value)), m = meal(), t = Number(e.target.value);
    $('[data-act="not-yet"]').textContent = notYetText(e.target.dataset.sid, by);
    let more = "";
    if (t) more = by === 10 && !readings(m, e.target.dataset.sid).length ? "It's kept, and with the next one it gives an idea of when." : `Going by the last reading, about ${span(by)} more.`;
    $("[data-more]").textContent = more;
  }
  if (e.target.id === "said") said = { ...said, text: e.target.value };
  if (draft && (e.target.dataset.s || e.target.dataset.d)) readDraft(e.target);
});
document.addEventListener("toggle", (e) => {
  const { how, stage } = e.target.dataset || {};
  if (how) openHow[e.target.open ? "add" : "delete"](how);
  if (stage) openStages[e.target.open ? "add" : "delete"](stage);
}, true);
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.dataset.go) { actions[e.target.dataset.go](null, e.target); return; }
  if (e.target.id === "item-form") { actions["add-item"](); return; }
  if (e.target.id === "times-form" && document.activeElement?.id === "reading") return;
  $("footer .primary", sheet)?.click();
});
/** In the chart, the arrows go from bar to bar: it's one stop on the way through the page, not dozens. */
document.addEventListener("keydown", (e) => {
  const el = e.target.closest?.("button.gb"), way = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!el || !way) return;
  e.preventDefault();
  const all = $$(".gantt button.gb"), to = all[all.indexOf(el) + way];
  if (!to) return;
  el.tabIndex = -1; to.tabIndex = 0;
  to.focus();
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "ask-text" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendQuestion(e.target.value); }
  if (e.target.id === "said" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void actions.tell(); }
});
/** What's been ticked under "Contains", into the draft. "Some" is what only some of the dish has. */
function readContains(el) {
  const d = draft.dish, k = el.dataset.contains, list = (which) => $$(`[data-contains="${which}"]:checked`, sheet).map((x) => x.value);
  if (k === "none") {
    if (el.checked) d.contains = [];
    else delete d.contains;
    delete d.some;
  } else if (k === "some") d.some = list("some");
  else {
    d.contains = list("contains");
    if (d.some) d.some = d.some.filter((x) => d.contains.includes(x));
  }
}
/** What happens once a field has been changed, by the data attribute that says what it's for. Each field has only one of these. */
const whenChanged = {
  photos: async (el) => { await addPhotos([...el.files]); el.value = ""; },
  s: (el) => {
    if (!draft) return;
    if (["uses", "hands", "ahead", "altUses"].includes(el.dataset.f)) redrawDish(); else sumUp(Number(el.dataset.s));
  },
  d: (el) => { if (draft && ["unit", "done", "rolled", "frozen"].includes(el.dataset.d)) redrawDish(); },
  contains: (el) => { if (draft) { readContains(el); redrawDish(); } },
  feeds: (el) => {
    const n = NUM(el.value, 0, 60), id = el.dataset.feeds;
    if (!n) return;
    if (draft?.dish.id === id) { draft.dish.recipe.feeds = n; redrawDish(); } else commit([{ p: ["dishes", id, "recipe", "feeds"], v: n }]);
  },
  import: async (el) => {
    if (el.files[0]) await importFile(el.files[0]);
    el.value = "";
  },
  tick: (el) => { commit(shopOps(meal(), [el.checked ? { p: ["shop", "ticked", el.dataset.tick], v: true } : { p: ["shop", "ticked", el.dataset.tick], del: true }])); render(true); },
  diet: (el) => {
    commit([{ p: ["diets", el.dataset.diet, el.dataset.f], v: el.value.trim() }]);
    if (el.tagName === "SELECT") render(true);
  },
  user: (el) => changeUsers(`users/${el.dataset.user}`, { method: "POST", body: { [el.dataset.f]: el.checked } }),
  share: async (el) => {
    const id = route.id, on = el.checked;
    try {
      await (on ? api(`docs/${id}/shares`, { method: "POST", body: { user: el.dataset.share } }) : api(`docs/${id}/shares/${el.dataset.share}`, { method: "DELETE" }));
      toast(on ? "Shared" : "No longer shared");
    } catch (e) { el.checked = !on; toast(e.message, { ms: 6000 }); }
  },
  remind: (el) => edit([{ p: ["quiet"], v: !el.checked }]),
  res: (el) => {
    const { res, f } = el.dataset;
    let v = Math.max(f === "capacity" ? 0.5 : 0, Number(el.value) || 0);
    if (f === "name") v = el.value.trim() || "Equipment";
    else if (f === "fan") v = !!el.value;
    change([{ p: ["resources", res, f], v }]);
  },
  busy: (el) => { const { busy, f } = el.dataset; change([{ p: ["busy", busy, f], v: f === "name" ? el.value.trim() || "Busy" : el.value }]); },
  cook: (el) => change([{ p: ["names"], v: { ...meal().names, [el.dataset.cook]: el.value.trim() } }]),
  meal: (el) => {
    const f = el.dataset.meal;
    if (f === "notes") commit([{ p: ["notes"], v: el.value.trim() }]);
    else if (f === "notBefore") change([{ p: ["notBefore"], v: el.value }]);
    else change([{ p: [f], v: Math.max(f === "cooks" ? 1 : 0, Math.round(Number(el.value) || 0)) }]);
  },
  setting: async (el) => {
    try { settings = await api("settings", { method: "POST", body: { [el.dataset.setting]: el.value } }); toast("Saved"); } catch (e) { toast(e.message); }
  },
};
document.addEventListener("change", async (e) => {
  const el = e.target;
  leaving = true;
  setTimeout(() => { leaving = false; render(); }, 0);
  if (el.name === "list" && el.form?.id === "send-form") { $("[data-newlist]").hidden = !!el.value; return; }
  if (el.name === "asap") { el.form.serveAt.disabled = el.checked; return; }
  const what = Object.keys(whenChanged).find((k) => el.dataset[k] !== undefined);
  if (what) await whenChanged[what](el);
});
// a render held back while a field had focus happens once it's left
document.addEventListener("focusout", () => setTimeout(render, 0));

document.addEventListener("pointerdown", () => { pressing = true; }, true);
document.addEventListener("click", () => { pressing = false; }, true);          // before the click's own handler
// The click comes after the finger lifts, and on a busy phone some time after: redrawn before then, what was tapped is gone and nothing
// happens. If there's no click at all (a scroll), this lets the page be redrawn again.
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => setTimeout(() => { if (pressing) { pressing = false; render(); } }, 500), true);

/** Most bars in the chart are narrower than a finger, so a tap beside one counts. */
function nearestBar(e) {
  const row = e.target.closest?.(".gantt .gc");
  if (!row) return null;
  const off = (el) => { const b = el.getBoundingClientRect(); return Math.max(b.left - e.clientX, e.clientX - b.right, 0) + Math.max(b.top - e.clientY, e.clientY - b.bottom, 0); };
  const nearest = $$("button.gb", row).map((el) => [off(el), el]).sort((a, b) => a[0] - b[0])[0];
  return nearest && nearest[0] <= 24 ? nearest[1] : null;
}

/* chart tooltips */
function showTip(el) {
  const tip = $("#tip");
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const b = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
  const mid = Math.min(Math.max(b.left, 0) + Math.min(b.width, innerWidth) / 2, innerWidth);
  tip.style.left = Math.min(innerWidth - t.width - 8, Math.max(8, mid - t.width / 2)) + "px";
  tip.style.top = (b.top > t.height + 8 ? b.top - t.height - 6 : b.bottom + 6) + "px";
}
document.addEventListener("pointerover", (e) => { const el = e.target.closest?.("[data-tip]"); if (el && e.pointerType === "mouse") showTip(el); else $("#tip").hidden = true; });
document.addEventListener("focusin", (e) => { if (e.target.dataset?.tip && e.target.matches(":focus-visible")) showTip(e.target); else $("#tip").hidden = true; });

/* ---------- running ---------- */

async function pull() {
  if (document.hidden || stranger()) return;
  if (route.view === "home") { await store.pullList(); await store.stockUp(); }
  else if (route.id) await store.pull(route.id);
  const cooking = localStorage.getItem("dt:cooking");
  if (cooking && cooking !== route.id) await store.pull(cooking);      // so that it still rings from here
}
function go() {
  const was = route;
  route = parseRoute();
  showAllNext = false;
  if (was.id !== route.id) barPicked = "";
  if (sheet.open) closeSheet();
  if (was.id !== route.id) { said = { text: "", busy: false }; menu = { text: "", busy: false }; }
  if (route.id) reconcile(route.id);
  render(true);
  if (route.view === "join") void openLink(route.token);
  if (route.view === "signin") void findOut();
  if (stranger()) return;
  if (was.view !== route.view || was.id !== route.id) { scrollTo(0, 0); void pull(); } else if (route.tab === "display" || route.tab === "shopping") scrollTo(0, 0);
  fetchFor(was);
  if (route.tab === "cook" && was.tab !== "cook") void checkPhone();
  void keepAwake();
}
/** Fetch what the page now shown needs, having come from `was`. */
function fetchFor(was) {
  if (route.view === "settings" || !settingsFresh) void loadSettings();
  if (route.view === "settings") void loadUsers();
  if (route.view === "meal" && was.id !== route.id) void store.pull(LIBDOC);
  if (route.view === "home" || route.view === "mine" || route.view === "settings" || (route.view === "meal" && was.id !== route.id)) void store.pull(KITCHEN);
  if (route.view === "home" || route.view === "mine") void store.pull(LIBDOC);
  if (route.view === "home") void loadDeleted();
}

let beats = 0;
setInterval(() => {
  tick();
  void ring();
  const m = meal();
  if (m?.asap && beats % 10 === 0 && !document.hidden) keepUp(m);
  if (m?.live && cookingPage()) {
    const lock = $("#unlock");
    if (lock) lock.hidden = muted() || audio?.state === "running";
    if (!sheet.open) render();          // moves things between "next" and "do now"; does nothing if nothing changed
  } else if (m?.live && route.tab === "plan" && !sheet.open) render();          // a reminder has rung
  if (++beats % 4 === 0) void pull();
  if (beats % 30 === 0) void keepAwake();
}, 1000);
addEventListener("hashchange", go);
addEventListener("online", pull);
addEventListener("resize", () => { if (route.tab === "plan") render(); });
document.addEventListener("visibilitychange", () => { void pull(); void keepAwake(); });
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", (e) => { if (/^#\/m\/[A-Za-z0-9_-]+\/cook$/.test(e.data?.to)) location.hash = e.data.to; });     // a notification was tapped
}
navigator.storage?.persist?.().catch(() => {});              // so that a phone doesn't clear a plan made last week
// another tab has signed in or out: this one's copy may be somebody else's now
addEventListener("storage", (e) => { if (e.key === "dt:who" && signedInAs()?.id !== who?.id) location.reload(); });
go();
void findOut();
