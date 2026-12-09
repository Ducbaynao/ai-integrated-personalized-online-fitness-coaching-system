package com.fitnesscoaching.platform.modules.exercise.application.service;

import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import com.fitnesscoaching.platform.modules.media.application.port.in.CatalogMediaStore;
import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.*;
import static com.fitnesscoaching.platform.modules.exercise.application.service.CuratedCatalogDataset.*;

/** Explicit operator command. Per-entry commits and deterministic object identities allow restart. */
@Service
public class CuratedCatalogImporter {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final BinaryMediaStorage storage;
    private final CatalogMediaStore media;
    private final AuditService audit;
    public CuratedCatalogImporter(JdbcTemplate jdbc,PlatformTransactionManager manager,
            @Qualifier("binaryMediaStorage") BinaryMediaStorage storage,CatalogMediaStore media,AuditService audit) {
        this.jdbc=jdbc;this.tx=new TransactionTemplate(manager);this.storage=storage;this.media=media;this.audit=audit;
    }
    public record Result(String key,String outcome,UUID exerciseId) {}
    public List<Result> run(CuratedCatalogDataset dataset,boolean dryRun) {
        List<Result> results=new ArrayList<>();
        for(var entry:dataset.entries()) results.add(tx.execute(status->{
            jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",COLLECTION);
            var receipts=jdbc.queryForList("SELECT * FROM fitness.exercise_catalog_sources WHERE source_key=? FOR UPDATE",entry.key());
            if(!receipts.isEmpty()) {
                var receipt=receipts.getFirst();
                if(!entry.exerciseId().equals(receipt.get("exercise_id")) || !entry.variationId().equals(receipt.get("variation_id")) || !COLLECTION.equals(receipt.get("collection_code")))
                    throw new IllegalStateException("Source mapping changed; explicit reconciliation required: "+entry.key());
                jdbc.queryForList("SELECT id FROM fitness.exercises WHERE id=? FOR UPDATE",entry.exerciseId());
                long version=jdbc.queryForObject("SELECT version FROM fitness.exercises WHERE id=?",Long.class,entry.exerciseId());
                if(version!=((Number)receipt.get("applied_version")).longValue() || !fingerprint(entry.exerciseId()).equals(receipt.get("applied_fingerprint")))
                    return new Result(entry.key(),"ADMIN_OVERRIDE_PRESERVED",entry.exerciseId());
                if(entry.hash().equals(receipt.get("payload_sha256"))) {
                    if(!dryRun) verify(entry);
                    return new Result(entry.key(),"UNCHANGED",entry.exerciseId());
                }
            } else if(jdbc.queryForObject("SELECT count(*) FROM fitness.exercises WHERE id=? OR code=?",Integer.class,entry.exerciseId(),code(entry.key()))!=0) {
                throw new IllegalStateException("Unmapped identity collision: "+entry.key());
            }
            if(dryRun) return new Result(entry.key(),receipts.isEmpty()?"WOULD_CREATE":"WOULD_UPDATE",entry.exerciseId());
            // Scan before registration. On failure, nothing for this entry commits.
            // Never delete deterministic objects here: they may have shared references or
            // survive a previous process crash. A retry writes the same verified bytes.
            List<UUID> ids=new ArrayList<>();
            for(var asset:entry.assets()) {
                String checksum=asset.metadata().path("sha256").asText();
                UUID id=id(entry.key()+":"+storage.bucket()+":"+checksum);
                String key="exercise-catalog/"+code(entry.key())+"/"+checksum+".jpg";
                var existing=jdbc.queryForList("SELECT checksum_sha256,scan_status,deleted_at,object_key,bucket_name,media_purpose FROM fitness.media_files WHERE id=?",id);
                if(existing.isEmpty()) {
                    storage.scanAndVerifyClean(asset.bytes());
                    storage.storeFile(key,asset.bytes(),"image/jpeg");
                    media.register(id,null,storage.bucket(),key,checksum+".jpg","image/jpeg",asset.bytes().length,checksum);
                } else {
                    var old=existing.getFirst();
                    if(!checksum.equals(old.get("checksum_sha256")) || !"CLEAN".equals(old.get("scan_status")) || old.get("deleted_at")!=null || !key.equals(old.get("object_key")) || !storage.bucket().equals(old.get("bucket_name")) || !"EXERCISE_DEMO".equals(old.get("media_purpose")))
                        throw new IllegalStateException("Existing media is unavailable or differs: "+id);
                }
                ids.add(id);
            }
            var data=entry.data();String name=data.path("name").asText();
            if(receipts.isEmpty()) {
                jdbc.update("INSERT INTO fitness.exercises(id,code,name,description,instructions,admin_status) VALUES (?,?,?,?,?,'ACTIVE')",entry.exerciseId(),code(entry.key()),name,data.path("description").asText(),data.path("instructions").asText());
                jdbc.update("INSERT INTO fitness.exercise_variations(id,exercise_id,code,name,is_default) VALUES (?,?,?,?,true)",entry.variationId(),entry.exerciseId(),code(entry.key())+"-default",name);
            } else {
                jdbc.update("UPDATE fitness.exercises SET name=?,description=?,instructions=?,version=version+1,updated_at=now() WHERE id=?",name,data.path("description").asText(),data.path("instructions").asText(),entry.exerciseId());
                jdbc.update("UPDATE fitness.exercise_variations SET name=? WHERE id=?",name,entry.variationId());
                jdbc.update("DELETE FROM fitness.exercise_equipment WHERE exercise_variation_id=?",entry.variationId());
                jdbc.update("DELETE FROM fitness.exercise_muscles WHERE exercise_variation_id=?",entry.variationId());
                jdbc.update("DELETE FROM fitness.exercise_media WHERE exercise_variation_id=?",entry.variationId());
            }
            for(var equipment:data.path("equipment")) {
                String label=equipment.asText(),code="CURATED_"+label.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]+","_");
                jdbc.update("INSERT INTO fitness.equipment(code,name) VALUES (?,?) ON CONFLICT(code) DO NOTHING",code,label);
                jdbc.update("INSERT INTO fitness.exercise_equipment(exercise_variation_id,equipment_id) SELECT ?,id FROM fitness.equipment WHERE code=?",entry.variationId(),code);
            }
            String group=data.path("group").asText(),groupCode="CURATED_"+group.toUpperCase(Locale.ROOT);
            jdbc.update("INSERT INTO fitness.exercise_categories(code,name) VALUES (?,?) ON CONFLICT(code) DO NOTHING",groupCode,group.replace('_',' '));
            jdbc.update("UPDATE fitness.exercises SET category_id=(SELECT id FROM fitness.exercise_categories WHERE code=?) WHERE id=?",groupCode,entry.exerciseId());
            for(String field:List.of("primaryMuscles","secondaryMuscles")) for(var muscle:data.path(field)) {
                String muscleCode="TAMADU_"+muscle.path("sourceId").asInt();
                jdbc.update("INSERT INTO fitness.muscle_groups(code,name) VALUES (?,?) ON CONFLICT(code) DO NOTHING",muscleCode,muscle.path("name").asText());
                jdbc.update("INSERT INTO fitness.exercise_muscles(exercise_variation_id,muscle_group_id,involvement) SELECT ?,id,? FROM fitness.muscle_groups WHERE code=? ON CONFLICT DO NOTHING",entry.variationId(),field.equals("primaryMuscles")?"PRIMARY":"SECONDARY",muscleCode);
            }
            jdbc.update("INSERT INTO fitness.exercise_tags(code,name) VALUES (?,?) ON CONFLICT(code) DO NOTHING",COLLECTION,"GymStar · 42 exercises");
            jdbc.update("INSERT INTO fitness.exercise_tag_assignments(exercise_id,exercise_tag_id) SELECT ?,id FROM fitness.exercise_tags WHERE code=? ON CONFLICT DO NOTHING",entry.exerciseId(),COLLECTION);
            for(int n=0;n<ids.size();n++) jdbc.update("INSERT INTO fitness.exercise_media(exercise_variation_id,media_id,purpose,sort_order) VALUES (?,?,'DEMO_IMAGE',?)",entry.variationId(),ids.get(n),n);
            jdbc.update("""
                INSERT INTO fitness.exercise_catalog_sources(source_key,collection_code,exercise_id,variation_id,dataset_version,payload_sha256,applied_version,applied_fingerprint)
                VALUES (?,?,?,?,?,?,(SELECT version FROM fitness.exercises WHERE id=?),?)
                ON CONFLICT(source_key) DO UPDATE SET dataset_version=excluded.dataset_version,payload_sha256=excluded.payload_sha256,
                  applied_version=excluded.applied_version,applied_fingerprint=excluded.applied_fingerprint,imported_at=now()
                """,entry.key(),COLLECTION,entry.exerciseId(),entry.variationId(),dataset.version(),entry.hash(),entry.exerciseId(),fingerprint(entry.exerciseId()));
            verify(entry);
            audit.recordAudit(AuditRecord.builder().actorRole("SYSTEM").action("EXERCISE_CATALOG_BOOTSTRAPPED")
                .targetType("EXERCISE").targetId(entry.exerciseId()).afterDataJson("{\"payloadSha256\":\""+entry.hash()+"\"}")
                .occurredAt(java.time.Instant.now()).build());
            return new Result(entry.key(),receipts.isEmpty()?"CREATED":"UPDATED",entry.exerciseId());
        }));
        return List.copyOf(results);
    }
    private void verify(Entry entry) {
        var assets=jdbc.queryForList("""
            SELECT mf.object_key,mf.checksum_sha256,mf.bucket_name,mf.scan_status,mf.deleted_at
            FROM fitness.exercise_media em JOIN fitness.media_files mf ON mf.id=em.media_id
            WHERE em.exercise_variation_id=? AND em.purpose='DEMO_IMAGE' ORDER BY em.sort_order
            """,entry.variationId());
        if(assets.size()!=entry.assets().size()) throw new IllegalStateException("Media link count mismatch");
        for(int i=0;i<assets.size();i++) {
            var row=assets.get(i);String expected=entry.assets().get(i).metadata().path("sha256").asText();
            if(!storage.bucket().equals(row.get("bucket_name")) || !"CLEAN".equals(row.get("scan_status")) || row.get("deleted_at")!=null || !expected.equals(row.get("checksum_sha256")) || !expected.equals(sha(storage.loadFile(row.get("object_key").toString()))))
                throw new IllegalStateException("Stored media verification failed: "+entry.key());
        }
    }
    private String fingerprint(UUID exercise) {
        String snapshot=jdbc.queryForObject("""
            SELECT jsonb_build_object('exercise',to_jsonb(e),
              'variations',(SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM fitness.exercise_variations v WHERE v.exercise_id=e.id),
              'equipment',(SELECT jsonb_agg(to_jsonb(q) ORDER BY q.equipment_id) FROM fitness.exercise_equipment q JOIN fitness.exercise_variations v ON v.id=q.exercise_variation_id WHERE v.exercise_id=e.id),
              'muscles',(SELECT jsonb_agg(to_jsonb(q) ORDER BY q.muscle_group_id,q.involvement) FROM fitness.exercise_muscles q JOIN fitness.exercise_variations v ON v.id=q.exercise_variation_id WHERE v.exercise_id=e.id),
              'media',(SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM fitness.exercise_media q JOIN fitness.exercise_variations v ON v.id=q.exercise_variation_id WHERE v.exercise_id=e.id),
              'tags',(SELECT jsonb_agg(to_jsonb(q) ORDER BY q.exercise_tag_id) FROM fitness.exercise_tag_assignments q WHERE q.exercise_id=e.id))::text
            FROM fitness.exercises e WHERE e.id=?
            """,String.class,exercise);
        return sha(snapshot.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
    private static String code(String key) { return "curated-"+key.replace(':','-'); }
}
