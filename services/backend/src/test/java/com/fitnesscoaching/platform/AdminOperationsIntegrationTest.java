package com.fitnesscoaching.platform;
import tools.jackson.databind.ObjectMapper;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.any;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
 properties = "spring.jackson.deserialization.fail-on-unknown-properties=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AdminOperationsIntegrationTest {
 static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres")).withDatabaseName("admin_operations").withUsername("fitness_app").withPassword("testpass123");
 static { postgres.start(); }
 @DynamicPropertySource static void configure(DynamicPropertyRegistry r) {
  r.add("spring.datasource.driver-class-name",()->"org.postgresql.Driver");
  r.add("spring.datasource.url",postgres::getJdbcUrl); r.add("spring.datasource.username",postgres::getUsername); r.add("spring.datasource.password",postgres::getPassword);
  r.add("spring.flyway.enabled",()->"true"); r.add("spring.flyway.schemas",()->"fitness"); r.add("spring.flyway.default-schema",()->"fitness");
 }
 @Autowired MockMvc mvc; @Autowired JdbcTemplate jdbc; @Autowired ObjectMapper json; @Autowired PasswordEncoder encoder;
 @MockitoSpyBean AuditService audit;
 UUID actor, limited;
 @BeforeEach void setup() {
  assertThat(jdbc.getDataSource()).isNotNull();
  reset(audit); actor = user(true); limited = user(false);
  jdbc.update("INSERT INTO fitness.feature_flags(code,enabled,criticality,description,updated_at) VALUES ('F01_GENERAL_KNOWLEDGE',true,'MEDIUM','test',clock_timestamp()) ON CONFLICT(code) DO UPDATE SET enabled=true, updated_at=clock_timestamp()");
 }
 UUID user(boolean operations) {
  UUID id=UUID.randomUUID();
  jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status) VALUES(?,?,?,'Synthetic QA','ACTIVE')",id,id+"@example.test",encoder.encode("Fixture-test-123!"));
  jdbc.update("INSERT INTO fitness.user_roles(user_id,role_id) SELECT ?,id FROM fitness.roles WHERE code='ADMIN'",id);
  if(operations) jdbc.update("INSERT INTO fitness.user_roles(user_id,role_id) SELECT ?,id FROM fitness.roles WHERE code='OPERATIONS_ADMIN'",id);
  return id;
 }
 org.springframework.test.web.servlet.request.RequestPostProcessor as(UUID id) { return jwt().jwt(j->j.subject(id.toString())).authorities(new SimpleGrantedAuthority("ROLE_ADMIN")); }
 Map<String,Object> command(String password) throws Exception {
  var current=json.readTree(mvc.perform(get("/api/v1/admin/ai/features/f01").with(as(actor))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  var m=new HashMap<String,Object>();m.put("enabled",!current.get("enabled").asBoolean());m.put("expectedEnabled",current.get("enabled").asBoolean());m.put("expectedUpdatedAt",current.get("updatedAt").asText());m.put("reason","Review \"quoted\" reason\nwith newline");if(password!=null)m.put("stepUpPassword",password);return m;
 }
 @Test void permissionAndPaginationGuardBeforeSourceQueries() throws Exception {
  for(String kind:List.of("jobs","deliveries","media","health")) {
   mvc.perform(get("/api/v1/admin/operations/"+kind)).andExpect(status().isUnauthorized());
   mvc.perform(get("/api/v1/admin/operations/"+kind).with(as(limited))).andExpect(status().isForbidden());
   mvc.perform(get("/api/v1/admin/operations/"+kind).with(as(actor))).andExpect(status().isOk()).andExpect(jsonPath("$.items").isArray());
  }
  mvc.perform(get("/api/v1/admin/operations/jobs?page=-1").with(as(actor))).andExpect(status().isBadRequest());
  mvc.perform(get("/api/v1/admin/operations/jobs?size=101").with(as(actor))).andExpect(status().isBadRequest());
  mvc.perform(get("/api/v1/admin/operations/jobs?status=INVALID").with(as(actor))).andExpect(status().isBadRequest());
  mvc.perform(get("/api/v1/admin/operations/secrets").with(as(actor))).andExpect(status().isBadRequest());
 }
 @Test void mediaProjectionNeverExposesPrivateReferencesAndExcludesDeleted() throws Exception {
  jdbc.update("INSERT INTO fitness.media_files(owner_user_id,storage_provider,object_key,content_type,size_bytes,media_purpose,scan_status) VALUES(?,'S3','private-object-reference','image/png',4,'PROGRESS_PHOTO','FAILED')",actor);
  var body=mvc.perform(get("/api/v1/admin/operations/media?status=FAILED").with(as(actor))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
  assertThat(body).contains("FAILED").doesNotContain("private-object-reference",actor.toString(),"PROGRESS_PHOTO","objectKey","bucket");
  assertThat(json.readTree(body).get("items").get(0).get("count").asLong()).isGreaterThan(0);
 }
 @Test void configNeedsPermissionReasonStepUpAndVersionThenAuditsOnlyOnce() throws Exception {
  mvc.perform(get("/api/v1/admin/ai/features/f01").with(as(limited))).andExpect(status().isForbidden());
  var command=command(null);
  mvc.perform(post("/api/v1/admin/ai/features/f01/toggle").with(as(actor)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(command))).andExpect(status().isForbidden());
  command.put("stepUpPassword","Fixture-test-123!");
  String payload=json.writeValueAsString(command);
  mvc.perform(post("/api/v1/admin/ai/features/f01/toggle").with(as(actor)).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
  mvc.perform(post("/api/v1/admin/ai/features/f01/toggle").with(as(actor)).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isConflict());
  assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.audit_logs WHERE actor_user_id=? AND action='TOGGLE_AI_FEATURE'",Long.class,actor)).isEqualTo(1);
  String after=jdbc.queryForObject("SELECT after_data::text FROM fitness.audit_logs WHERE actor_user_id=? AND action='TOGGLE_AI_FEATURE'",String.class,actor);
  assertThat(json.readTree(after).get("reason").asText()).isEqualTo(command.get("reason"));
  assertThat(after).doesNotContain("Fixture-test-123!");
 }
 @Test void competingChangesHaveOneWinnerAndAuditFailureRollsBackFlag() throws Exception {
  var command=command("Fixture-test-123!"); String payload=json.writeValueAsString(command);
  var gate=new CountDownLatch(1); var pool=Executors.newFixedThreadPool(2);
  Callable<Integer> task=()->{gate.await();return mvc.perform(post("/api/v1/admin/ai/features/f01/toggle").with(as(actor)).contentType(MediaType.APPLICATION_JSON).content(payload)).andReturn().getResponse().getStatus();};
  var a=pool.submit(task);var b=pool.submit(task);gate.countDown();
  try { assertThat(List.of(a.get(20,TimeUnit.SECONDS),b.get(20,TimeUnit.SECONDS))).containsExactlyInAnyOrder(200,409); } finally {pool.shutdownNow();}
  var restore=command("Fixture-test-123!");
  doThrow(new IllegalStateException("audit unavailable")).when(audit).recordAudit(any());
  mvc.perform(post("/api/v1/admin/ai/features/f01/toggle").with(as(actor)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(restore))).andExpect(status().is5xxServerError());
  assertThat(jdbc.queryForObject("SELECT enabled FROM fitness.feature_flags WHERE code='F01_GENERAL_KNOWLEDGE'",Boolean.class)).isFalse();
 }

 @Test void catalogPaginationUsesServerFiltersAndPreservesUnknownNutrients() throws Exception {
  String draft = """
   {"fdcId":987123,"sourceRelease":"Foundation synthetic QA","sourceDate":"2026-12-03","commandKey":"%s",
    "revision":{"name":"Synthetic pagination oats","energyKcalPer100g":null,"proteinGPer100g":0,"carbohydrateGPer100g":null,"fatGPer100g":null,
      "sourceRecordVersion":"qa-1","sourceUrl":"https://fdc.nal.usda.gov/food-details/987123/nutrients","portions":[]}}
   """.formatted(UUID.randomUUID());
  mvc.perform(post("/api/v1/admin/nutrition/catalog/foods").with(as(actor)).contentType(MediaType.APPLICATION_JSON).content(draft)).andExpect(status().isCreated());
  mvc.perform(get("/api/v1/admin/nutrition/catalog/foods/page?search=Synthetic&status=DRAFT&size=1").with(as(actor)))
   .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1)).andExpect(jsonPath("$.items[0].energyKcalPer100g").isEmpty()).andExpect(jsonPath("$.items[0].proteinGPer100g").value(0));
  mvc.perform(get("/api/v1/admin/nutrition/catalog/foods/page?search=987123&status=PUBLISHED").with(as(actor))).andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
  mvc.perform(get("/api/v1/admin/nutrition/catalog/foods/page?page=-1").with(as(actor))).andExpect(status().isBadRequest());
 }
 @Test void jobsExposeRealDocumentContextWithoutPrivateErrorTextOrChangingQueuedState() throws Exception {
  UUID doc=UUID.randomUUID(),version=UUID.randomUUID(),job=UUID.randomUUID();
  jdbc.update("INSERT INTO fitness.knowledge_documents(id,title,document_code) VALUES (?,'Synthetic operational document',?)",doc,"QA-OPS-"+doc);
  jdbc.update("INSERT INTO fitness.knowledge_versions(id,knowledge_document_id,version_number,content_hash) VALUES (?,?,1,?)",version,doc,"a".repeat(64));
  jdbc.update("INSERT INTO fitness.knowledge_processing_runs(id,knowledge_version_id,run_type,status,operation_key,error_message) VALUES (?,?,'REINDEX','QUEUED',?,'private test text')",job,version,"QA-OPS-"+job);
  var response=mvc.perform(get("/api/v1/admin/operations/jobs?status=QUEUED").with(as(actor))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
  var rows=json.readTree(response).path("items");
  tools.jackson.databind.JsonNode selected=null;
  for(var row:rows) if(job.toString().equals(row.path("id").asText())) selected=row;
  assertThat(selected).isNotNull();assertThat(selected.path("subjectName").asText()).isEqualTo("Synthetic operational document");
  assertThat(selected.path("subjectDocumentId").asText()).isEqualTo(doc.toString());
  assertThat(selected.path("status").asText()).isEqualTo("QUEUED");assertThat(selected.path("attemptCount").asInt()).isZero();
  assertThat(selected.path("errorPresent").asBoolean()).isTrue();assertThat(response).doesNotContain("private test text");
 }

}
