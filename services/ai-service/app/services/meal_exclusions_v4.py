"""Lexical checks for explicitly excluded foods. No nutrient or medical inference."""

import re
import unicodedata

# Equivalent ingredient names only. An unknown phrase still receives literal matching.
_NAMES = (
    ("lạc", "đậu phộng", "đậu phụng", "peanut", "peanuts", "groundnut", "groundnuts"),
    ("tôm", "shrimp", "shrimps", "prawn", "prawns"),
    ("cua", "crab", "crabs"),
    ("mực", "squid", "calamari"),
    ("cá", "fish"),
    ("hải sản", "seafood"),
    ("sữa bò", "cow milk", "cow's milk", "cows milk"),
    ("sữa", "milk"),
    ("trứng", "egg", "eggs"),
    ("đậu nành", "đậu tương", "soy", "soya", "soybean", "soybeans"),
    ("đậu phụ", "đậu hũ", "tàu hũ", "tofu"),
    ("mè", "vừng", "sesame"),
    ("hạt điều", "cashew", "cashews"),
    ("hạnh nhân", "almond", "almonds"),
    ("lúa mì", "wheat"),
    ("thịt heo", "thịt lợn", "heo", "lợn", "pork"),
    ("thịt gà", "gà", "chicken"),
    ("thịt bò", "bò", "beef"),
)


def _words(value):
    normalized = unicodedata.normalize("NFKC", value).casefold()
    return " ".join(re.findall(r"[^\W_]+", normalized))


def _contains(text, phrase):
    return f" {phrase} " in f" {text} "


_GROUPS = tuple(tuple(_words(name) for name in names) for names in _NAMES)


def excluded_terms(context):
    profile = context.get("dietaryProfile") or {}
    terms = set()
    for field in ("allergies", "foodRestrictions"):
        entries = profile.get(field) or []
        if isinstance(entries, str):
            entries = [entries]
        for entry in entries:
            if not isinstance(entry, str):
                continue
            for part in re.split(r"[,;/\n]", entry):
                phrase = re.sub(
                    r"^(?:dị ứng (?:với )?|không ăn |kiêng |tránh |allergic to |no )",
                    "",
                    _words(part),
                )
                if not phrase:
                    continue
                terms.add(phrase)
                for group in _GROUPS:
                    if phrase in group:
                        terms.update(group)
    if "hải sản" in terms:
        for group in _GROUPS:
            if group[0] in ("cá", "tôm", "cua", "mực"):
                terms.update(group)
    return terms


def enforce_exclusions(plan, context, candidates):
    terms = excluded_terms(context)
    if not terms:
        return
    names = {c.catalogKey: c.name for c in candidates}
    for day in plan.days:
        for meal in day.meals:
            ingredients = [meal.title]
            for item in meal.items:
                ingredients.append(item.foodNameQuery)
                if item.catalogKey:
                    if item.catalogKey not in names:
                        raise ValueError("Unknown food reference")
                    ingredients.append(names[item.catalogKey])
            for value in ingredients:
                words = _words(value)
                if any(_contains(words, phrase) for phrase in terms):
                    raise ValueError("Excluded ingredient")
