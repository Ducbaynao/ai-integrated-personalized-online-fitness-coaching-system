"""One-way import of curated public content into an isolated Pilot database.

Only a previously published version with a matching effective review is eligible.
Never write to the source. Re-running verifies drift instead of overwriting history.
"""

import argparse
import hashlib
import json
import os

import psycopg
from psycopg.types.json import Jsonb

INDEX = "e1000000-0000-0000-0000-000000000002"
EX = """SELECT e.id FROM exercises e WHERE e.admin_status='ACTIVE' AND e.deleted_at IS NULL
 AND e.code ~ '^TAMADU_[0-9]+$'
 AND EXISTS (SELECT 1 FROM exercise_variations v WHERE v.exercise_id=e.id AND v.is_active)"""
VAR = f"SELECT id FROM exercise_variations WHERE is_active AND exercise_id IN ({EX})"
KV = f"""SELECT v.id FROM knowledge_versions v
 JOIN knowledge_documents d ON d.id=v.knowledge_document_id
 JOIN LATERAL (SELECT decision,content_hash FROM knowledge_version_reviews
 WHERE knowledge_version_id=v.id ORDER BY reviewed_at DESC,review_sequence DESC LIMIT 1) r ON TRUE
 WHERE v.status='ACTIVE' AND v.technical_readiness='TECHNICAL_VERIFICATION_PASSED'
 AND d.source_id IN ('WHO-PA-SB-2020','NIDDK-WEIGHT-FACTORS-2023') AND d.deleted_at IS NULL
 AND d.language='vi' AND v.review_evidence_id IS NOT NULL AND v.published_by IS NOT NULL
 AND v.published_at IS NOT NULL AND v.activated_at IS NOT NULL
 AND r.decision='APPROVED' AND r.content_hash=v.content_hash
 AND encode(sha256(convert_to(v.content,'UTF8')),'hex')=v.content_hash
 AND EXISTS (SELECT 1 FROM knowledge_processing_runs p WHERE p.knowledge_version_id=v.id
 AND p.status='SUCCEEDED' AND p.model_version_id='{INDEX}' AND p.statistics->>'index_ready'='true')
 AND EXISTS (SELECT 1 FROM knowledge_chunks c WHERE c.knowledge_version_id=v.id)
 AND NOT EXISTS (SELECT 1 FROM knowledge_chunks c WHERE c.knowledge_version_id=v.id
 AND NOT EXISTS (SELECT 1 FROM knowledge_embeddings e WHERE e.knowledge_chunk_id=c.id
 AND e.embedding_model_version_id='{INDEX}' AND vector_dims(e.embedding)=1536))"""
TABLES = {
    "equipment": (
        "id,code,name,is_active",
        f"id IN (SELECT equipment_id FROM exercise_equipment WHERE exercise_variation_id IN ({VAR}))",
    ),
    "muscle_groups": (
        "id,code,name",
        f"id IN (SELECT muscle_group_id FROM exercise_muscles WHERE exercise_variation_id IN ({VAR}))",
    ),
    "exercises": (
        "id,code,name,difficulty,movement_pattern,admin_status,unilateral,version",
        f"id IN ({EX})",
    ),
    "exercise_variations": (
        "id,exercise_id,code,name,difficulty,is_default,is_active",
        f"id IN ({VAR})",
    ),
    "exercise_equipment": (
        "exercise_variation_id,equipment_id,requirement",
        f"exercise_variation_id IN ({VAR})",
    ),
    "exercise_muscles": (
        "exercise_variation_id,muscle_group_id,involvement",
        f"exercise_variation_id IN ({VAR})",
    ),
    "knowledge_documents": (
        "id,document_code,source_id,title,document_type,language,source_name,source_url",
        f"id IN (SELECT knowledge_document_id FROM knowledge_versions WHERE id IN ({KV}))",
    ),
    "knowledge_versions": (
        "id,knowledge_document_id,version_number,version_label,status,content_hash,content_path,content,technical_readiness,review_evidence_id,reviewed_at,published_at,activated_at,source_published_at,reviewed_by,published_by",
        f"id IN ({KV})",
    ),
    "knowledge_version_reviews": (
        "id,knowledge_version_id,reviewer_id,decision,content_hash,reviewed_at",
        f"knowledge_version_id IN ({KV}) AND id=(SELECT r.id FROM knowledge_version_reviews r WHERE r.knowledge_version_id=knowledge_version_reviews.knowledge_version_id ORDER BY r.reviewed_at DESC,r.review_sequence DESC LIMIT 1)",
    ),
    "knowledge_chunks": (
        "id,knowledge_version_id,chunk_index,heading_path,content,token_count",
        f"knowledge_version_id IN ({KV})",
    ),
    "knowledge_embeddings": (
        "id,knowledge_chunk_id,embedding_model_version_id,embedding",
        f"embedding_model_version_id='{INDEX}' AND knowledge_chunk_id IN (SELECT id FROM knowledge_chunks WHERE knowledge_version_id IN ({KV}))",
    ),
    "knowledge_processing_runs": (
        "id,knowledge_version_id,run_type,status,model_version_id,operation_key,statistics",
        f"knowledge_version_id IN ({KV}) AND model_version_id='{INDEX}' AND status='SUCCEEDED' AND statistics->>'index_ready'='true'",
    ),
}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def load(db, source):
    data = {}
    for table, (fields, where) in TABLES.items():
        if source and table == "knowledge_processing_runs":
            fields = fields.replace("statistics", "jsonb_build_object('index_ready',true)")
        rows = db.execute(
            f"SELECT {fields} FROM {table}" + (f" WHERE {where}" if source else "")
        ).fetchall()
        data[table] = sorted(rows, key=str)
    return data


def fingerprint(rows):
    return hashlib.sha256(json.dumps(rows, default=str, sort_keys=True).encode()).hexdigest()


def mirror(source, target, initialize):
    source.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    for db in (source, target):
        db.execute("SET LOCAL search_path=fitness,public")
        db.execute("SET LOCAL TIME ZONE 'UTC'")
        db.execute("SET LOCAL statement_timeout='20s'")
    require(
        source.execute("SELECT current_database()").fetchone()[0] == "digital_fitness",
        "Wrong source",
    )
    require(
        target.execute("SELECT current_database(),current_user").fetchone()
        == ("fitness_pilot_d", "fitness_pilot"),
        "Wrong target",
    )
    target.execute("SELECT pg_advisory_xact_lock(450004)")
    data = load(source, True)
    require(len(data["exercises"]) >= 2 and data["knowledge_versions"], "Missing published content")
    require(all(row[-1] for row in data["equipment"]), "Inactive equipment")
    require(len(data["knowledge_chunks"]) == len(data["knowledge_embeddings"]), "Index mismatch")
    if initialize:
        require(
            not any(load(target, False).values()),
            "Target must be empty. Verify existing content instead.",
        )
        # Surrogates preserve the reviewer/publisher links, without copying any accounts or credentials.
        people = {p for v in data["knowledge_versions"] for p in v[-2:] if p}
        people.update(r[2] for r in data["knowledge_version_reviews"])
        for person in people:
            target.execute(
                """INSERT INTO users(id,email,display_name,status)
                           VALUES(%s,%s,'Content reference','DISABLED')""",
                (person, f"{person}@example.invalid"),
            )
        for table, (fields, _) in TABLES.items():
            args = ",".join(["%s"] * len(fields.split(",")))
            identity = table in ("equipment", "muscle_groups")
            override = "OVERRIDING SYSTEM VALUE" if identity else ""
            with target.cursor() as cursor:
                cursor.executemany(
                    f"INSERT INTO {table} ({fields}) {override} VALUES ({args})",
                    [
                        tuple(Jsonb(x) if isinstance(x, dict) else x for x in row)
                        for row in data[table]
                    ],
                )
            if identity and data[table]:
                target.execute(
                    f"SELECT setval(pg_get_serial_sequence('fitness.{table}','id'), max(id)) FROM {table}"
                )
    restored = load(target, False)
    changed = [k for k in data if fingerprint(data[k]) != fingerprint(restored[k])]
    require(
        not changed,
        f"Snapshot differs from approved source: {changed}. Stop and provision a fresh database.",
    )
    return {
        "counts": {k: len(v) for k, v in data.items()},
        "digest": fingerprint(data),
        "sources": sorted({d[2] for d in data["knowledge_documents"]}),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--initialize", action="store_true")
    args = parser.parse_args()
    with (
        psycopg.connect(
            host="127.0.0.1",
            port=5433,
            dbname="digital_fitness",
            user="fitness_app",
            password=os.environ["PILOT_SOURCE_PASSWORD"],
            connect_timeout=5,
            options="-c default_transaction_read_only=on",
        ) as source,
        psycopg.connect(
            host="127.0.0.1",
            port=15495,
            dbname="fitness_pilot_d",
            user="fitness_pilot",
            password=os.environ["PILOT_DB_PASSWORD"],
            connect_timeout=5,
        ) as target,
    ):
        print(json.dumps(mirror(source, target, args.initialize)))


if __name__ == "__main__":
    main()
