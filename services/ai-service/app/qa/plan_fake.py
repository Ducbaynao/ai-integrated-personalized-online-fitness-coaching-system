"""Deterministic Responses emulator for synthetic plan blocks."""

import asyncio
import json
import re

from app.qa.ledger import MODEL


async def simulate_plan(body, scenario):
    task = body["text"]["format"]["name"].removeprefix("qa43_")
    data = json.loads(body["input"])
    if scenario == "slow":
        await asyncio.sleep(8)
    if task == "semantic":
        phrase = data["phrase"]
        match = re.search(r"(chin|[0-9]+) ngay", phrase)
        n = match[1] if match else "7" if "mot tuan" in phrase else None
        obj = {
            "days": 9 if n == "chin" else int(n) if n else None,
            "vegetarian": "chay" in phrase or "thuan thuc vat" in phrase,
            "evidence": phrase,
        }
    elif task == "wording":
        obj = {"question": data["missing"]}
    else:
        refs = list(data["options"])
        days = []
        for day in data["days"]:
            if task == "workout":
                refs = refs[1:] + refs[:1]
                moves = [
                    {"ref": k, "sets": 3, "reps": 10, "rest": 60}
                    for k in refs[: min(6, data["minutes"] // 8)]
                ]
                if scenario == "unknown":
                    moves[0]["ref"] = "bad"
                days.append({"day": day, "moves": moves})
            else:
                meals = [
                    [{"ref": k, "grams": g} for k, g in zip(group, grams, strict=True)]
                    for group, grams in zip(
                        data["groups"], [[50, 100], [150, 120, 100], [150, 120, 100]], strict=True
                    )
                ]
                if scenario == "excluded":
                    meals[0][0]["ref"] = "excluded"
                days.append({"day": day, "meals": meals})
        obj = {"days": days[:-1] if scenario == "missing" else days}
    return {
        "model": MODEL,
        "status": "incomplete" if scenario == "cut" else "completed",
        "usage": {"input_tokens": 512, "output_tokens": 80, "total_tokens": 592},
        "output": [
            {
                "type": "message",
                "role": "assistant",
                "content": [
                    {
                        "type": "output_text",
                        "text": "{" if scenario == "broken" else json.dumps(obj),
                    }
                ],
            }
        ],
    }
