package com.fitnesscoaching.platform.modules.chat;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
class ChatUploadCleanup {
    private final JdbcTemplate db;
    private final ChatObjectStorage storage;
    ChatUploadCleanup(JdbcTemplate db,ChatObjectStorage storage) { this.db=db; this.storage=storage; }
    @Transactional(propagation=Propagation.REQUIRES_NEW)
    public String reserve(UUID thread) {
        String key="chat/"+thread+"/"+UUID.randomUUID()+"/"+UUID.randomUUID();
        db.update("INSERT INTO fitness.chat_upload_cleanup(object_key) VALUES (?)",key);
        return key;
    }
    @Scheduled(fixedDelayString="${chat.attachments.cleanup-ms:60000}")
    @Transactional
    public void reconcile() {
        var keys=db.queryForList("SELECT object_key FROM fitness.chat_upload_cleanup WHERE queued_at<now()-interval '1 hour' ORDER BY queued_at LIMIT 12 FOR UPDATE SKIP LOCKED",String.class);
        for(String key:keys) {
            if (!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS (SELECT 1 FROM fitness.media_files WHERE object_key=? AND bucket_name=?)",Boolean.class,key,storage.bucket())))
                storage.deleteReserved(key);
            db.update("DELETE FROM fitness.chat_upload_cleanup WHERE object_key=?",key);
        }
    }
}
