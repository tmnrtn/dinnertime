#!/usr/bin/env python3
"""Try the real Claude API, once, with an example of everything the app asks it. Run by hand, never in CI: it costs a little.

  ANTHROPIC_API_KEY=... .venv/bin/python scripts/check-claude.py [--cheap]

The key comes from ANTHROPIC_API_KEY. --cheap uses only the quick model. Worth running before a big meal, and after changing a model or the
anthropic package: the other tests use a stand-in, which accepts anything.
"""
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import ai  # noqa: E402

KITCHEN = """[resource_id oven] Main oven: Oven, 3 shelves, fan, takes 15 min to heat up, now set to 160C fan
[resource_id hob] Hob: Hob, 4 rings
Cooks: 1
People eating: 6
Ann: vegetarian"""
MEAL = f"""Meal: Sunday roast
Serving: Sun 14:00
Now: Sun 11:50, cooking under way
{KITCHEN}

Dish Roast chicken [dish_id d1], ready with the meal (ready_before 0), 1.8 kg, contains meat
  - [id s1] Roast: 100 min, oven x1, 160C fan, give or take 10, max_wait 0, check before it's done: 75C, running; scheduled Sun 11:45 to 13:25
  - [id s2] Rest: 20 min, max_wait 20, waiting; scheduled Sun 13:25 to 13:45
    Recipe for Roast chicken. It makes Serves 4. This meal is for 6. The cook has decided to scale it: use the amounts for 6.
    Ingredients:
    - 1 large chicken
    - 60g butter (for 6: 90g butter)
    - 1 preserved lemon
    Method:
    1. Push the butter and the preserved lemon under the skin.
    2. Roast until it's 75C inside, then rest it for 20 minutes.
Dish Roast potatoes [dish_id d2], ready with the meal (ready_before 0)
  - [id s3] Peel: 15 min, hands-on, max_wait 720, waiting; scheduled Sun 12:00 to 12:15
  - [id s4] Roast: 55 min, oven x1, 200C fan, give or take 10, max_wait 10, waiting; scheduled Sun 12:55 to 13:50

The schedule has no compromises."""
IDS = {"s1", "s2", "s3", "s4", "d1", "d2", "oven", "hob", ""}

BAKE = f"""Meal: Lunch
Serving: Sun 14:00
Now: Sat 18:00, still planning
{KITCHEN}

Dish Nut roast [dish_id d1], ready with the meal (ready_before 0)
  - [id s1] Bake: 50 min, oven x1, 180C fan, give or take 10, max_wait 10, note: Cover with foil and bake for 30 minutes. Remove the foil and bake for a \
further 20 minutes, or until lightly browned.
Dish Roast chicken [dish_id d2], ready with the meal (ready_before 0), contains meat
  - [id s3] Air fry: 60 min, Air fryer x1, 180C fan, max_wait 20, reminder every 30 min: Turn it breast-side up, note: Start breast-side down.
Dish Sprouts [dish_id d3], ready with the meal (ready_before 0)
  - [id s4] Boil: 6 min, Hob x1, max_wait 60, note: Boil 240g of sprouts in salted water until just tender, then drain
  - [id s5] Toss in butter: 3 min, hands-on, Hob x1, max_wait 5"""
FOIL = re.compile(r"(?m)^30\b.*foil", re.I)
PIE = """Leek pie. Serves 4
3 leeks, sliced
40g butter
320g ready-rolled puff pastry
Fry the leeks in the butter for 10 minutes. Top with the pastry and bake at 200C (180C fan) for 30 minutes."""
UNSAID = MEAL.replace("The cook has decided to scale it: use the amounts for 6.",
                      "The cook hasn't said whether to scale it. The amounts for 6 are beside the recipe's own.")
SWAP = "I've no butter and need the chicken dairy free. Change the recipe."

# what's tried -> (the task, what's sent, what has to be true of the answer)
TRY = {
    "a recipe, kept word for word": ("dish", {"kitchen": KITCHEN, "dish": PIE},
                                     lambda r: r["recipe"]["given"] and len(r["recipe"]["ingredients"]) == 3 and "40g butter" in r["recipe"]["ingredients"]),
    "a question only the recipe answers": ("plan", {"meal": MEAL, "question": "How much butter for the chicken, and what goes in with it?"},
                                           lambda r: "90" in r["reply"] and "lemon" in r["reply"].lower() and not r["changes"]),
    "amounts in the notes, asked about first": ("plan", {"meal": UNSAID, "question": "Add the quantities to the notes for the chicken"},
                                               lambda r: "?" in r["reply"] and not any(c["type"] == "notes" for c in r["changes"])),
    "amounts in the notes, as decided": ("plan", {"meal": UNSAID, "question": "Add the quantities to the notes for the chicken, scaled for 6"},
                                         lambda r: any(c["type"] == "notes" and c["made_for"] == 6 and "90" in str(c["notes"]) for c in r["changes"])),
    "a reminder, asked for": ("plan", {"meal": BAKE, "question": "Which steps need a reminder partway through?"},
                              lambda r: [n["stage_id"] for c in r["changes"] for n in c.get("notes", []) if FOIL.search(n["reminders"])] == ["s1"]
                              and not any(n["stage_id"] == "s3" and n["reminders"] for c in r["changes"] for n in c.get("notes", []))),
    "a reminder, with the notes": ("notes", {"meal": BAKE}, lambda r: any(n["stage_id"] == "s1" and FOIL.search(n["reminders"]) for n in r["notes"])),
    "a stage that's too short, with the notes": ("notes", {"meal": BAKE},
                                                 lambda r: {n["stage_id"]: n["minutes_needed"] for n in r["notes"]}.get("s4", 0) in range(11, 20)
                                                 and not any(n["minutes_needed"] > 55 for n in r["notes"] if n["stage_id"] == "s1")),
    "a swap": ("plan", {"meal": MEAL, "question": SWAP},
               lambda r: any(c["type"] in ("recipe", "dish") and c["dish_id"] == "d1"
                             and c["recipe"]["ingredients"] and not c["recipe"]["given"] for c in r["changes"])),
    "dish": ("dish", {"kitchen": KITCHEN, "dish": "1.8 kg chicken, packet says 190C (170C fan) for 45 min per kg plus 20"},
             lambda r: r["stages"] and any(s["check_temp_c"] >= 70 for s in r["stages"])),
    "menu": ("menu", {"kitchen": KITCHEN, "library": "chicken: Roast chicken\nroasties: Roast potatoes\ngravy: Gravy\nnutroast: Nut roast",
              "description": "Roast chicken for 6, one vegetarian"},
             lambda r: {d["library_key"] for d in r["dishes"]} <= {"chicken", "roasties", "gravy", "nutroast", ""} and r["dishes"]),
    "plan": ("plan", {"meal": MEAL, "question": "I'm running 20 minutes late. What can I cut?"},
             lambda r: r["reply"] and all(c.get("dish_id", "") in IDS for c in r["changes"])),
    "notes": ("notes", {"meal": MEAL}, lambda r: r["notes"] and all(n["stage_id"] in IDS for n in r["notes"])),
    "progress": ("progress", {"meal": MEAL, "said": "The spuds are peeled and the chicken's at 52 degrees"},
                 lambda r: r["actions"] and all(a["stage_id"] in IDS and a["resource_id"] in IDS for a in r["actions"])),
}


def main():
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        sys.exit("Set ANTHROPIC_API_KEY.")
    models = [ai.LIVE_MODEL] if "--cheap" in sys.argv else [ai.DEFAULT_MODEL, ai.LIVE_MODEL]
    print(f"{len(TRY) * len(models)} small requests to {' and '.join(models)}.")
    bad = tokens = 0
    for model in models:
        for what, (kind, body, good) in TRY.items():
            try:
                answer, usage = ai.TASKS[kind](key, model, body, pace=ai.COOKING if model == ai.LIVE_MODEL else ai.PLANNING)
                ok = bool(good(answer))
                tokens += usage["input"] + usage["output"]
                print(f"{'ok  ' if ok else 'ODD '} {model} {what}: {usage['seconds']} s, {usage['input']} in, {usage['output']} out")
                if not ok:
                    print(f"     {answer}")
            except ai.AiError as e:
                ok = False
                print(f"FAIL {model} {what}: {e}")
            bad += not ok
    print(f"{tokens:,} tokens in all. {'All good.' if not bad else f'{bad} to look at.'}")
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
