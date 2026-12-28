"""Request-local dietary evidence, fail-closed repair and diagnostic codes."""

import copy
import logging
import os

from .meal_exclusions_v4 import _contains, _words, excluded_terms

SEA = [
    "cá",
    "tôm",
    "cua",
    "mực",
    "bạch tuộc",
    "sò",
    "hàu",
    "dầu hào",
    "nước tương cá",
    "hến",
    "vẹm",
    "chả cá",
    "nghêu",
    "ngao",
    "ốc biển",
    "ghẹ",
    "tép",
    "ruốc tôm",
    "mắm",
    "surimi",
    "salmon",
    "tuna",
    "fish",
    "prawn",
    "shrimp",
    "crab",
    "squid",
    "lobster",
    "oyster",
    "clam",
    "scallop",
    "mussel",
    "shellfish",
    "anchovy",
    "octopus",
    "cod",
    "sardine",
    "hải sản",
    "seafood",
]


def enabled():
    return os.getenv("AI_AGENT_V31_ENABLED") == "true"


def forbidden(context):
    terms = excluded_terms(context)
    if terms.intersection({"seafood", "hải sản"}):
        terms.update(SEA)
        terms.update(x + "s" for x in SEA if x.isascii())
    if terms.intersection({"milk", "sữa", "sữa bò", "cow milk"}):
        terms.update(
            [
                "cheese",
                "phô mai",
                "phô mát",
                "yogurt",
                "yoghurt",
                "whey",
                "casein",
                "bơ sữa",
                "butter",
                "cream",
                "dairy",
            ]
        )
    return terms


def duplicate_restrictions(profile):
    # Only choose a schema here; do not change the input or the validation rules.
    allergies = {_words(a) for a in profile.get("allergies") or []}
    return bool(allergies) and all(
        _words(r) in allergies for r in profile.get("foodRestrictions") or []
    )


def instructions(context):
    terms = forbidden(context)
    if not terms:
        return ""
    rule = "Never include any excluded ingredient, hidden stock, sauce or derivative in any meal. Use simple explicit ingredients."
    if "seafood" in terms:
        rule += " Avoid all fish, shellfish, fish sauce, oyster sauce and seafood broths. Prefer plain permitted vegetarian or poultry dishes."
    return rule


class MealRepair:
    def __init__(self):
        self.preserved = {}
        self.last = None

    def check(self, parsed, context, candidates):
        terms = forbidden(context)
        if not terms:
            return
        names = {c.catalogKey: c.name for c in candidates}
        errors = []
        clean = {}
        for day in parsed["days"]:
            for i, m in enumerate(day["meals"]):
                key = (day["date"], m["mealSlot"])
                if key in self.preserved:
                    m = day["meals"][i] = copy.deepcopy(self.preserved[key])
                texts = [m["title"]]
                for item in m["items"]:
                    texts.append(item.get("foodNameQuery") or "")
                    if item.get("catalogKey"):
                        if item["catalogKey"] not in names:
                            raise ValueError("Unknown food reference")
                        texts.append(names[item["catalogKey"]])
                hit = next(
                    (
                        term
                        for text in texts
                        for term in sorted(terms)
                        if _contains(_words(text), term)
                    ),
                    None,
                )
                if hit:
                    errors.append(
                        {"date": key[0], "slot": key[1], "code": "EXCLUSION", "term": hit}
                    )
                else:
                    clean[key] = copy.deepcopy(m)
        if errors:
            self.preserved = clean
            self.last = errors
            raise ValueError("Excluded ingredient")
        self.preserved = {}
        self.last = None


def energy_feedback(days, issue):
    """Report measured deficits, never change quantities or energy densities here."""
    feedback = []
    for day in days:
        total = 0
        missing = []
        for meal in day.meals:
            for i in meal.items:
                if i.aiKcalPer100g is None or i.basis != "GRAM":
                    missing.append({"slot": meal.mealSlot, "item": i.sequenceNumber})
                else:
                    total += i.aiKcalPer100g * i.quantity
        if missing and issue == "MISSING_ESTIMATE":
            feedback.append({"date": str(day.date), "missing": missing})
        elif not missing and issue == "LOW_ESTIMATED_ENERGY" and total < 100000:
            feedback.append({"date": str(day.date), "estimatedKcal": round(total / 100)})
    return feedback


def trace(attempt, code, repair):
    logging.getLogger("uvicorn.error").info(
        "stage=V31_MEALS attempt=%s code=%s locations=%s preserved=%s",
        attempt,
        code,
        [(x["date"], x["slot"]) for x in repair.last or []],
        len(repair.preserved),
    )
