package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingQrUseCase;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.user.application.port.in.SocialIdentityQuery;
import com.fitnesscoaching.platform.modules.audit.*;
import com.fitnesscoaching.platform.modules.notification.ChatNotificationWriter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.security.SecureRandom;
import java.util.*;
import java.util.function.Supplier;

/** Social membership grants chat only; it never grants coaching or health-data access. */
@Service
public class SocialChatService implements FriendshipQuery {
 @Override
 public boolean accepted(UUID actor, UUID peer, boolean lock) {
   if (actor == null || peer == null || actor.equals(peer)) return false;
   var users = pair(actor, peer);
   if (lock) lockUsers(users);
   if (!active(actor) || !active(peer)) return false;
   return !db.queryForList("SELECT id FROM fitness.social_connections WHERE user_low=? AND user_high=? AND status='ACCEPTED'"
           + (lock ? " FOR UPDATE" : ""), UUID.class, users.getFirst(), users.getLast()).isEmpty();
 }

 @Override
 public boolean blocked(UUID actor, UUID peer, boolean lock) {
  var users = pair(actor, peer);
  if (lock) {
   // Serialize with social commands in canonical order. The coaching service takes
   // its own account locks after the student boundary and rechecks both roles.
   for (UUID user : users) {
    db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))", "social-user:" + user);
   }
  }
  return Boolean.TRUE.equals(db.queryForObject(
    "SELECT EXISTS(SELECT 1 FROM fitness.social_connections WHERE user_low=? AND user_high=? AND status='BLOCKED')",
    Boolean.class, users.getFirst(), users.getLast()));
 }

 @Override
 public Set<UUID> blockedPeers(UUID actor, Collection<UUID> peers) {
  if (peers.isEmpty()) return Set.of();
  UUID[] ids = peers.toArray(UUID[]::new);
  return new HashSet<>(db.queryForList("""
    SELECT CASE WHEN user_low=? THEN user_high ELSE user_low END FROM fitness.social_connections
    WHERE status='BLOCKED' AND ((user_low=? AND user_high=ANY(?)) OR (user_high=? AND user_low=ANY(?)))
    """, UUID.class, actor, actor, ids, actor, ids));
 }

 private boolean studentOnly(UUID id) {
  return Boolean.TRUE.equals(db.queryForObject("""
    SELECT EXISTS(SELECT FROM fitness.student_profiles WHERE user_id=?)
       AND EXISTS(SELECT FROM fitness.user_roles ur JOIN fitness.roles r ON r.id=ur.role_id
                  WHERE ur.user_id=? AND ur.revoked_at IS NULL AND r.code='STUDENT')
       AND NOT EXISTS(SELECT FROM fitness.user_roles ur JOIN fitness.roles r ON r.id=ur.role_id
                  WHERE ur.user_id=? AND ur.revoked_at IS NULL AND r.code='TRAINER')
    """, Boolean.class,id,id,id));
 }

 private void requireStudents(List<UUID> users) {
  if (!users.stream().allMatch(this::studentOnly)) throw new Failure("SOCIAL_ROLE_UNSUPPORTED",403);
 }

 public record FriendProfile(UUID id,String displayName,java.time.LocalDate dateOfBirth,java.math.BigDecimal trainingExperienceMonths) {}
 @Transactional
 public FriendProfile profile(UUID actor,UUID peer) {
  if (!accepted(actor,peer,true)) throw new Failure("SOCIAL_CONNECTION_NOT_FOUND",404);
  var name = identities.person(peer).displayName();
  return db.queryForObject("""
    SELECT s.date_of_birth,s.training_experience_months FROM fitness.users u
    LEFT JOIN fitness.student_profiles s ON s.user_id=u.id WHERE u.id=?
    """,(rs,n)->new FriendProfile(peer,name,rs.getObject(1,java.time.LocalDate.class),
         rs.getBigDecimal(2)),peer);
 }

 public record Identification(SocialIdentityQuery.Person person, String action, UUID relationshipId, CoachingQrUseCase.Connection connection) {}
 @Transactional(readOnly=true)
 public Identification identify(UUID actor,UUID peer) {
  requireActive(actor);
  requireActive(peer);
  if (blocked(actor,peer,false)) throw new Failure("SOCIAL_QR_NOT_FOUND",404);
  var target = identities.person(peer);
  boolean trainer = identities.person(actor).canCoach();
  if (trainer && target.canCoach()) throw new Failure("SOCIAL_ROLE_UNSUPPORTED",403);
  if (!trainer && !target.canCoach()) {
   requireStudents(List.of(actor, peer));
   return new Identification(target, "FRIEND", null, null);
  }

  // A dual-role learner can reopen this exact pair without qualifying for new connections.
  UUID studentId = trainer ? peer : actor;
  UUID trainerId = trainer ? actor : peer;
  var current = coachingQr.connection(actor, studentId, trainerId);
  if (current.relationshipId() == null && !studentOnly(studentId)) throw new Failure("SOCIAL_ROLE_UNSUPPORTED",403);
  return new Identification(target, trainer ? "INVITE" : "REQUEST", current.relationshipId(), current);
 }

 public record Connection(UUID id,SocialIdentityQuery.Person person,String status,boolean incoming,boolean blockedByMe,long version) {}
 public record Contact(UUID userId,String commandKey) {}
 public record Decision(String action,long expectedVersion,String commandKey) {}
 public record Open(UUID userId,String commandKey) {}
 public record Send(String body,String commandKey,UUID replyToMessageId) {
  public Send(String body,String commandKey) { this(body,commandKey,null); }
 }
 public record Leave(String commandKey) {}
 public record LeaveResult(boolean left) {}
 public record MessagePage(List<Message> items, int page, boolean hasMore, String nextCursor) {}
 public record Message(UUID id,UUID senderId,String senderName,String body,String sentAt,int readCount,int recipientCount,String contentKind,boolean revoked,UUID replyToMessageId) {}
 public record Member(UUID id,String displayName,boolean canCoach) {}
 public record Thread(UUID id,String kind,String title,List<Member> members,boolean sendAllowed,String updatedAt,String lastMessage,Instant lastMessageAt,int unread) {}
 public record Page<T>(List<T> items,int page,boolean hasMore,String nextCursor) {
  public Page(List<T> items,int page,boolean hasMore){this(items,page,hasMore,null);}
 }
 public record Qr(String publicCode,String qrUri) {}
 public record Resolve(String raw) {}
 public record Changed(Set<UUID> recipients) {}
 public static class Failure extends RuntimeException {public final String code;public final int status;public Failure(String c,int s){super(c);code=c;status=s;}}
 private final JdbcTemplate db;private final AccountErasureFence accounts;private final SocialIdentityQuery identities;private final ObjectMapper json;private final AuditService audit;private final ApplicationEventPublisher events;
 private final CoachingQrUseCase coachingQr;
 private final ChatNotificationWriter notifications;
 public SocialChatService(ChatNotificationWriter notifications,CoachingQrUseCase coachingQr,JdbcTemplate db,AccountErasureFence accounts,SocialIdentityQuery identities,ObjectMapper json,AuditService audit,ApplicationEventPublisher events){this.notifications=notifications;this.coachingQr=coachingQr;this.db=db;this.accounts=accounts;this.identities=identities;this.json=json;this.audit=audit;this.events=events;}
 public boolean active(UUID actor){return accounts.isActiveWithoutErasure(actor);}
 private void requireActive(UUID id){if(id==null||!active(id))throw new Failure("SOCIAL_ACCOUNT_UNAVAILABLE",403);}
 private void lockUsers(Collection<UUID> ids){for(UUID id:ids.stream().distinct().sorted(Comparator.comparing(UUID::toString)).toList()){db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))","social-user:"+id);if(!accounts.lockActiveWithoutErasure(id))throw new Failure("SOCIAL_ACCOUNT_UNAVAILABLE",403);}}
 private List<UUID> pair(UUID a,UUID b){if(a==null||b==null||a.equals(b))throw new Failure("SOCIAL_INVALID_TARGET",400);return List.of(a,b).stream().sorted(Comparator.comparing(UUID::toString)).toList();}
 private UUID connectionId(UUID a,UUID b){var p=pair(a,b);var ids=db.query("SELECT id FROM fitness.social_connections WHERE user_low=? AND user_high=?",(r,n)->r.getObject(1,UUID.class),p.get(0),p.get(1));return ids.isEmpty()?null:ids.getFirst();}
 private Map<String,Object> connectionRow(UUID id){var rows=db.queryForList("SELECT * FROM fitness.social_connections WHERE id=?",id);if(rows.isEmpty())throw new Failure("SOCIAL_CONNECTION_NOT_FOUND",404);return rows.getFirst();}
 private Connection connection(UUID actor,UUID id){var r=connectionRow(id);UUID low=(UUID)r.get("user_low"),high=(UUID)r.get("user_high");if(!actor.equals(low)&&!actor.equals(high))throw new Failure("SOCIAL_CONNECTION_NOT_FOUND",404);return new Connection(id,identities.person(actor.equals(low)?high:low),(String)r.get("status"),!actor.equals(r.get("requested_by")),actor.equals(r.get("blocked_by")),((Number)r.get("version")).longValue());}
 @Transactional public List<Connection> connections(UUID actor){
  requireActive(actor);
  var rows = db.queryForList("""
    SELECT c.* FROM fitness.social_connections c
    WHERE (c.user_low=? OR c.user_high=?)
      AND (c.status='ACCEPTED' OR (c.status='BLOCKED' AND c.blocked_by=?)
           OR
    """ + ChatPreviews.ELIGIBLE_PENDING + """
    )
    ORDER BY c.updated_at DESC,c.id
    """,actor,actor,actor);
  var peerIds=rows.stream().map(r->(UUID)r.get(actor.equals(r.get("user_low"))?"user_high":"user_low")).toList();
  var people=identities.persons(peerIds);
  return rows.stream().map(r->{UUID peer=(UUID)r.get(actor.equals(r.get("user_low"))?"user_high":"user_low");return new Connection((UUID)r.get("id"),people.get(peer),(String)r.get("status"),!actor.equals(r.get("requested_by")),actor.equals(r.get("blocked_by")),((Number)r.get("version")).longValue());}).toList();
 }
 private void requireFriendPair(List<UUID> pair) {
  if (!Boolean.TRUE.equals(db.queryForObject(
      "SELECT " + ChatPreviews.FRIEND_PAIR + " FROM (VALUES (?::uuid,?::uuid)) c(user_low,user_high)",
      Boolean.class, pair.get(0),pair.get(1)))) throw new Failure("SOCIAL_ROLE_UNSUPPORTED",403);
 }

 @Transactional(readOnly=true)
 public List<SocialIdentityQuery.Person> search(UUID actor,String query) {
  requireActive(actor);
  var people=identities.search(query);
  if (people.isEmpty()) return List.of();
  UUID[] ids=people.stream().map(SocialIdentityQuery.Person::id).toArray(UUID[]::new);
  var eligible=new HashSet<>(db.queryForList("""
      SELECT c.user_high FROM (SELECT ?::uuid AS user_low,unnest(?::uuid[]) AS user_high) c
      WHERE c.user_low<>c.user_high AND NOT EXISTS (
         SELECT FROM fitness.social_connections sc WHERE sc.status='BLOCKED'
           AND sc.user_low=least(c.user_low,c.user_high) AND sc.user_high=greatest(c.user_low,c.user_high))
      AND
      """ + ChatPreviews.FRIEND_PAIR,UUID.class,actor,ids));
  return people.stream().filter(p->eligible.contains(p.id())).toList();
 }
 @Transactional public Connection request(UUID actor,Contact c){if(c==null)throw new Failure("VALIDATION_FAILED",400);var p=pair(actor,c.userId());lockUsers(p);requireFriendPair(p);return command(actor,c.commandKey(),List.of("REQUEST",c.userId()),Connection.class,()->{
  UUID id=connectionId(actor,c.userId());if(id==null){id=UUID.randomUUID();db.update("INSERT INTO fitness.social_connections(id,user_low,user_high,requested_by,status) VALUES (?,?,?,?,'PENDING')",id,p.get(0),p.get(1),actor);}else{var row=connectionRow(id);String status=(String)row.get("status");if(status.equals("BLOCKED"))throw new Failure("SOCIAL_CONNECTION_UNAVAILABLE",403);if(status.equals("ACCEPTED")||status.equals("PENDING"))return connection(actor,id);db.update("UPDATE fitness.social_connections SET status='PENDING',requested_by=?,version=version+1,updated_at=clock_timestamp() WHERE id=?",actor,id);}
  notifications.invitation(c.userId(),id,connection(actor,id).version());
  changed(Set.copyOf(p),actor,"SOCIAL_REQUESTED",id);return connection(actor,id);
 });}
 @Transactional public Connection decide(UUID actor,UUID id,Decision c){requireActive(actor);if(c==null||c.action()==null)throw new Failure("VALIDATION_FAILED",400);var initial=connectionRow(id);var users=pair((UUID)initial.get("user_low"),(UUID)initial.get("user_high"));if(!users.contains(actor))throw new Failure("SOCIAL_CONNECTION_NOT_FOUND",404);lockUsers(users);
  return command(actor,c.commandKey(),Arrays.asList("DECIDE",id,c.action(),c.expectedVersion()),Connection.class,()->{var row=connectionRow(id);if(((Number)row.get("version")).longValue()!=c.expectedVersion())throw new Failure("SOCIAL_VERSION_CONFLICT",409);String status=(String)row.get("status");boolean initiator=actor.equals(row.get("requested_by"));String next=switch(c.action()){
   case "ACCEPT"->{requireFriendPair(users);if(!status.equals("PENDING")||initiator)throw new Failure("SOCIAL_DECISION_DENIED",403);yield "ACCEPTED";}
   case "REJECT"->{if(!status.equals("PENDING")||initiator)throw new Failure("SOCIAL_DECISION_DENIED",403);yield "REJECTED";}
   case "CANCEL"->{if(!status.equals("PENDING")||!initiator)throw new Failure("SOCIAL_DECISION_DENIED",403);yield "CANCELLED";}
   case "REMOVE"->{if(!status.equals("ACCEPTED"))throw new Failure("SOCIAL_STATE_CONFLICT",409);yield "CANCELLED";}
   case "BLOCK"->{if(status.equals("BLOCKED")&&!actor.equals(row.get("blocked_by")))throw new Failure("SOCIAL_DECISION_DENIED",403);yield "BLOCKED";}
   case "UNBLOCK"->{
    if(!status.equals("BLOCKED")||!actor.equals(row.get("blocked_by")))throw new Failure("SOCIAL_DECISION_DENIED",403);
    yield Boolean.TRUE.equals(row.get("blocked_as_friends")) ? "ACCEPTED" : "CANCELLED";
   }
   default->throw new Failure("VALIDATION_FAILED",400);};
   if (next.equals(status)) return connection(actor,id);
   db.update("""
     UPDATE fitness.social_connections SET status=?,blocked_by=?,blocked_as_friends=?,
       version=version+1,updated_at=clock_timestamp() WHERE id=?
     """,next,next.equals("BLOCKED")?actor:null,next.equals("BLOCKED") && status.equals("ACCEPTED"),id);
   if(status.equals("PENDING"))notifications.closeInvitation(id);
   changed(Set.copyOf(users),actor,"SOCIAL_"+c.action(),id);return connection(actor,id);
  });
 }
 private void friends(UUID a,UUID b){UUID id=connectionId(a,b);if(id==null||!"ACCEPTED".equals(connectionRow(id).get("status")))throw new Failure("SOCIAL_FRIENDSHIP_REQUIRED",403);}
 @Transactional public Qr qr(UUID actor){requireActive(actor);lockUsers(List.of(actor));var rows=db.query("SELECT public_code FROM fitness.social_qr_codes WHERE user_id=?",(r,n)->r.getString(1),actor);String code;if(rows.isEmpty()){byte[] bytes=new byte[24];new SecureRandom().nextBytes(bytes);code=HexFormat.of().formatHex(bytes);db.update("INSERT INTO fitness.social_qr_codes(user_id,public_code) VALUES (?,?)",actor,code);}else code=rows.getFirst();return new Qr(code,"gymstar://social?v=1&code="+code);}
 @Transactional(readOnly=true) public SocialIdentityQuery.Person resolve(UUID actor,Resolve c){requireActive(actor);String raw=c==null?"":c.raw();String code=raw==null?"":raw.trim();if(code.startsWith("gymstar://social?v=1&code="))code=code.substring("gymstar://social?v=1&code=".length());if(!code.matches("[0-9a-f]{48}"))throw new Failure("SOCIAL_QR_INVALID",400);var ids=db.query("SELECT user_id FROM fitness.social_qr_codes WHERE public_code=?",(r,n)->r.getObject(1,UUID.class),code);if(ids.isEmpty())throw new Failure("SOCIAL_QR_NOT_FOUND",404);UUID target=ids.getFirst();requireActive(target);if(target.equals(actor))throw new Failure("SOCIAL_INVALID_TARGET",400);UUID relation=connectionId(actor,target);if(relation!=null&&Boolean.TRUE.equals(db.queryForObject("SELECT status='BLOCKED' FROM fitness.social_connections WHERE id=?",Boolean.class,relation)))throw new Failure("SOCIAL_QR_NOT_FOUND",404);return identities.person(target);}
 @Transactional public Thread open(UUID actor,Open c){if(c==null)throw new Failure("VALIDATION_FAILED",400);lockUsers(pair(actor,c.userId()));friends(actor,c.userId());return command(actor,c.commandKey(),List.of("OPEN",c.userId()),Thread.class,()->{UUID pairId=connectionId(actor,c.userId());var ids=db.query("SELECT conversation_id FROM fitness.social_chat_threads WHERE pair_id=?",(r,n)->r.getObject(1,UUID.class),pairId);UUID id;if(ids.isEmpty()){id=UUID.randomUUID();db.update("INSERT INTO fitness.conversations(id,conversation_type,created_by) VALUES (?,'DIRECT_SOCIAL',?)",id,actor);db.update("INSERT INTO fitness.social_chat_threads(conversation_id,kind,owner_id,pair_id) VALUES (?,'DIRECT',?,?)",id,actor,pairId);for(UUID member:List.of(actor,c.userId()))db.update("INSERT INTO fitness.conversation_members(conversation_id,user_id) VALUES (?,?)",id,member);changed(Set.of(actor,c.userId()),actor,"SOCIAL_THREAD_OPENED",id);}else id=ids.getFirst();return thread(actor,id);});}
 private List<UUID> memberIds(UUID id){return db.query("SELECT m.user_id FROM fitness.conversation_members m JOIN fitness.social_chat_threads t ON t.conversation_id=m.conversation_id WHERE m.conversation_id=? AND m.left_at IS NULL ORDER BY m.user_id",(r,n)->r.getObject(1,UUID.class),id);}
 // Keep this predicate inside the page query, before LIMIT and unread/preview projection.
 static final String VISIBLE = """
   AND (t.kind='GROUP' OR (m.user_id IN (sc.user_low,sc.user_high)
        AND (sc.status='ACCEPTED' OR (sc.status='BLOCKED' AND sc.blocked_as_friends))))
   """;

 void member(UUID actor,UUID id) {
  requireActive(actor);
  if (db.queryForList("""
     SELECT m.user_id FROM fitness.conversation_members m
     JOIN fitness.social_chat_threads t ON t.conversation_id=m.conversation_id
     LEFT JOIN fitness.social_connections sc ON sc.id=t.pair_id
     WHERE m.user_id=? AND m.conversation_id=? AND m.left_at IS NULL
     """ + VISIBLE, UUID.class,actor,id).isEmpty()) throw new Failure("SOCIAL_THREAD_NOT_FOUND",404);
 }

 void checkDirectRevocation(UUID actor,UUID id) {
  // Group authors retain the existing ability to revoke after leaving.
  if (lockDirectPair(id)) member(actor,id);
 }

 private boolean lockDirectPair(UUID id) {
  // A share uses REPEATABLE READ. Lock the actual row too so a stale snapshot
  // cannot authorize a write after a concurrent decision commits.
  return !db.queryForList("""
    SELECT sc.id FROM fitness.social_connections sc
    JOIN fitness.social_chat_threads t ON t.pair_id=sc.id
    WHERE t.conversation_id=? FOR UPDATE OF sc
    """, UUID.class,id).isEmpty();
 }
 @Transactional public Thread thread(UUID actor,UUID id){member(actor,id);var r=db.queryForMap("SELECT c.title,c.updated_at,t.kind,t.pair_id FROM fitness.conversations c JOIN fitness.social_chat_threads t ON t.conversation_id=c.id WHERE c.id=?",id);var ids=memberIds(id);var people=identities.persons(ids);boolean send=ids.stream().allMatch(this::active);if("DIRECT".equals(r.get("kind")))send=send&&"ACCEPTED".equals(connectionRow((UUID)r.get("pair_id")).get("status"));String title=(String)r.get("title");if("DIRECT".equals(r.get("kind")))title=people.get(ids.stream().filter(x->!x.equals(actor)).findFirst().orElse(actor)).displayName();var summary=ChatPreviews.summaries(db,actor,List.of(id)).getOrDefault(id,ChatPreviews.EMPTY);return new Thread(id,(String)r.get("kind"),title,ids.stream().map(x->new Member(x,people.get(x).displayName(),people.get(x).canCoach())).toList(),send,((java.sql.Timestamp)r.get("updated_at")).toInstant().toString(),summary.text(),summary.sentAt(),summary.unread());}
 @Transactional(readOnly=true) public Page<Thread> threads(UUID actor,int page){return threads(actor,page,null);}

 @Transactional(readOnly=true) public Page<Thread> threads(UUID actor,int page,String cursor){
  requireActive(actor);
  if(page<0||page>10000)throw new Failure("VALIDATION_FAILED",400);
  Instant cursorTime=null;UUID cursorId=null;
  if(cursor!=null&&!cursor.isBlank()){
   try{
    String[] parts=cursor.split("\\|",-1);
    if(parts.length!=2)throw new IllegalArgumentException();
    cursorTime=Instant.parse(parts[0]);
    cursorId=UUID.fromString(parts[1]);
   }catch(RuntimeException invalid){throw new Failure("SOCIAL_CURSOR_INVALID",400);}
  }

  record ThreadRow(UUID id,String title,Instant updatedAt,String kind,String connectionStatus,
                   List<UUID> members,String lastBody,Instant lastAt,int unread) {}
  // Bound the page before collecting members or reading messages. Independent
  // projections keep the unread count independent of group size.
  String pageClause=cursorTime==null
    ? " ORDER BY c.updated_at DESC,c.id DESC LIMIT 21 OFFSET ?"
    : " AND (c.updated_at,c.id)<(?,?) ORDER BY c.updated_at DESC,c.id DESC LIMIT 21";
  String sql="""
    WITH page AS MATERIALIZED (
      SELECT c.id,c.title,c.updated_at,t.kind,sc.status AS connection_status
      FROM fitness.conversation_members m
      JOIN fitness.conversations c ON c.id=m.conversation_id
      JOIN fitness.social_chat_threads t ON t.conversation_id=c.id
      LEFT JOIN fitness.social_connections sc ON sc.id=t.pair_id
      WHERE m.user_id=? AND m.left_at IS NULL
    """ + VISIBLE + pageClause + """
    )
    SELECT p.*,
      ARRAY(SELECT cm.user_id FROM fitness.conversation_members cm
            WHERE cm.conversation_id=p.id AND cm.left_at IS NULL ORDER BY cm.user_id) AS members,
      latest.body AS last_body,latest.sent_at AS last_at,coalesce(u.unread,0) AS unread
    FROM page p
    LEFT JOIN LATERAL (
    """ + "SELECT " + ChatPreviews.LABEL + """
       AS body,m.sent_at FROM fitness.messages m WHERE m.conversation_id=p.id
       AND m.deleted_at IS NULL ORDER BY m.sent_at DESC,m.id DESC LIMIT 1
    ) latest ON true
    LEFT JOIN (
      SELECT m.conversation_id,count(*)::int AS unread
      FROM fitness.message_read_receipts rr
      JOIN fitness.messages m ON m.id=rr.message_id
      JOIN page eligible ON eligible.id=m.conversation_id
      WHERE rr.user_id=? AND rr.read_at IS NULL AND m.deleted_at IS NULL AND m.content_revoked_at IS NULL
      GROUP BY m.conversation_id
    ) u ON u.conversation_id=p.id
    ORDER BY p.updated_at DESC,p.id DESC
    """;
  Object[] args=cursorTime==null ? new Object[]{actor,page*20,actor}
    : new Object[]{actor,java.sql.Timestamp.from(cursorTime),cursorId,actor};
  List<ThreadRow> rows=db.query(sql,(r,n)->new ThreadRow(r.getObject("id",UUID.class),
    r.getString("title"),r.getTimestamp("updated_at").toInstant(),r.getString("kind"),
    r.getString("connection_status"),List.of((UUID[])r.getArray("members").getArray()),
    r.getString("last_body"),r.getTimestamp("last_at")==null?null:r.getTimestamp("last_at").toInstant(),r.getInt("unread")),args);
  boolean more=rows.size()>20;
  List<ThreadRow> taken=more?rows.subList(0,20):rows;
  if(taken.isEmpty())return new Page<>(List.of(),page,false,null);
  List<UUID> allMemberIds=taken.stream().flatMap(row->row.members().stream()).distinct().toList();
  Set<UUID> activeMembers=accounts.activeUserIdsWithoutErasure(allMemberIds);
  Map<UUID,SocialIdentityQuery.Person> persons=identities.persons(allMemberIds);
  List<Thread> result=new ArrayList<>(taken.size());
  for(ThreadRow r:taken){
   List<UUID> ids=r.members();
   boolean send=ids.stream().allMatch(activeMembers::contains);
   if("DIRECT".equals(r.kind()))send=send&&"ACCEPTED".equals(r.connectionStatus());
   String title=r.title();
   if("DIRECT".equals(r.kind())){
    UUID peerId=ids.stream().filter(x->!x.equals(actor)).findFirst().orElse(actor);
    var p=persons.get(peerId);
    title=p!=null?p.displayName():"Người dùng";
   }
   List<Member> members=ids.stream().map(uid->{
    var p=persons.get(uid);
    return new Member(uid,p!=null?p.displayName():"Người dùng",p!=null&&p.canCoach());
   }).toList();
   result.add(new Thread(r.id(),r.kind(),title,members,send,r.updatedAt().toString(),
     r.lastBody(),r.lastAt(),r.unread()));
  }
  String next=more&&!result.isEmpty()?result.getLast().updatedAt()+"|"+result.getLast().id():null;
  return new Page<>(List.copyOf(result),page,more,next);
 }
 private Message message(UUID id){var r=db.queryForMap("SELECT id,sender_id,body,sent_at,content_kind,content_revoked_at,reply_to_message_id FROM fitness.messages WHERE id=?",id);UUID sender=(UUID)r.get("sender_id");int total=db.queryForObject("SELECT count(*) FROM fitness.message_read_receipts WHERE message_id=?",Integer.class,id);int read=db.queryForObject("SELECT count(*) FROM fitness.message_read_receipts WHERE message_id=? AND read_at IS NOT NULL",Integer.class,id);return new Message(id,sender,sender==null?"Tài khoản đã xóa":identities.person(sender).displayName(),(String)r.get("body"),((java.sql.Timestamp)r.get("sent_at")).toInstant().toString(),read,total,(String)r.get("content_kind"),r.get("content_revoked_at")!=null,(UUID)r.get("reply_to_message_id"));}
 @Transactional public MessagePage messages(UUID actor, UUID id, int page, String cursor) {
  member(actor, id);
  if (page < 0 || page > 10000 || (page != 0 && cursor == null)) throw new Failure("VALIDATION_FAILED", 400);
  record RawMsg(UUID id,UUID senderId,String body,Instant sentAt,String contentKind,boolean revoked,UUID replyToMessageId) {}
  String select = "SELECT id,sender_id,body,sent_at,content_kind,content_revoked_at,reply_to_message_id FROM fitness.messages WHERE conversation_id=? AND deleted_at IS NULL ";
  String order = " ORDER BY sent_at DESC,id DESC LIMIT 31";
  List<RawMsg> raw;
  if (cursor == null) {
   raw = db.query(select + order, (r,n) -> new RawMsg(r.getObject("id",UUID.class),r.getObject("sender_id",UUID.class),
     r.getString("body"),r.getTimestamp("sent_at").toInstant(),r.getString("content_kind"),r.getTimestamp("content_revoked_at")!=null,r.getObject("reply_to_message_id",UUID.class)), id);
  } else {
   try {
    String[] parts = cursor.split("[|]", -1);
    if (parts.length != 3 || !id.equals(UUID.fromString(parts[0]))) throw new IllegalArgumentException();
    var time = java.sql.Timestamp.from(Instant.parse(parts[1]));
    var lastId = UUID.fromString(parts[2]);
    raw = db.query(select + "AND (sent_at,id)<(?,?)" + order,
      (r,n) -> new RawMsg(r.getObject("id",UUID.class),r.getObject("sender_id",UUID.class),
        r.getString("body"),r.getTimestamp("sent_at").toInstant(),r.getString("content_kind"),r.getTimestamp("content_revoked_at")!=null,r.getObject("reply_to_message_id",UUID.class)),
      id, time, lastId);
   } catch (IllegalArgumentException | java.time.DateTimeException invalid) {
    throw new Failure("SOCIAL_CURSOR_INVALID", 400);
   }
  }
  boolean more = raw.size() > 30;
  List<RawMsg> taken = more ? raw.subList(0, 30) : raw;
  if (taken.isEmpty()) return new MessagePage(List.of(), page, false, null);

  UUID[] msgIds = taken.stream().map(RawMsg::id).toArray(UUID[]::new);
  Map<UUID,int[]> countsByMsg = new HashMap<>();
  db.query("""
    SELECT message_id,count(*)::int AS total_cnt,count(read_at)::int AS read_cnt
    FROM fitness.message_read_receipts
    WHERE message_id = ANY(?)
    GROUP BY message_id
    """, rs -> { countsByMsg.put(rs.getObject("message_id",UUID.class),
        new int[]{rs.getInt("read_cnt"), rs.getInt("total_cnt")}); }, (Object) msgIds);

  Set<UUID> senderIds = taken.stream().map(RawMsg::senderId).filter(Objects::nonNull).collect(java.util.stream.Collectors.toSet());
  Map<UUID,String> senders = identities.displayNames(senderIds);

  List<Message> items = new ArrayList<>(taken.size());
  for (RawMsg m : taken) {
   int[] counts = countsByMsg.get(m.id());
   int read = counts != null ? counts[0] : 0;
   int total = counts != null ? counts[1] : 0;
   String senderName = m.senderId() == null ? "Tài khoản đã xóa"
     : senders.getOrDefault(m.senderId(),"Người dùng");
   items.add(new Message(m.id(), m.senderId(), senderName, m.body(), m.sentAt().toString(),
     read, total, m.contentKind(), m.revoked(),m.replyToMessageId()));
  }
  String next = more ? id + "|" + items.getLast().sentAt() + "|" + items.getLast().id() : null;
  return new MessagePage(List.copyOf(items),page,more,next);
 }
 @Transactional public Message send(UUID actor,UUID id,Send c){return sendContent(actor,id,c,null);}

 Message sendContent(UUID actor,UUID id,Send c,String fingerprint){if(c==null||c.body()==null||c.body().isBlank()||c.body().length()>4000)throw new Failure("VALIDATION_FAILED",400);member(actor,id);var recipients=memberIds(id);lockUsers(recipients);lockDirectPair(id);db.queryForList("SELECT id FROM fitness.conversations WHERE id=? FOR UPDATE",id);member(actor,id);if(!thread(actor,id).sendAllowed())throw new Failure("SOCIAL_SEND_DENIED",403);return command(actor,c.commandKey(),fingerprint!=null?List.of("CONTENT",id,fingerprint):
    c.replyToMessageId()==null?List.of("SEND",id,c.body().trim()):List.of("REPLY",id,c.body().trim(),c.replyToMessageId()),Message.class,()->{
  if(!ChatReplies.available(db,id,c.replyToMessageId())) throw new Failure("CHAT_REPLY_NOT_AVAILABLE",409);
  UUID msg=UUID.randomUUID();
  db.update("INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type,body,status,reply_to_message_id) VALUES (?,?,?,'TEXT',?,'SENT',?)",
    msg,id,actor,c.body().trim(),c.replyToMessageId());
  for(UUID user:recipients)if(!user.equals(actor)){
    db.update("INSERT INTO fitness.message_read_receipts(message_id,user_id) VALUES (?,?)",msg,user);
    notifications.messageCommitted(user,msg,null,null,null);
  }
  db.update("UPDATE fitness.conversations SET updated_at=clock_timestamp() WHERE id=?",id);changed(Set.copyOf(recipients),actor,"SOCIAL_MESSAGE_SENT",msg);return message(msg);});}
 @Transactional public Map<String,Boolean> read(UUID actor,UUID id){return read(actor,id,null);}
 @Transactional public Map<String,Boolean> read(UUID actor,UUID id,UUID through){lockDirectPair(id);member(actor,id);db.update("UPDATE fitness.message_read_receipts rr SET delivered_at=coalesce(rr.delivered_at,clock_timestamp()),read_at=coalesce(rr.read_at,clock_timestamp()) FROM fitness.messages m WHERE m.id=rr.message_id AND m.conversation_id=? AND rr.user_id=? AND rr.read_at IS NULL AND (?::uuid IS NULL OR (m.sent_at,m.id)<=(SELECT sent_at,id FROM fitness.messages WHERE id=? AND conversation_id=?))",id,actor,through,through,id);events.publishEvent(new Changed(Set.copyOf(memberIds(id))));return Map.of("read",true);}
 @Transactional public LeaveResult leave(UUID actor, UUID id, Leave request) {
  lockUsers(List.of(actor));
  String key = request == null || request.commandKey() == null ? "leave:"+id : request.commandKey();
  return command(actor,key,List.of("LEAVE",id),LeaveResult.class,() -> {
   db.queryForList("SELECT id FROM fitness.conversations WHERE id=? FOR UPDATE",id);
   member(actor,id);
   String kind = db.queryForObject("SELECT kind FROM fitness.social_chat_threads WHERE conversation_id=?",String.class,id);
   if (!"GROUP".equals(kind)) throw new Failure("SOCIAL_GROUP_REQUIRED",400);
   var recipients = Set.copyOf(memberIds(id));
   db.update("UPDATE fitness.conversation_members SET left_at=clock_timestamp() WHERE conversation_id=? AND user_id=? AND left_at IS NULL",id,actor);
   changed(recipients,actor,"SOCIAL_GROUP_LEFT",id);
   return new LeaveResult(true);
  });
 }
 private void changed(Set<UUID> recipients,UUID actor,String action,UUID target){audit.recordAudit(AuditRecord.builder().actorUserId(actor).action(action).targetType("SOCIAL_CHAT").targetId(target).occurredAt(Instant.now()).build());events.publishEvent(new Changed(recipients));}
 private <T> T command(UUID actor,String key,Object body,Class<T> type,Supplier<T> work) {
  if(key==null||!key.matches("[A-Za-z0-9:_-]{1,120}")) throw new Failure("VALIDATION_FAILED",400);
  db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))","social-command:"+actor+":"+key);
  String request=json.writeValueAsString(body);
  var prior=db.queryForList("""
    SELECT request_json::text,response_json::text FROM fitness.social_chat_commands
    WHERE actor_id=? AND command_key=?
    """,actor,key);
  if(!prior.isEmpty()) {
   var row=prior.getFirst();
   if(!json.readTree(request).equals(json.readTree((String)row.get("request_json"))))
    throw new Failure("SOCIAL_COMMAND_CONFLICT",409);
   return replay(actor,type,(String)row.get("response_json"));
  }
  T result=work.get();
  db.update("""
    INSERT INTO fitness.social_chat_commands(actor_id,command_key,request_json,response_json)
    VALUES (?,?,?::jsonb,?::jsonb)
    """,actor,key,request,json.writeValueAsString(result));
  return result;
 }

 // Receipts deduplicate writes. Rebuild sensitive responses under current permissions.
 private <T> T replay(UUID actor, Class<T> type, String response) {
  T prior=json.readValue(response,type);
  if (prior instanceof Thread t) return type.cast(thread(actor,t.id()));
  if (prior instanceof Message m) return type.cast(message(m.id()));
  if (prior instanceof Connection c) {
   var current=connection(actor,c.id());
   if (current.version()!=c.version()) throw new Failure("SOCIAL_VERSION_CONFLICT",409);
   return type.cast(current);
  }
  return prior;
 }
}
