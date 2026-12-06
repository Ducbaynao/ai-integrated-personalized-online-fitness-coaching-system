package com.fitnesscoaching.platform.modules.exercise.application.service;
import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import com.fitnesscoaching.platform.common.exception.*;
import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.AdminExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.application.port.out.AdminExerciseRepository;
import com.fitnesscoaching.platform.modules.exercise.application.port.out.ExerciseMediaRepository;
import com.fitnesscoaching.platform.modules.exercise.domain.*;
import com.fitnesscoaching.platform.modules.media.application.port.in.CatalogMediaStore;
import com.fitnesscoaching.platform.modules.audit.*;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Clock;
import java.util.*;
@Service
@Transactional
public class AdminExerciseMediaService {
    private final AdminExerciseCatalogUseCase catalog;
    private final AdminExerciseRepository exercises;
    private final ExerciseMediaRepository media;
    private final CatalogMediaStore metadata;
    private final BinaryMediaStorage storage;
    private final AuditService audit;
    private final Clock clock;
    public AdminExerciseMediaService(AdminExerciseCatalogUseCase catalog,AdminExerciseRepository exercises,
            ExerciseMediaRepository media,CatalogMediaStore metadata,
            @Qualifier("binaryMediaStorage") BinaryMediaStorage storage,AuditService audit,Clock clock) {
        this.catalog=catalog;this.exercises=exercises;this.media=media;this.metadata=metadata;
        this.storage=storage;this.audit=audit;this.clock=clock;
    }
    @Transactional(readOnly=true)
    public List<AdminExerciseMedia> list(UUID actor,UUID exercise) {
        catalog.getDetail(actor,exercise); // Authorization before querying media metadata.
        return media.list(exercise);
    }
    public void replace(UUID actor,UUID exercise,UUID variation,long version,String filename,byte[] bytes) {
        var current=editable(actor,exercise,variation,version);
        String type=ExerciseImageValidation.validate(bytes,filename);
        storage.scanAndVerifyClean(bytes); // Fail closed. Never register pending/failed files as usable.
        UUID id=UUID.randomUUID(); String key="exercise-demo/"+exercise+"/"+id;
        storage.storeFile(key,bytes,type);
        if(TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                public void afterCompletion(int status) { if(status!=STATUS_COMMITTED) storage.deleteFile(key); }
            });
        }
        metadata.register(id,actor,storage.bucket(),key,filename,type,bytes.length,storage.computeSha256(bytes));
        media.replace(exercise,variation,id,version);
        record(actor,exercise,"EXERCISE_MEDIA_REPLACED",current.version());
    }
    public void remove(UUID actor,UUID exercise,UUID variation,long version) {
        var current=editable(actor,exercise,variation,version);
        media.remove(exercise,variation,version);
        record(actor,exercise,"EXERCISE_MEDIA_DETACHED",current.version());
    }
    @Transactional(readOnly=true)
    public ImageContent read(UUID actor,UUID exercise,UUID mediaId) {
        catalog.getDetail(actor,exercise);
        String key=media.objectKey(exercise,mediaId);
        if(key==null) throw new AdminExerciseNotFoundException("Image is not available for this exercise");
        var item=media.list(exercise).stream().filter(m->m.mediaId().equals(mediaId)).findFirst().orElseThrow();
        return new ImageContent(storage.loadFile(key),item.contentType());
    }
    private AdminExercise editable(UUID actor,UUID exercise,UUID variation,long version) {
        catalog.getDetail(actor,exercise);
        var current=exercises.findByIdForUpdate(exercise).orElseThrow(()->new AdminExerciseNotFoundException("Exercise not found"));
        if(current.status()!=ExerciseLifecycleStatus.DRAFT) throw new ExerciseLifecycleConflictException("Only DRAFT media can be changed");
        if(current.version()!=version) throw new ExerciseVersionConflictException("Exercise changed; reload first");
        if(current.variations().stream().noneMatch(v->v.id().equals(variation)))
            throw new AdminExerciseNotFoundException("Variation does not belong to this exercise");
        return current;
    }
    private void record(UUID actor,UUID exercise,String action,long beforeVersion) {
        audit.recordAudit(AuditRecord.builder().actorUserId(actor).actorRole("ADMIN").action(action)
            .requestId(RequestIdHolder.getAsUuid()).targetType("EXERCISE").targetId(exercise).beforeDataJson("{\"version\":"+beforeVersion+"}")
            .afterDataJson("{\"version\":"+(beforeVersion+1)+"}").occurredAt(clock.instant()).build());
    }
    public record ImageContent(byte[] bytes,String contentType) {}
}
