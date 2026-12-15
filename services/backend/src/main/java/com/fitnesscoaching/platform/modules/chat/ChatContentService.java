package com.fitnesscoaching.platform.modules.chat;

import java.util.*;
import java.security.*;
import java.nio.charset.StandardCharsets;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import tools.jackson.databind.ObjectMapper;

@Service
class ChatContentService {
    enum Channel { SOCIAL, COACHING }
    record Share(ChatSnapshotSource.Selection selection,String version,UUID commandKey) {}
    record Sent(UUID messageId) {}
    record Detail(String kind,String sharedAt,String sender,boolean revoked,Integer durationMs,String mime,ChatSnapshotSource.Snapshot snapshot) {}
    private final com.fitnesscoaching.platform.modules.audit.AuditService audit;
    private final JdbcTemplate db;
    private final SocialChatService social;
    private final ChatService coaching;
    private final ChatSnapshotSource source;
    private final ChatMediaInspector inspector;
    private final ChatObjectStorage storage;
    private final ChatUploadCleanup cleanup;
    private final ClamdAttachmentScanner scanner;
    private final ObjectMapper json;
    ChatContentService(JdbcTemplate db,SocialChatService social,ChatService coaching,ChatSnapshotSource source,
                       ChatMediaInspector inspector,ChatObjectStorage storage,ChatUploadCleanup cleanup,ClamdAttachmentScanner scanner,ObjectMapper json,com.fitnesscoaching.platform.modules.audit.AuditService audit) {
        this.audit=audit;this.db=db;this.social=social;this.coaching=coaching;this.source=source;this.inspector=inspector;this.storage=storage;this.cleanup=cleanup;this.scanner=scanner;this.json=json;
    }
    static String hash(byte[] bytes) {
        try {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
        catch(NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
    }
    private ChatService.Conversation access(UUID actor,Channel channel,UUID thread) {
        if(channel==Channel.COACHING) {
            var conversation=coaching.detail(actor,thread);
            if(!conversation.sendAllowed()) throw denied();
            return conversation;
        }
        try { if(!social.thread(actor,thread).sendAllowed()) throw denied(); }
        catch(SocialChatService.Failure f){throw new ChatFailure(f.code,f.status);}
        return null;
    }
    private UUID send(UUID actor,Channel channel,UUID thread,UUID key,String label,String fingerprint) {
        if(key==null) throw new ChatFailure("VALIDATION_FAILED",400);
        var conversation=access(actor,channel,thread);
        if(channel==Channel.COACHING) return coaching.sendContent(actor,conversation.studentId(),label,key,conversation.coachingPeriodId(),fingerprint).id();
        try {return social.sendContent(actor,thread,new SocialChatService.Send(label,key.toString()),fingerprint).id();}
        catch(SocialChatService.Failure f){throw new ChatFailure(f.code,f.status);}
    }
    private List<UUID> audience(UUID actor,Channel channel,UUID thread) {
        if (channel==Channel.COACHING) {
            var c=access(actor,channel,thread);
            return List.of(actor.equals(c.studentId())?c.trainerId():c.studentId());
        }
        return db.queryForList("""
                SELECT cm.user_id FROM fitness.conversation_members cm
                WHERE cm.conversation_id=? AND cm.user_id<>? AND cm.left_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM fitness.social_connections sc WHERE sc.status='BLOCKED'
                    AND sc.user_low=least(cm.user_id,?::uuid) AND sc.user_high=greatest(cm.user_id,?::uuid))
                ORDER BY cm.user_id
                """,UUID.class,thread,actor,actor,actor);
    }
    private void saveAudience(UUID actor,Channel channel,UUID thread,UUID message) {
        for(UUID member:audience(actor,channel,thread)) db.update(
                "INSERT INTO fitness.chat_content_audience(message_id,user_id) VALUES (?,?)",message,member);
    }
    private boolean committed(UUID message) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT content_kind IS NOT NULL FROM fitness.messages WHERE id=?",Boolean.class,message));
    }
    @Transactional(isolation=Isolation.REPEATABLE_READ)
    public ChatSnapshotSource.Preview preview(UUID actor,Channel channel,UUID thread,ChatSnapshotSource.Selection selection) {
        access(actor,channel,thread);
        var result=source.preview(actor,selection);
        return new ChatSnapshotSource.Preview(result.snapshot(),hash(json.writeValueAsBytes(List.of(result.version(),thread,audience(actor,channel,thread)))));
    }
    @Transactional(isolation=Isolation.REPEATABLE_READ)
    public Sent share(UUID actor,Channel channel,UUID thread,Share req) {
        if(req==null||req.selection()==null||req.version()==null||!req.version().matches("[a-f0-9]{64}")) throw new ChatFailure("VALIDATION_FAILED",400);
        var kind=req.selection().kind();
        var fingerprint=hash(json.writeValueAsBytes(List.of("SHARE",req.selection(),req.version())));
        UUID id=send(actor,channel,thread,req.commandKey(),"PLAN".equals(kind)?"Lịch được chia sẻ":"Chỉ số được chia sẻ",fingerprint);
        if(committed(id)) return new Sent(id);
        var preview=preview(actor,channel,thread,req.selection());
        if(!req.version().equals(preview.version())) throw new ChatFailure("CHAT_SOURCE_CHANGED",409);
        saveAudience(actor,channel,thread,id);
        db.update("INSERT INTO fitness.chat_message_contents(message_id,snapshot) VALUES (?,?::jsonb)",id,json.writeValueAsString(preview.snapshot()));
        db.update("UPDATE fitness.messages SET content_kind=? WHERE id=?",kind,id);
        return new Sent(id);
    }
    @Transactional
    public Sent media(UUID actor,Channel channel,UUID thread,UUID key,byte[] bytes,String declared) {
        return media(actor,channel,thread,key,bytes,declared,null);
    }

    @Transactional
    public Sent media(UUID actor,Channel channel,UUID thread,UUID key,byte[] bytes,String declared,String caption) {
        access(actor,channel,thread);
        String cleanCaption = caption == null ? "" : caption.strip();
        if (cleanCaption.length() > 4000) throw new ChatFailure("VALIDATION_FAILED", 400);
        var media=inspector.inspect(bytes,declared);
        if (!"PHOTO".equals(media.kind()) && !cleanCaption.isEmpty()) throw new ChatFailure("VALIDATION_FAILED", 400);
        String checksum=hash(bytes);
        String bodyLabel = "PHOTO".equals(media.kind()) ? (cleanCaption.isEmpty() ? "Ảnh" : cleanCaption) : "Tin nhắn âm thanh";
        String fingerprint = hash(("MEDIA:"+media.mime()+":"+checksum+(cleanCaption.isEmpty() ? "" : ":"+cleanCaption)).getBytes(StandardCharsets.UTF_8));
        UUID id=send(actor,channel,thread,key,bodyLabel,fingerprint);
        if(committed(id)) return new Sent(id);
        saveAudience(actor,channel,thread,id);
        scanner.requireClean(bytes);
        String object=cleanup.reserve(thread);
        db.queryForList("SELECT object_key FROM fitness.chat_upload_cleanup WHERE object_key=? FOR UPDATE",object);
        storage.put(object,bytes,media.mime());
        UUID mediaId=UUID.randomUUID();
        db.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,original_filename,content_type,size_bytes,checksum_sha256,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3',?,?,?,?,?,?,'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """,mediaId,actor,storage.bucket(),object,media.filename(),media.mime(),bytes.length,checksum);
        db.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)",id,mediaId);
        db.update("INSERT INTO fitness.chat_message_contents(message_id,duration_ms) VALUES (?,?)",id,media.durationMs());
        db.update("UPDATE fitness.messages SET content_kind=?,message_type=?::fitness.message_type WHERE id=?",media.kind(),"PHOTO".equals(media.kind())?"IMAGE":"FILE",id);
        db.update("DELETE FROM fitness.chat_upload_cleanup WHERE object_key=?",object);
        return new Sent(id);
    }
    // Direct history survives a block between friends. For groups retain the
    // per-sender block filter and frozen audience. Coaching has its own policy.
    private boolean readWithoutGroupFilter(UUID actor,Channel channel,UUID thread) {
        if(channel==Channel.COACHING) {
            coaching.detail(actor,thread);
            return true;
        }
        try {
            var current=social.thread(actor,thread);
            if ("DIRECT".equals(current.kind())) {
                if (!current.sendAllowed() && !current.members().stream().allMatch(m->social.active(m.id()))) throw denied();
                return true;
            }
            if (!current.sendAllowed()) throw denied();
            return false;
        } catch(SocialChatService.Failure f) { throw new ChatFailure(f.code,f.status); }
    }
    private Map<String,Object> row(UUID actor,Channel channel,UUID thread,UUID id) {
        boolean direct=readWithoutGroupFilter(actor,channel,thread);
        var rows=db.queryForList("""
              SELECT m.content_kind,m.sent_at,m.sender_id,m.content_revoked_at,p.snapshot::text,p.duration_ms,
                     mf.content_type,mf.object_key,mf.size_bytes
              FROM fitness.messages m LEFT JOIN fitness.chat_message_contents p ON p.message_id=m.id
              LEFT JOIN fitness.message_attachments a ON a.message_id=m.id
              LEFT JOIN fitness.media_files mf ON mf.id=a.media_id AND mf.scan_status='CLEAN' AND mf.deleted_at IS NULL AND mf.visibility='PRIVATE'
              WHERE m.id=? AND m.conversation_id=? AND m.deleted_at IS NULL AND m.content_kind IS NOT NULL
              AND (m.sender_id=? OR EXISTS(SELECT 1 FROM fitness.chat_content_audience r WHERE r.message_id=m.id AND r.user_id=?))
              AND (? OR NOT EXISTS(SELECT 1 FROM fitness.social_connections sc WHERE sc.status='BLOCKED'
                  AND sc.user_low=least(m.sender_id,?::uuid) AND sc.user_high=greatest(m.sender_id,?::uuid)))
              """,id,thread,actor,actor,direct,actor,actor);
        if(rows.isEmpty()) throw denied();
        return rows.getFirst();
    }
    record ContentItem(UUID id,String kind,String sender,String sharedAt,Integer durationMs,String templateName) {}
    record ContentPage(List<ContentItem> items,String nextCursor) {}
    @Transactional(readOnly=true)
    public ContentPage items(UUID actor,Channel channel,UUID thread,String kind,String cursor) {
        if(kind==null||!Set.of("PHOTO","VOICE","PLAN","METRICS").contains(kind)||cursor!=null&&cursor.length()>256) throw new ChatFailure("VALIDATION_FAILED",400);
        boolean direct=readWithoutGroupFilter(actor,channel,thread);
        var args=new ArrayList<Object>(List.of(thread,kind,actor,actor,direct,actor,actor));
        String before="";
        if(cursor!=null) {
            try {
                String[] parts=cursor.split("[|]",-1);
                if(parts.length!=5||!channel.name().equals(parts[0])||!thread.equals(UUID.fromString(parts[1]))||!kind.equals(parts[2])) throw new IllegalArgumentException();
                args.add(java.sql.Timestamp.from(java.time.Instant.parse(parts[3])));
                args.add(UUID.fromString(parts[4]));
                before=" AND (m.sent_at,m.id)<(?,?) ";
            } catch(IllegalArgumentException|java.time.DateTimeException invalid) {throw new ChatFailure("CHAT_CONTENT_CURSOR_INVALID",400);}
        }
        var rows=db.query("""
            SELECT m.id,m.content_kind,m.sender_id,m.sent_at,p.duration_ms,
                   CASE WHEN m.content_kind='PLAN' THEN p.snapshot #>> '{template,name}' END AS template_name
            FROM fitness.messages m JOIN fitness.chat_message_contents p ON p.message_id=m.id
            WHERE m.conversation_id=? AND m.content_kind=? AND m.deleted_at IS NULL AND m.content_revoked_at IS NULL
            AND (m.sender_id=? OR EXISTS(SELECT 1 FROM fitness.chat_content_audience a WHERE a.message_id=m.id AND a.user_id=?))
            AND (? OR NOT EXISTS(SELECT 1 FROM fitness.social_connections sc WHERE sc.status='BLOCKED'
                AND sc.user_low=least(m.sender_id,?::uuid) AND sc.user_high=greatest(m.sender_id,?::uuid)))
            AND (m.content_kind IN ('PLAN','METRICS') OR EXISTS(
                SELECT 1 FROM fitness.message_attachments ma JOIN fitness.media_files mf ON mf.id=ma.media_id
                WHERE ma.message_id=m.id AND mf.scan_status='CLEAN' AND mf.deleted_at IS NULL AND mf.visibility='PRIVATE'))
            """+before+" ORDER BY m.sent_at DESC,m.id DESC LIMIT 21",
            (r,n)->new ContentItem(r.getObject("id",UUID.class),r.getString("content_kind"),r.getString("sender_id"),
                r.getTimestamp("sent_at").toInstant().toString(),r.getObject("duration_ms",Integer.class),r.getString("template_name")),args.toArray());
        var page=rows.stream().limit(20).toList();
        String next=rows.size()>20?channel+"|"+thread+"|"+kind+"|"+page.getLast().sharedAt()+"|"+page.getLast().id():null;
        return new ContentPage(page,next);
    }
    @Transactional(readOnly=true)
    public Detail detail(UUID actor,Channel channel,UUID thread,UUID id) {
        var r=row(actor,channel,thread,id);
        boolean revoked=r.get("content_revoked_at")!=null;
        String snapshot=(String)r.get("snapshot");
        if(revoked) throw new ChatFailure("CHAT_CONTENT_REVOKED",410);
        return new Detail((String)r.get("content_kind"),((java.sql.Timestamp)r.get("sent_at")).toInstant().toString(),r.get("sender_id").toString(),false,
                (Integer)r.get("duration_ms"),"audio/webm".equals(r.get("content_type"))?"audio/mp4":(String)r.get("content_type"),snapshot==null?null:json.readValue(snapshot,ChatSnapshotSource.Snapshot.class));
    }
    @Transactional(readOnly=true)
    public ChatService.AttachmentContent bytes(UUID actor,Channel channel,UUID thread,UUID id) {
        var r=row(actor,channel,thread,id);
        if(r.get("content_revoked_at")!=null||r.get("object_key")==null) throw denied();
        byte[] bytes=storage.get((String)r.get("object_key"));
        if(bytes.length!=((Number)r.get("size_bytes")).longValue()||bytes.length>ChatAttachmentPolicy.MAX_BYTES) throw new ChatFailure("CHAT_ATTACHMENT_STORAGE_UNAVAILABLE",503);
        if ("audio/webm".equals(r.get("content_type"))) {
            byte[] playable=inspector.playbackMp4(bytes);
            scanner.requireClean(playable);
            return new ChatService.AttachmentContent(playable,"audio/mp4","voice.m4a");
        }
        return new ChatService.AttachmentContent(bytes,(String)r.get("content_type"),"media");
    }
    @Transactional
    public void revoke(UUID actor,Channel channel,UUID thread,UUID id) {
        if (channel==Channel.SOCIAL) {
            try { social.checkDirectRevocation(actor,thread); }
            catch (SocialChatService.Failure f) { throw denied(); }
        }
        int count=db.update("""
                UPDATE fitness.messages m SET content_revoked_at=coalesce(content_revoked_at,clock_timestamp()),body='Nội dung đã được thu hồi'
                FROM fitness.conversations c WHERE c.id=m.conversation_id AND m.id=? AND m.sender_id=? AND c.id=?
                AND ((c.coaching_period_id IS NOT NULL)=?) AND m.content_kind IN ('PLAN','METRICS')
                """,id,actor,thread,channel==Channel.COACHING);
        if(count!=1) throw denied();
        db.update("DELETE FROM fitness.chat_message_contents WHERE message_id=?",id);
        db.update("UPDATE fitness.conversations SET updated_at=clock_timestamp() WHERE id=?",thread);
        audit.recordAudit(com.fitnesscoaching.platform.modules.audit.AuditRecord.builder().actorUserId(actor)
                .action("CHAT_SHARE_REVOKED").targetType("CHAT_MESSAGE").targetId(id).occurredAt(java.time.Instant.now()).build());
    }
    private static ChatFailure denied(){return new ChatFailure("CHAT_CONTENT_UNAVAILABLE",404);}
}
