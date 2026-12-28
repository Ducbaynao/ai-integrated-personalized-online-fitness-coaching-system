"""Independently check the immutable revision for each applied synthetic plan."""

import json
from collections import Counter
from datetime import date, timedelta
from statistics import median

from langgraph_preview import STATE, execute_sql
from langgraph_v21_bench import OUT, jobs

q = """select json_build_object('template',t.id,'selection',s.id,'start',s.applied_start_date,'end',s.applied_end_exclusive,'month',r.month,'version',r.version,'draft',d.draft_id,'stored',t.days->'days','calendar',r.days->'days','workout',d.payload_json->'days','nutrition',d.payload_json->'nutritionPlan'->'days', 'prefs',d.payload_json->'preferences') from fitness.monthly_planner_templates t join fitness.monthly_planner_selections s on s.template_id=t.id join fitness.monthly_planner_revisions r on r.selection_id=s.id and r.source_template_id=t.id join fitness.ai_workflow_draft_revisions d on d.draft_id=(t.source_metadata->>'sourceDraftId')::uuid and d.revision=(t.source_metadata->>'sourceDraftRevision')::int """


def exercise(e):
    return (
        e["catalogVariationId"],
        e["time"],
        ("DURATION" if e["kind"] == "seconds" else e["kind"].upper()),
        int(e["sets"]),
        int(e["count"]),
        e["restSeconds"],
    )


def verify(job, row, x, patterns):
    start = date.fromisoformat(job["start"])
    assert (
        x["draft"] == row["draft"]
        and x["start"] == str(start)
        and x["end"] == str(start + timedelta(days=7))
    )
    assert x["month"][:7] == str(start)[:7] and x["version"] > 0 and x["selection"]
    if row.get("selection"):
        assert row["selection"] == x["selection"]
    assert (
        x["prefs"]["preferredDaysPerWeek"] == job["frequency"]
        and x["prefs"]["preferredSessionMinutes"] == job["minutes"]
    )
    assert x["prefs"]["bodyweightOnly"] == (job["gear"] == "BW")
    assert x["prefs"]["temporaryGoal"] == (
        "MUSCLE_GAIN" if job["goal"] == "Tăng cơ" else "WEIGHT_LOSS"
    )
    assert len(x["workout"]) == len(x["nutrition"]) == 7
    durations = []
    strength = []
    changes = 0
    streak = 0
    quality = []
    for offset in range(7):
        day = start + timedelta(days=offset)
        d = str(day)
        t = x["stored"][d]
        a = x["calendar"][str(day.day)]
        es = x["workout"][d]["exercises"]
        assert (
            sorted(map(exercise, es))
            == sorted(map(exercise, t["exercises"]))
            == sorted(map(exercise, a["exercises"]))
        )
        assert bool(es) != x["workout"][d]["isRestDay"]
        streak = streak + 1 if es else 0
        if es:
            sec = sum(
                int(e["sets"]) * int(e["count"]) * (3 if e["kind"] == "REPS" else 1)
                + (int(e["sets"]) - 1) * e["restSeconds"]
                for e in es
            ) + 60 * (len(es) - 1)
            if job.get("checkPhases"):
                for field in [es,t["exercises"],a["exercises"]]:
                    assert "khởi động 8 phút" in (field[0].get("notes") or "")
                    assert "thả lỏng 5 phút" in (field[-1].get("notes") or "")
                    assert [e.get("notes") for e in field] == [e.get("notes") for e in es]
                sec += 780
                assert (sec+59)//60 == x["workout"][d]["estimatedDurationMinutes"]
            durations.append(sec)
            if not job["minutes"] * 48 <= sec <= job["minutes"] * 60:
                quality.append("duration")
            moves = [patterns[e["catalogExerciseId"]] for e in es]
            strength.append(
                sum(
                    m in {"PUSH", "PULL", "HINGE", "SQUAT", "LUNGE", "ISOLATION"}
                    for m in moves
                )
            )
            if (
                streak % 3
                and job["minutes"] >= 45
                and job["goal"] == "Tăng cơ"
                and strength[-1] < 2
            ):
                quality.append("strength")
            if not streak % 3 and (
                sum(
                    m
                    in {
                        "MOBILITY",
                        "CORE_STABILITY",
                        "BALANCE",
                        "CARRY",
                        "ROTATION",
                        "LOCOMOTION",
                    }
                    for m in moves
                )
                * 2
                < len(es)
                or max(e["sets"] for e in es) > 3
            ):
                quality.append("recovery")
            if sum(e["sets"] for e in es) > (20 if streak % 3 else 18):
                quality.append("sets")
        meals = x["nutrition"][d]["meals"]
        assert (
            len(meals)
            == len(a["meals"])
            == len(t["meals"])
            == len(t["nutritionDay"]["meals"])
            == len(a["nutritionDay"]["meals"])
            == 3
        )
        reserved = {e["time"] for e in es} | {t.get("workoutTime")}
        for m, b, c, u, v in zip(
            meals,
            t["meals"],
            a["meals"],
            t["nutritionDay"]["meals"],
            a["nutritionDay"]["meals"],
            strict=True,
        ):
            assert m["title"] == b["name"] == c["name"] == u["title"] == v["title"]
            assert (
                m["items"]
                and m["items"] == u["items"] == v["items"]
                and b["food"] == c["food"]
            )
            original = m.get("time") or m["suggestedTime"]
            expected = b.get("time") or u.get("suggestedTime")
            if not expected or expected in reserved:
                minutes = {"BREAKFAST": 420, "LUNCH": 720, "DINNER": 1170}[
                    m["mealSlot"]
                ]
                while (expected := f"{minutes // 60:02}:{minutes % 60:02}") in reserved:
                    minutes += 30
            assert c["time"] == v["time"] == expected and expected not in reserved
            reserved.add(expected)
            changes += int(original != expected)
    assert len(durations) == job["frequency"]
    return {
        "id": job["id"],
        "selection": x["selection"],
        "seconds": durations,
        "resistance": strength,
        "meals": 21,
        "changedTimes": changes,
        "quality": quality,
    }


def trace(label, filename, idx):
    log = (
        (STATE / filename)
        .read_text(encoding="utf8", errors="replace")
        .split("Application startup complete.")[idx]
    )
    if label == "retest22":
        log = (STATE / filename).read_text(encoding="utf8", errors="replace")
    lines = [
        s
        for s in log.splitlines()
        if s.startswith(
            (
                "stage=V22_REPAIR ",
                "stage=V21_DAY ",
                "stage=V21_CHECK ",
                "stage=workout_validation ",
                "stage=workout_stopped ",
            )
        )
    ]
    (OUT / (label + "-trace.txt")).write_text("\n".join(lines) + "\n", encoding="utf8")
    checks = [s for s in lines if s.startswith("stage=V21_CHECK")]
    days = [s for s in lines if s.startswith("stage=V21_DAY")]
    counts = {
        "checks": len(checks),
        "workouts": len({s.split()[1] for s in checks}),
        "local_repairs": sum(s.endswith("after=null") for s in days),
        "missing_resistance": sum("MISSING_RESISTANCE" in s for s in days),
        "rechecked": sum("attempt=2" in s for s in checks),
        "retry_pass": sum("attempt=2" in s and "failed=0 " in s for s in checks),
    }
    print(label, counts)
    return counts


def audit(label, db):
    cases = list(jobs())
    rows = [
        json.loads(s)
        for s in (OUT / (label + ".jsonl")).read_text(encoding="utf8").splitlines()
    ]
    assert len({r["id"] for r in rows}) == len(rows)
    patterns = dict(
        s.split("|")
        for s in execute_sql(
            "select id,movement_pattern from fitness.exercises", db
        ).splitlines()
    )
    records = {
        x["template"]: x
        for x in map(
            json.loads,
            execute_sql(q + f" where t.name like '{label} %'", db).splitlines(),
        )
    }
    checks = []
    for row in sorted(rows, key=lambda r: r["id"]):
        if row["stage"] in ("readback", "verified"):
            result = verify(cases[row["id"]], row, records[row["template"]], patterns)
            checks.append(result)
    result = {
        "cases": len(rows),
        "median_ms": median(r["ms"] for r in rows),
        "stages": Counter(r["stage"] for r in rows),
        "applied": len(checks),
        "strict": sum(r["ok"] for r in rows),
        "verified_with_v21_rules": sum(not x["quality"] for x in checks),
        "rescheduled_meals": sum(x["changedTimes"] for x in checks),
        "checks": checks,
    }
    if label != "baseline20":
        f, i = {
            "retest22": ("ai-v21-retest22.log", -1),
            "final22": ("ai-v21-bench22.log", -1),
            "final21": ("ai-v21-bench21.log", -1),
            "retest21": ("ai-v21-retest.log", 1),
            "repair21": ("ai-v21-retest.log", 2),
        }[label]
        result["trace"] = trace(label, f, i)
    print(label, {k: v for k, v in result.items() if k != "checks"})
    (OUT / (label + "-checks.json")).write_text(
        json.dumps(result, indent=2), encoding="utf8"
    )


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    import sys
    if "--v22" in sys.argv:
        OUT = OUT.parent/"v22"
        audit("final22","gymstar_e2e_22")
        if (OUT / "retest22.jsonl").exists():
            audit("retest22","gymstar_e2e_retest22")
        sys.exit()
    for label, db in [
        ("baseline20", "gymstar_e2e_20"),
        ("final21", "gymstar_e2e_final21"),
        ("retest21", "gymstar_e2e_retest21"),
        ("repair21", "gymstar_e2e_retest21"),
    ]:
        if (OUT / (label + ".jsonl")).exists():
            audit(label, db)
