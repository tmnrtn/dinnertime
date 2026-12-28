/* Signing in, accounts and sharing, as HTML. What the buttons do is in app.js. */
import { esc, plural } from "./words.js";

export const SOURCE = "https://github.com/tmnrtn/dinnertime";
const MIN_PASSWORD = 10;

const field = (label, attrs, value = "") => `<label>${label}<input ${attrs} value="${esc(value)}" required></label>`;
const nameField = (value = "", more = "") => field("Your name", `name="name" autocomplete="username" autocapitalize="words" maxlength="40" ${more}`, value);
const newPassword = (label = "Password", name = "password") => field(label, 'type="password" name="' + name + '" autocomplete="new-password" minlength="' + MIN_PASSWORD + '" maxlength="200"') + `
  <p class="hint">At least ${MIN_PASSWORD} characters. A few words you'll remember is fine.</p>`;
const form = (go, fields, button) => `<form class="card form door" data-go="${go}">${fields}<p class="bad" role="alert" hidden></p><button class="btn primary wide">${button}</button></form>`;

const setupFields = () => `${field("Setup code", 'name="code" autocomplete="off" autocapitalize="off" spellcheck="false"')}
    <p class="hint">It's in the server's log: <code>docker compose logs dinnertime</code></p>${nameField()}${newPassword()}`;
/** The first page of a server nobody has set up. */
export const setupForm = () => `<h2>Set up Dinnertime</h2><p>There are no accounts here yet. The first one is the admin, who invites everybody else. Anything planned here before there were accounts becomes theirs.</p>
  ${form("set-up", setupFields(), "Create the account")}`;

export const signInForm = (name = "") => `<h2>Sign in</h2>
  ${form("sign-in", nameField(name) + field("Password", 'type="password" name="password" autocomplete="current-password" maxlength="200"'), "Sign in")}
  <p class="hint">Forgotten your password, or new here? Ask whoever runs this server for a link.</p>`;

/** What an invitation opens, or a link to choose a new password (`name` is whose). */
export const joinForm = (name) => (name
  ? `<h2>Choose a new password</h2><p>This signs you out on your other devices.</p>${form("join", nameField(name, "readonly") + newPassword("New password"), "Save and sign in")}`
  : `<h2>You're invited</h2><p>Choose a name and a password. Others here see your name, to share meals with you.</p>${form("join", nameField() + newPassword(), "Create your account")}`);

export const passwordForm = (name) => `<form id="password-form"><input class="vh" name="name" autocomplete="username" value="${esc(name)}" readonly tabindex="-1" aria-hidden="true">
  ${field("Your password now", 'type="password" name="old" autocomplete="current-password" maxlength="200"')}${newPassword("New password", "new")}</form>
  <p class="hint">Your other devices are signed out.</p>`;

/** Settings: who's signed in here. */
export const accountCard = (who) => `<h2>Your account</h2><div class="card form"><p>Signed in as <b>${esc(who.name)}</b>${who.admin ? ", an admin" : ""}.</p>
  <div class="menu"><button class="btn" data-act="new-password">Change password</button><button class="btn" data-act="sign-out-others">Sign out my other devices</button><button class="btn" data-act="sign-out">Sign out</button></div>
  <h3>For a dashboard</h3><p class="hint">A key lets something like Home Assistant read what's cooking, from <code>/api/now</code>, and nothing else. It's sent as <code>Authorization: Bearer</code> and the key.</p>
  <div class="menu"><button class="btn" data-act="make-feed">${who.feed ? "Make a new key" : "Make a key"}</button>${who.feed ? '<button class="btn" data-act="drop-feed">Turn it off</button>' : ""}</div></div>`;

/** How long a link has left. */
const lasts = (expires, now) => { const h = Math.max(1, Math.round((expires - now / 1000) / 3600)); return h < 48 ? plural(h, "hour") : plural(Math.round(h / 24), "day"); };

/** Settings, for an admin: everybody with an account. `list` is null until the server has answered. */
export function peopleCard(list, who, now = Date.now()) {
  if (!list) return '<h2>People</h2><div class="card"><p class="hint" role="status">Getting the accounts…</p></div>';
  const person = (u) => {
    const id = esc(u.id), name = esc(u.name);
    if (u.id === who.id) return `<li class="card"><b>${name}</b><p class="sub">You, an admin</p></li>`;
    const tick = (k, label) => `<label class="check"><input type="checkbox" data-user="${id}" data-f="${k}" ${u[k] ? "checked" : ""} ${k === "claude" && u.admin ? "disabled" : ""}><span>${label}<span class="vh">: ${name}</span></span></label>`;
    return `<li class="card"><b>${name}</b>${tick("claude", "Can use Claude, on this server's key")}${tick("admin", "Admin: can change the server's settings and accounts")}
      <div class="menu"><button class="btn small" data-act="reset-user" data-id="${id}">New password link<span class="vh"> for ${name}</span></button><button class="btn small danger" data-act="remove-user" data-id="${id}">Remove<span class="vh"> ${name}</span></button></div></li>`;
  };
  const link = (x) => `<li><span><b>${x.name ? "New password for " + esc(x.name) : "Invitation"}</b><small>Not used yet. Works for ${lasts(x.expires, now)}</small></span><button class="btn small" data-act="drop-link" data-id="${esc(x.id)}">Cancel<span class="vh"> this link</span></button></li>`;
  const links = list.links.length ? `<ul class="next">${list.links.map(link).join("")}</ul>` : "";
  return `<h2>People</h2><ul class="cards people">${list.users.map(person).join("")}</ul>${links}<button class="btn wide" data-act="invite">Invite somebody</button>`;
}

export const inviteForm = () => `<form id="invite-form"><p>This makes a link for one person, that works once, for a week. Send it however you like.</p>
  <label class="check"><input type="checkbox" name="claude"> Let them use Claude, on this server's key</label></form>`;

/** A link or a key that's only shown once. */
export const secretBox = (label, value, hint) => `<label>${label}<input id="secret" readonly value="${esc(value)}"></label><p class="hint">${hint}</p>`;

/** Who's in a meal: something to change for its owner, and to read for a guest. */
export function shareBody({ owner, with: guests }, everybody, who) {
  if (owner.id !== who.id) {
    const rest = guests.filter((g) => g.id !== who.id).map((g) => esc(g.name));
    const also = rest.length ? ", also shared with " + rest.join(", ") : "";
    return `<p>This is <b>${esc(owner.name)}</b>'s meal${also}. You can change anything in it, and only ${esc(owner.name)} can delete it or share it.</p>`;
  }
  if (!everybody.length) return `<p>Nobody else has an account here yet.</p>${who.admin ? '<p><a href="#/settings" data-act="close-link">Invite somebody in Settings</a></p>' : '<p class="hint">Ask whoever runs this server to invite them.</p>'}`;
  const has = new Set(guests.map((g) => g.id));
  const row = (p) => `<li class="card"><label class="check"><input type="checkbox" data-share="${esc(p.id)}" ${has.has(p.id) ? "checked" : ""}><span>${esc(p.name)}</span></label></li>`;
  return `<p>Whoever you tick sees this meal on their own devices, can change anything in it, and gets its alerts if they've set up a topic of their own. Only you can delete it.</p><ul class="cards">${everybody.map(row).join("")}</ul>`;
}
