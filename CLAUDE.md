# CLAUDE.md

Dinnertime: a self-hosted web app that schedules a big meal and guides the cook through it. Read `README.md` first.
The repository is public: no addresses, host names, tokens or names of real people in code, tests, commits, issues or pull requests.

## Rules

- **It has to work mid-cook with no server.** Scheduling, timers and alarms stay in the browser. The server stores,
  syncs, pushes ntfy alerts, reads recipes from Nimblist and talks to Claude, nothing else. It never works out a plan or an alert: what a
  notification's button does is worked out by the page beforehand (`withActs()`).
- **A device is never shut out of the meals on it.** Signed out mid-cook, it says so and carries on; edits wait until somebody signs in. Only signing out,
  or somebody else signing in, clears it.
- **Every route but those in `open_api()` needs an account,** and gets a document through `read_doc()`, `edit_doc()` or `owned()`, never `get_doc()` or
  `post_ops()` straight from a request. Somebody else's meal looks the same as none. `tests/test_accounts.py` lists the routes: add new ones.
- **Personal settings are read with whose they are:** `setting(name, user_id)`. Passwords are hashed outside `lock`, and only hashes of tokens are stored.
- **CI stays on GitHub's runners.** Never register a self-hosted one here: a pull request from a fork could run anything on it.
- **Nimblist is read, with one exception:** adding things to a shopping list the cook has picked, when they press the button.
  Never change or remove anything there. The token could.
- **Never change times under someone who is cooking.** While `live` is set, only an explicit action replaces the
  schedule, and always through the preview (`replanSheet`). Send edits to dishes, the kitchen or the serving time through
  `change()`, which shows it when `stampOf()` says the plan would move; `edit()` never moves a live plan.
- **Claude only suggests.** Nothing it returns is applied until the cook accepts it, and it can't touch a stage that's done
  or running (`protect()`). A schema in `ai.py` that grows can be refused by the API (no unions, little nesting): run `scripts/check-claude.py`
  after changing one, since the tests can't tell. Anything it does has to have a way that works without it.
- **The cook's own recipe is never lost.** Claude's version of one goes through `recipeFromAi()`, which keeps the original inside it.
- **Scaling a recipe is the cook's choice,** dish by dish. Get amounts from `recipeFor()`, never by dividing guests by servings, and save notes with `notesOps()`.
- **Food safety:** don't shorten a meat time or lengthen a holding time in `library.js` without a source. Each joint's
  source is at the top of that file and a test pins the figures: change all three together. Don't offer to shorten a meat
  time from one cook's record, a thermometer's estimate or a "What would help?" idea. No source, no figure: that's why pink lamb and
  defrosting a goose aren't offered.
- **A stage's minutes are all of it, from starting to done:** water coming to the boil, draining, cutting up, mixing. In `library.js` use `boil()` or `toBoil()`.
  Claude is asked for the same, and may only suggest that a stage is longer (`longer()`), never shorter.
- **Never say food is safe for somebody.** `diets.js` knows only what it's been told. A dish nobody has marked is "not known".
- **No build step, no CDNs, no third-party code in the page.** The CSP enforces it.
- **All user and Claude text goes through `esc()`** before `innerHTML`.
- **Secrets are write-only** in the settings API. `NTFY_URL` and `NIMBLIST_URL` stay out of the app's settings,
  so a token can't be sent elsewhere.
- `planner.js` stays free of the DOM and deterministic. `check()` in `tests/planner.test.js` re-checks every hard rule
  independently; extend it if you add a rule. A field that changes the plan has to go in `stampOf()`, and one that changes an
  alert in `alertStamp()`, or devices won't notice each other's edits.
- "As soon as possible" is `asap`, the minute the plan starts from. Its times move only through `asapOps()`, only before cooking, and never over a time
  somebody has chosen (`soon` on the op). Starting to cook clears it.
- When a scheduling rule changes, raise the version in `stampOf()`. A field most meals don't have goes in only when it's there, so that
  adding it doesn't make every plan look out of date.
- A dish's timings go with what they were for (`kg`, `forN`, `done`, `rolled`, `frozen`). Change those through `retime()`, and keep
  them when a dish is saved (`savedFields()`).
- Anything that can be done in one tap can be undone: `undoable()`.
- `cooking.js`, `words.js`, `suggest.js`, `shopping.js`, `diets.js`, `remedies.js`, `calendar.js` and `account.js` are pure too: put logic there, with a node test, and keep `app.js` for the page.
- **On the Cook tab, what to do now comes first.** Nothing goes above it but the time, a slip in the plan and turning on
  sounds; tools go in the dock at the bottom. An iPhone in Safari shows only 664px, and `tests/e2e/look.spec.js` checks that.
- Buttons and fields are at least 44px. Green is what to press, rust is late, amber is worth a look, and the chart
  colours say what a stage uses, always with an icon or a label.
- Stage temperatures are stored as fan °C. Use `dial()` for anything shown as a dial setting.
- Edits are ops through `edit()`/`commit()` so they sync and work offline. Don't write a whole meal back.

## Before pushing

Run the commands in README → Developing, including the browser tests for any change in `site/`. Check changes at phone
width first: that's where it's used.
