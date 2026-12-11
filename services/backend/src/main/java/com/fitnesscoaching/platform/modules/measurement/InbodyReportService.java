package com.fitnesscoaching.platform.modules.measurement;

import com.fitnesscoaching.platform.common.concurrency.SubjectSourceLock;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.audit.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.JsonNode;
import java.time.*;import java.util.*;

/** Immutable transcription of an owner's report. It does not rewrite Measurement history. */
@Service public class InbodyReportService implements InbodyReportCommandPort {
 public record Save(long expectedVersion,String commandKey,Map<String,String> fields,List<Map<String,String>> history) {}
 public record Report(UUID id,long version,Map<String,String> fields,List<Map<String,String>> history,String savedAt) {}
 public static class Failure extends RuntimeException {public final String code;public final int status;public Failure(String c,int s){super(c);code=c;status=s;}}
 private final JdbcTemplate db;private final AccountErasureFence accounts;private final ObjectMapper json;private final AuditService audit;private final Map<String,JsonNode> schema=new LinkedHashMap<>();
 public InbodyReportService(JdbcTemplate db,AccountErasureFence accounts,ObjectMapper json,AuditService audit)throws java.io.IOException{this.db=db;this.accounts=accounts;this.json=json;this.audit=audit;try(var stream=new ClassPathResource("inbody-field-schema.json").getInputStream()){for(var field:json.readTree(stream))schema.put(field.path("key").asText(),field);}}
 private void active(UUID id){if(!accounts.isActiveWithoutErasure(id))throw new Failure("INBODY_ACCESS_DENIED",403);}
 @Transactional(readOnly=true) public Report latest(UUID actor){active(actor);var rows=db.query("SELECT id,version,fields::text,history::text,saved_at FROM fitness.inbody_reports WHERE owner_id=? ORDER BY version DESC LIMIT 1",(r,n)->new Report(r.getObject(1,UUID.class),r.getLong(2),json.readValue(r.getString(3),json.getTypeFactory().constructMapType(LinkedHashMap.class,String.class,String.class)),json.readValue(r.getString(4),json.getTypeFactory().constructCollectionType(List.class,json.getTypeFactory().constructMapType(LinkedHashMap.class,String.class,String.class))),r.getTimestamp(5).toInstant().toString()),actor);return rows.isEmpty()?new Report(null,0,Map.of(),List.of(),null):rows.getFirst();}
 @Transactional public Report save(UUID actor,Save c){
  if(c==null||c.expectedVersion()<0||c.commandKey()==null||!c.commandKey().matches("[A-Za-z0-9:_-]{1,120}")||c.fields()==null||c.history()==null||c.history().size()>8||c.fields().size()>schema.size())throw new Failure("INBODY_VALIDATION_FAILED",400);
  db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))","inbody-report:"+actor);if(!accounts.lockActiveWithoutErasure(actor))throw new Failure("INBODY_ACCESS_DENIED",403);SubjectSourceLock.lockStudentSources(db,actor);
  Map<String,String> fields=new TreeMap<>();for(var entry:c.fields().entrySet()){if(!schema.containsKey(entry.getKey())||entry.getValue()==null)throw new Failure("INBODY_VALIDATION_FAILED",400);String value=entry.getValue().trim();if(!value.isEmpty()){validate(schema.get(entry.getKey()),value);fields.put(entry.getKey(),value);}}
  for(String key:fields.keySet())if(key.startsWith("ref_")&&key.endsWith("_low")){String upper=fields.get(key.substring(0,key.length()-4)+"_high");if(upper!=null&&number(fields.get(key))>number(upper))throw new Failure("INBODY_VALIDATION_FAILED",400);}
  List<Map<String,String>> history=new ArrayList<>();for(var row:c.history()){if(row==null||!Set.of("at","weightKg","smmKg","pbf").containsAll(row.keySet()))throw new Failure("INBODY_VALIDATION_FAILED",400);if(row.values().stream().allMatch(v->v==null||v.isBlank()))continue;String at=row.get("at");date(at);var clean=new TreeMap<String,String>();clean.put("at",at);for(String key:List.of("weightKg","smmKg","pbf")){String value=row.get(key);if(value!=null&&!value.isBlank()){double n=number(value);if((key.equals("pbf")?n<0||n>100:n<=0))throw new Failure("INBODY_VALIDATION_FAILED",400);clean.put(key,value.trim());}}history.add(clean);}
  String request=json.writeValueAsString(new Save(c.expectedVersion(),c.commandKey(),fields,history));var prior=db.queryForList("SELECT request_json::text,response_json::text FROM fitness.inbody_report_commands WHERE owner_id=? AND command_key=?",actor,c.commandKey());if(!prior.isEmpty()){var r=prior.getFirst();if(!json.readTree(request).equals(json.readTree((String)r.get("request_json"))))throw new Failure("INBODY_COMMAND_CONFLICT",409);return json.readValue((String)r.get("response_json"),Report.class);}
  var current=latest(actor);if(current.version()!=c.expectedVersion())throw new Failure("INBODY_VERSION_CONFLICT",409);
  UUID id=UUID.randomUUID();db.update("INSERT INTO fitness.inbody_reports(id,owner_id,version,fields,history) VALUES (?,?,?,?::jsonb,?::jsonb)",id,actor,current.version()+1,json.writeValueAsString(fields),json.writeValueAsString(history));Report result=latest(actor);
  db.update("INSERT INTO fitness.inbody_report_commands(owner_id,command_key,request_json,response_json) VALUES (?,?,?::jsonb,?::jsonb)",actor,c.commandKey(),request,json.writeValueAsString(result));audit.recordAudit(AuditRecord.builder().actorUserId(actor).action("INBODY_REPORT_SAVED").targetType("INBODY_REPORT").targetId(id).occurredAt(Instant.now()).build());return result;
 }
 @Override @Transactional(readOnly=true)
 public InbodyReportSnapshot latestReport(UUID ownerId){
  active(ownerId);
  var rows=db.query("SELECT id,version,fields::text,history::text,saved_at,provenance_json::text FROM fitness.inbody_reports WHERE owner_id=? ORDER BY version DESC LIMIT 1",(r,n)->new InbodyReportSnapshot(
    r.getObject(1,UUID.class),
    r.getLong(2),
    json.readValue(r.getString(3),json.getTypeFactory().constructMapType(LinkedHashMap.class,String.class,String.class)),
    json.readValue(r.getString(4),json.getTypeFactory().constructCollectionType(List.class,json.getTypeFactory().constructMapType(LinkedHashMap.class,String.class,String.class))),
    r.getTimestamp(5).toInstant().toString(),
    r.getString(6)!=null?json.readValue(r.getString(6),json.getTypeFactory().constructMapType(LinkedHashMap.class,String.class,Object.class)):Map.of()
  ),ownerId);
  return rows.isEmpty()?new InbodyReportSnapshot(null,0,Map.of(),List.of(),null,Map.of()):rows.getFirst();
 }
 @Override @Transactional
 public InbodyReportSnapshot saveConfirmedReport(UUID ownerId,long expectedVersion,String commandKey,Map<String,String> fields,List<Map<String,String>> history,Map<String,Object> provenance){
  Report saved=save(ownerId,new Save(expectedVersion,commandKey,fields,history));
  if(provenance!=null&&!provenance.isEmpty()){
   db.update("UPDATE fitness.inbody_reports SET provenance_json=COALESCE(provenance_json,?::jsonb) WHERE id=? AND owner_id=?",json.writeValueAsString(provenance),saved.id(),ownerId);
  }
  return latestReport(ownerId);
 }
 private void validate(JsonNode field,String value){String type=field.path("type").asText();if(type.equals("number")){double n=number(value);if(!field.path("signed").asBoolean(false)&&n<0||field.path("positive").asBoolean(false)&&n<=0||field.has("max")&&n>field.path("max").asDouble())throw new Failure("INBODY_VALIDATION_FAILED",400);}else if(type.equals("select")){boolean found=false;for(var option:field.path("options"))if(option.get(0).asText().equals(value))found=true;if(!found)throw new Failure("INBODY_VALIDATION_FAILED",400);}else if(type.equals("datetime-local"))date(value);else if(value.length()>field.path("maxLength").asInt(100))throw new Failure("INBODY_VALIDATION_FAILED",400);}
 private static double number(String value){if(value==null||!value.trim().matches("[+-]?\\d+(?:[.,]\\d+)?"))throw new Failure("INBODY_VALIDATION_FAILED",400);double n=Double.parseDouble(value.trim().replace(',','.'));if(!Double.isFinite(n))throw new Failure("INBODY_VALIDATION_FAILED",400);return n;}
 private static void date(String value){try{if(value==null||!value.matches("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}"))throw new IllegalArgumentException();LocalDateTime.parse(value);}catch(RuntimeException invalid){throw new Failure("INBODY_VALIDATION_FAILED",400);}}
}
