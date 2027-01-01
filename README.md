# Dinnertime

[![CI](https://github.com/tmnrtn/dinnertime/actions/workflows/ci.yml/badge.svg)](https://github.com/tmnrtn/dinnertime/actions/workflows/ci.yml)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-1d6b48)](LICENSE)

Plan a big meal so everything is ready together, then be talked through cooking it. A self-hosted web app for phones and desktops
(installable, works offline) with a small server that keeps every device in step. Everybody has an account and their own meals, and can
share one to cook it together. Built for Christmas dinner 2026.

<p align="center">
  <img src="docs/plan.png" width="260" alt="The Plan tab on a phone: a chart of each dish's stages, working back from serving at 14:00">
  <img src="docs/cook.png" width="260" alt="The Cook tab on a phone: what to do now, what's running, and what's next">
  <img src="docs/dishes.png" width="260" alt="The Dishes tab on a phone: a turkey, roast potatoes and the rest, with when each is ready">
</p>

## Installing it

You need [Docker](https://docs.docker.com/get-docker/) with Compose. It runs on a PC, a NAS or a Raspberry Pi.

```bash
git clone https://github.com/tmnrtn/dinnertime.git && cd dinnertime
cp .env.example .env            # and edit it, to open it from anywhere but this machine
docker compose up -d --build
docker compose logs dinnertime  # has the setup code
```

Open http://localhost:8102 and make the first account with the setup code. It's the admin.

**From other devices**, set `APP_URL` in `.env` to the address people will use, or add the server's address to `ALLOWED_HOSTS`: it answers only to
names it knows (421 otherwise), so that a web page can't reach it by pointing its own name at your server.

**Putting it online:** put it behind a reverse proxy with HTTPS, such as Caddy, and set `APP_URL=https://dinner.example.com`. HTTPS is worth having
at home too: without it browsers won't install the app, work offline, keep the screen on or show notifications, and passwords cross your network
as they are. With Caddy it's two lines:

```
dinner.example.com {
    reverse_proxy localhost:8102
}
```

Another proxy should pass on `Host` and `X-Forwarded-Proto`, and wait at least 30 seconds for an answer.

**Updating:** `git pull && docker compose up -d --build`. The database is brought up to date by itself. A version from before there were accounts
asks for the setup code once, and the account you make then gets every meal, dish and setting that was there. Until that's done,
no phone alerts are sent, so don't update in the middle of cooking.

## Accounts and sharing

- **Inviting somebody:** Settings → People → Invite somebody makes a link that works once, for a week. There's no open registration.
- **Meals belong to whoever made them,** with their own kitchen, dishes, ntfy topic and Nimblist token. Nobody else sees them, admins included, in the app.
- **Sharing a meal:** its menu (⋯) → Share with somebody here. They can change anything in it, tick things off and cook from it, and get its
  alerts on their own topic. Only its owner can delete it or share it, and a guest can leave.
- **Claude** uses the server's one API key, which costs its owner money, so it's off for each person until an admin turns it on.
- **A forgotten password:** an admin makes a link for a new one, in Settings → People. If it's the admin's:
  `docker compose exec dinnertime python app.py reset <name>`.
- **On a phone,** you stay signed in for 90 days after last using it. If that runs out while you're cooking, nothing stops: the phone says so,
  keeps your changes, and sends them once you've signed in. Signing out clears the device.
- **Removing somebody** deletes what was only theirs. A meal they'd shared goes to the person they shared it with first.

## Using it

A meal has a serving time, or is "As soon as possible": that's the soonest everything could be ready if you started now, and it moves with
the clock until you press Start cooking. While cooking, it's under Move dinner too.

1. **Dishes:** add what you're cooking. About 75 common dishes and jobs come with suggested stages and timings, scaled to the
   number of people and the joint's weight, which follow each other as you change them. Beef and lamb can be done as you like
   them, and a frozen turkey gets its days in the fridge. With [Nimblist](https://nimblist.app) connected, your recipes there are in the
   same list: one becomes a dish with stages read from its method, and stays with the dish to read while cooking, with no
   signal, its amounts scaled to the people at the meal. A recipe pasted in is read the same way, on the phone. Everything is editable.
   "Save to your dishes" keeps your version, and "Your dishes" on the home page is where to look after them. A stage can
   be done ahead (the evening before, in the morning, or at a set time), given to one cook, or have a check, such as a
   core temperature, that's asked before it's called done. Each stage shows its name and minutes; the line under them
   says what it needs and opens the rest. It can have a second choice of equipment (oven *or* air fryer), used if it makes a better plan.
   Say who can't eat what, and gaps are pointed out: it goes by what dishes are marked as containing, and never says anything is safe.
   The **shopping list** adds it all up, and can be sent to Nimblist.
2. **Kitchen:** oven shelves, hob rings, other kit, who's cooking, minutes to dish up, and times when nobody's free. "Your kitchen" on
   the home page is the default that new meals start with; any meal's kitchen can be made the default, or swapped for it.
   With no default, it's copied from the latest meal.
3. **Plan:** a timeline by dish or by equipment (tap a bar to see what it is), a printable run sheet, and any
   compromises the plan had to make. "Instructions" on a job, here or under what's next on the Cook tab, opens its notes, steps and recipe without
   starting it. "What would help?" tries small changes and shows those that work. Jobs for before the day are
   ticked off here, or on the Cook tab, without starting to cook, and with ntfy you're reminded of them. While cooking, reminders that
   have rung are at the top until they're done. The plan can go in a calendar.
4. **Cook:** the serving time and countdown, always in view (green on time, rust when behind), then what to do now, where
   things are in a sentence, running timers, what's next. Timer, Tell it, Ask Claude and Move dinner stay at the bottom of
   the screen. Sounds, vibration and (if turned
   on) spoken alerts while the page is open, and ntfy alerts for when the phone is locked, with buttons to say it's started or needs
   longer. A stage can also ring partway through, once or every so often (turn it, foil off), and that stays under "Do now", here, on the
   Plan tab and on the kitchen display, until it's marked done or the stage is; what's in a note or a step is only text, so
   Claude suggests those along with the cook's notes, and points out stages too short for everything in them. A missed step is chased twice. Times, ovens and where something is can all be put right, and what the thermometer says is kept
   and gives an idea of when a roast will be done. "Kitchen display" is the same thing for a tablet across the room. Stop for now, and
   everything's as you left it when you carry on. Before the day, "Is this phone ready?" says what's missing on this one.
   If you fall behind it offers new times, and changes nothing until you accept. With more than one cook, each phone can
   say whose it is: it puts their jobs first and only rings for those and for what's nobody's in particular.
5. **Afterwards:** what really happened against the plan, stages that ran over (one tap saves the longer time to your
   dishes), and notes that come along when the meal is copied, which moves it to the next date. A deleted meal can be brought back
   for 30 days, and any meal, or everything, can be saved as a file and imported again (all but the conversations with Claude).

**Suggested timings are starting points.** Turkey (and how long it takes to defrost), chicken, goose and duck follow the Food Standards Agency; beef, lamb,
pork and gammon follow AHDB (Simply Beef and Lamb, Love Pork). The figures and their sources are at the top of
`site/library.js`. The packet wins, and a thermometer beats both.

**Temperatures are fan °C** everywhere. An oven marked "conventional" has 20°C added wherever a dial setting is shown.

## How it works

| File | What it does |
|---|---|
| `site/planner.js` | The scheduler. Pure functions, no DOM |
| `site/library.js` | Suggested dishes and search |
| `site/store.js` | Documents, the offline queue, and syncing |
| `site/cooking.js` | What's due, the edit behind each cooking button, what Claude may change once food is on, and the record kept afterwards |
| `site/words.js` | The meal in words: for the page, alerts, speech and Claude |
| `site/suggest.js` | Turning library entries, recipes (Nimblist's or pasted) and Claude's answers into dishes, what changes with a joint's weight, and meals as files |
| `site/shopping.js` | A recipe's amounts for more people, and the shopping list |
| `site/diets.js` | Who can't eat what |
| `site/remedies.js` | Small changes tried against the plan, to see what would settle a compromise |
| `site/calendar.js` | The plan as an `.ics` file |
| `site/account.js` | Signing in, accounts and sharing |
| `site/app.js`, `style.css`, `sw.js` | The page and offline support. No build step, no third-party code |
| `app.py` | Static files, the document store (SQLite) and its nightly copies, settings, ntfy alerts and their buttons, Nimblist's recipes and lists. Standard library only |
| `accounts.py` | Passwords, sessions, invitations and who a meal is shared with. Standard library only |
| `ai.py` | Claude, through the official `anthropic` package |

**Scheduling.** A dish is a chain of stages. Each stage may need equipment (space, and a temperature for ovens), may
need a cook, and has a `maxWait`: how long its result can sit. The scheduler works back from the serving time, putting
each stage as late as it fits, and tries a few hundred orders of dishes to find the one with the least waiting beyond
what's allowed. Rules it never breaks:

- no more on a shelf, ring or cook than there is;
- dishes share an oven only if their temperatures are within their tolerances (±10°C each by default), otherwise
  there's a 10 min gap for it to change (one dish that's turned up or down stays in);
- "can't start until" links, such as gravy after the turkey;
- one job at a time for each cook, and only jobs they're allowed;
- food for the table is finished before dishing up starts (10 min by default), except what goes straight to it, such as Yorkshires;
- when nothing may start in the past, nothing goes into an oven that hasn't had time to heat up.

It works round busy times, and does jobs ahead when asked, if it can without moving dinner. A *compromise* is anything it
couldn't do as asked: a stage left waiting longer than its `maxWait`, a job in a busy time, one that missed the evening
before. Time spent dishing up isn't counted as waiting. The same meal always gives the same plan. The first value in `stampOf()` is the
version of these rules: raise it when they change, and plans made by the old ones are worked out again.

**While cooking,** what's done or running is fixed and nothing can start in the past. If the rest doesn't fit, dinner
moves by as little as the search can find. That includes something already cooking that will finish too late. Dishes due
before the meal slip first; puddings slip on their own. Resting and cooling start and finish by themselves. Any edit
that would move the plan is shown first, with what it changes.

**As soon as possible** is kept as the minute it was worked out from (`asap`), with the serving time that came of it (`soonest()`), so that every device
has the same plan. A page that's open works it out again when it's more than 5 minutes out of date, and starting to cook does it a last time and
gives the meal that time for good.

**Before cooking,** jobs ticked off early are kept in `early`, and a meal that's been stopped for now in `paused`. Both are fixed in the
plan, whatever the time is. Reminders for a planned meal are alerts marked `plan`, which the server sends only while it isn't being cooked.

**Buttons on a notification** do what the page worked out in advance (`withActs()`): the ops, which alerts stop and which start. The
server fills in the time, does it once, and leaves the plan alone; the next page to open works the alerts out again. Meat can't be called
done from one. `GET /api/now` is what you're cooking,
for a dashboard or a speaker, with a key from Settings (`Authorization: Bearer <key>`): also only from what the page wrote.

**Syncing.** Edits are path-level "set" operations, applied locally, queued in `localStorage`, and sent when the server
answers. Two people can tap different things at once, and a phone that was offline catches up. For the same field, the
last write wins. Marks keep an offline phone from doing harm: `init` creates something only if it isn't there (the first tick on a
list), and `idle` is planning, ignored once the meal is being cooked. A third, `soon`, is for "as soon as possible", ignored once somebody has chosen a time. A schedule carries a stamp of what it was worked out from (`stampOf()`), so a device that receives a
merged meal can tell the plan is out of date: it re-plans, or while cooking says so and leaves the times alone. An answer
that was overtaken by an edit is ignored, and a document is only started (`new`) if there isn't one. Meals that are coming up are
downloaded from the home page, so that they're there offline before they've been opened. When a phone's storage is full, old meals go first.

The page says who it thinks is signed in with each request, and the server refuses it if that's somebody else, so edits made offline are never
sent as another person's. When somebody new signs in on a device, what was on it is cleared.

**Claude** (optional) suggests a dish's timings from words or photos, drafts a menu, answers questions (with a photo, if that helps) and proposes
changes, writes the cook's notes, and turns "turkey's in, potatoes are peeled" into the same edits as the buttons. A
request is a job the page waits on, with the reply shown as it's written. While cooking a quicker model answers, with
less time to do it in. The conversation is kept in the meal, so it survives a reload and every device sees it; photos sent with a question aren't kept.

A question goes with the whole meal: the plan, the shopping list, and every dish's recipe with its amounts for the people at the meal (`mealText()`).
So it can be asked what a recipe says, whether the stages match it, or what's been left off the list. A recipe that's given to Claude to
time is kept with the dish, and a dish it comes up with has a short one of its own, marked as Claude's, so that it's there to cook from and to shop for.
If it changes a recipe (no butter, or somebody can't have dairy), the shopping list follows, and the cook's own is kept inside the new one to go
back to. A change to a recipe alone leaves the stages, and so the plan, as they are.

Whether to scale a recipe is the cook's decision, a dish at a time (`amounts` on the dish: one pie among six dishes may be plenty). The recipe, the shopping
list and Claude all go by it (`recipeFor()`), it's asked before the cook's notes are written, and Claude asks if it hasn't been settled. Notes keep the
number their amounts are for (`notesFor`), and say so if the dish is then made for another.
"Tell it" and "Explain why" are sent without the recipes, to be quick.

## Settings

Set in the app, or as environment variables in `.env`. A value set in the app wins. The Claude ones are the server's, for an admin to change. The rest
are each user's own, and as environment variables they're only for the first account.

| | Variable | |
|---|---|---|
| Claude API key | `ANTHROPIC_API_KEY` | Optional. What's typed, photos, and the meal's details with its recipes go to Anthropic. Suggestions apply only when accepted |
| Claude model for planning | `DINNERTIME_MODEL` | Opus 5.5 by default |
| Claude model while cooking | `DINNERTIME_LIVE_MODEL` | Haiku 5.5 by default |
| Nimblist API token | `NIMBLIST_KEY` | Optional. Through the server, recipes are read, and things are added to a shopping list you pick when you press the button. Nothing else there is changed. A token isn't limited to that, so treat it like a password. The site is `NIMBLIST_URL` in `.env` (a self-hosted Nimblist works too), not settable in the app, for the same reason as ntfy's |
| ntfy topic, token | `NTFY_TOPIC`, `NTFY_TOKEN` | Optional. On a public server anyone who knows a topic can read it, so choose one that can't be guessed. The token needs write access to that topic only. The server address is `NTFY_URL` in `.env`: any ntfy server, including a self-hosted one. It's not settable in the app, so the token can't be sent elsewhere. `NTFY_PUBLIC_URL` is the address to give a phone, if that's different |
| A topic for each cook | `NTFY_PEOPLE` | Optional, `{"sam": "dinnertime-sam"}`. Their own jobs go there; everything else, and the last call for a missed job, to the shared one. The token has to be able to write to these too |

Only in `.env`: `APP_URL`, `ALLOWED_HOSTS`, `NTFY_URL`, `NTFY_PUBLIC_URL`, `NIMBLIST_URL`, `HOST_PORT`, `TZ`, and `SETUP_CODE` to choose the first
account's code yourself.

Secrets are write-only: the API reports only whether they're set. They're in the database (mode 600) or `.env`. [SECURITY.md](SECURITY.md) says what the
app protects against and what it doesn't, and how to report a problem.

**Backups:** each night the database is copied to `backups/` in the data volume (14 kept, mode 600: the keys are in them). To go back to one:

```bash
docker compose stop
docker compose run --rm dinnertime sh -c 'ls /data/backups'
docker compose run --rm dinnertime sh -c 'cp /data/backups/dinnertime-20261225.db /data/dinnertime.db'
docker compose up -d
```

They're on the same disk, so copy them somewhere else too. "Save everything as a file" in Settings is each person's own copy.

The container runs as user 10001 with a read-only filesystem. To keep the data in a folder of your own rather than a volume, put this in
`docker-compose.override.yml`, and give the folder to that user (`chown 10001:10001 data`):

```yaml
services:
  dinnertime:
    volumes: ["./data:/data"]
```

## Developing

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest ruff
DINNERTIME_DB=/tmp/dt/d.db PORT=8199 SETUP_CODE=dev .venv/bin/python app.py    # http://localhost:8199
.venv/bin/ruff check . && .venv/bin/python -m pytest -q         # server
node --test tests/*.test.js                                     # everything in site/ that isn't the page itself
cd tests/e2e && npm ci && PYTHON=../../.venv/bin/python npx playwright test    # browser: Chromium, and WebKit as an iPhone
```

`PW_CHROMIUM_PATH` can point at a Chromium you have already. `--project=chromium` skips WebKit, which needs `npx playwright install webkit` once (that also
deletes cached browsers no installed Playwright uses). No test calls the real Claude, ntfy or Nimblist: `tests/e2e/claude.js` stands in.
`scripts/check-claude.py` does call the real Claude, with one of everything the app asks. Run it by hand (it costs a little) before a big
meal, or after changing a model. "Check the key" in Settings is the short version.

A new file in `site/` that the app needs must also go in `FILES` in `sw.js`, or it won't work offline (a test checks). A new `.py` goes in the
`Dockerfile`, `.dockerignore` and `scripts/deploy.sh`.

**Releasing:** push a tag such as `v1.2.0`. `release.yml` builds the image for amd64 and arm64, publishes it to `ghcr.io/tmnrtn/dinnertime`, and writes the
release from the merged pull requests. `scripts/deploy.sh` puts `main` on a host of your own instead, over SSH.

The look was settled by a design review in December 2026.
`tests/e2e/look.spec.js` keeps to it: what to do first, targets of 44px, nothing off the side of a 320px screen. `access.spec.js` scans every
page and sheet with axe, in light and dark.

CI runs all of the above, on GitHub's own runners. Chart colours are
the first four slots of a palette checked for colour-blind separation in light and dark; keep their order.

[CONTRIBUTING.md](CONTRIBUTING.md) is where to start with a change.

## Licence

Copyright © 2026 Tom Norton and contributors. Dinnertime is free software under the [GNU Affero General Public License v3.0](LICENSE)
(`AGPL-3.0-only`). You can use, change and share it. If you run a changed version for other people, you have to offer them its source: point the link at
the bottom of Settings (`SOURCE` in `site/account.js`) at yours.

It comes with no warranty. That goes for cooking times too: check meat with a thermometer.
