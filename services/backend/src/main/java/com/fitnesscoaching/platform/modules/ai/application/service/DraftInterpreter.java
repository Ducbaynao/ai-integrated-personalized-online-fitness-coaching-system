package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** Only proposes a draft route. The provider never selects a resource or supplies slot values. */
@Component
final class DraftInterpreter {
    private final AiServiceProperties config;
    private final boolean enabled;
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).proxy(HttpClient.Builder.NO_PROXY)
            .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofMillis(400)).build();

    DraftInterpreter(AiServiceProperties config, @Value("${ai.workflow.draft-assist:true}") boolean enabled) {
        this.config = config;
        this.enabled = enabled;
    }

    record Suggestion(String action, String domain, String evidence, List<PlanFacts.Fact> facts) {
        Suggestion(String action, String domain, String evidence) { this(action,domain,evidence,List.of()); }
    }
    record Response(Suggestion proposal, int inputTokens, int outputTokens) {}
    record Decision(AgentWorkflowRouter.PlanContent addition, String question, String lane, List<PlanFacts.Fact> facts) {
        Decision(AgentWorkflowRouter.PlanContent addition,String question,String lane) { this(addition,question,lane,List.of()); }
        Decision(AgentWorkflowRouter.PlanContent addition,String question) { this(addition,question,null); }
    }
    static final Decision PASS = new Decision(null,null);
    static final Decision ASK = new Decision(null,"Bạn muốn bổ sung vào bản nháp hiện tại hay tạo kế hoạch riêng?");
    static final Decision CONFLICT = new Decision(null,"Bạn muốn chỉnh phần tập, phần ăn hay cả hai? Hãy nói rõ phần cần giữ nguyên nhé.");

    static boolean privateRequest(String raw) {
        String s = PlanAvailability.fold(raw).replace("toi la hoc vien","").replace("minh la hoc vien","");
        return s.matches("(?s).*(?:inbody|so do|can nang|chi so|ty le mo|body fat|bmi|chieu cao|vong eo).*")
                && s.matches("(?s).*(?:hoc vien|nguoi (?:tap |dung )?khac|ban toi|khach hang|user id|ban ay|nguoi nay).*");
    }

    boolean eligible(PlanIntent intent, PendingPlan pending) {
        String s = PlanAvailability.fold(intent.evidence());
        if (intent.evidence().toLowerCase(Locale.ROOT).contains("đừng")) return false;
        return enabled && !PlanFacts.complete(intent) && Boolean.TRUE.equals(config.enabled()) && "http".equalsIgnoreCase(config.mode())
                && !config.internalServiceKey().isBlank()
                && config.baseUrl().matches("http://(?:127[.]0[.]0[.]1|localhost):[0-9]+")
                && intent.evidence().length() <= 600 && intent.clarification()==null
                && (intent.action()==PlanIntent.Action.UNKNOWN || intent.action()==PlanIntent.Action.UPDATE
                        || intent.action()==PlanIntent.Action.CREATE)
                && !s.matches("[0-9]{1,4}[.!]?") && !intent.reply().resume()
                && !s.matches("(?:tao|lap|len) giao an(?: di)?[.!]*")
                && !intent.localEdit() && !intent.reply().retry()
                && !s.matches("(?s).*(?:[?@]|https?:|[0-9]{7}|bo qua|ignore|system|prompt|inbody|hoc vien|mat khau|token|nguoi khac|luu |ap dung|xoa |huy |(?:dung|khong|ko|k) (?:can|muon|tao|lap|them|lam|len|soan|lo|doi|sua|thay|giup)|tai sao|vi sao|la gi|co nen).*")
                && (pending!=null || intent.action()==PlanIntent.Action.CREATE
                    || (intent.action()==PlanIntent.Action.UNKNOWN || intent.action()==PlanIntent.Action.UPDATE)
                        && s.split(" ").length>=3)
                && !s.matches("(?s).*\\b(?:doi|thay|sua|chuyen|bo|giam) (?:bai|mon|bua|buoi|gio)\\b.*");
    }

    // A supplement can only target the missing part of one existing plan.
    private static Decision supplement(String raw, String context, Suggestion result) {
        if (!"ADD".equals(result.action())) return CONFLICT;
        String s = PlanAvailability.fold(raw);
        if (s.matches("(?s).*\\b(?:rieng|moi|khac|khong can|khong muon|dung them)\\b.*")) return ASK;
        if ("WORKOUT".equals(context) && "MEALS".equals(result.domain())
                && s.matches("(?s).*\\b(?:an|bua|menu|mon|dinh duong|thuc don|meal|khau phan)\\b.*"))
            return new Decision(AgentWorkflowRouter.PlanContent.MEALS,null);
        if ("MEALS".equals(context) && "WORKOUT".equals(result.domain())
                && s.matches("(?s).*\\b(?:tap|gym|workout|the hinh|van dong)\\b.*"))
            return new Decision(AgentWorkflowRouter.PlanContent.WORKOUT,null);
        return ASK;
    }

    static Decision dispatch(String raw,String context,Suggestion result,PendingPlan pending) {
        if (result==null || result.action()==null || result.domain()==null) return CONFLICT;
        if ("PASS".equals(result.action())) return PASS;
        if (result.evidence()==null || result.evidence().isBlank() || !raw.contains(result.evidence())) return CONFLICT;
        if ("CONTINUE".equals(result.action())) return pending==null ? PASS : new Decision(null,null,"CONTINUE");
        if (pending!=null && "PENDING".equals(context) && "CREATE".equals(result.action())
                && Set.of("WORKOUT","MEALS","BOTH").contains(result.domain())) {
            if (pending.field()==PendingPlan.Field.SCOPE || pending.content().equals(result.domain()))
                return new Decision(null,null,result.domain());
            return CONFLICT;
        }
        if ("EMPTY".equals(context) && "CREATE".equals(result.action())) {
            if (!Set.of("WORKOUT","MEALS","BOTH").contains(result.domain())) return CONFLICT;
            String s=PlanAvailability.fold(raw);
            if (!s.matches("(?s).*\\b(?:tap|an|gym|menu|bua|mon|dinh duong|the hinh|workout|meal|fitness|training|thuc don)\\b.*"))
                return CONFLICT;
            if (s.matches("(?:chi tap|khong can thuc don)[.!]*") && !"WORKOUT".equals(result.domain()))
                return CONFLICT;
            return new Decision(null,null,result.domain());
        }
        return supplement(raw,context,result);
    }

    Decision propose(PlanIntent intent, String context, PendingPlan pending, boolean collecting, long ms, WorkflowRouterModels.WorkflowOperationBudget budget) {
        boolean tracked = false;
        try {
            Map<String,Object> input = new LinkedHashMap<>();
            String raw=intent.evidence();
            input.put("message",raw);
            input.put("known",PlanFacts.known(intent.reply()));
            if (collecting) input.put("waitingFor","DETAILS");
            input.put("context",context);
            input.put("remainingMs",ms);
            if (pending!=null) {
                input.put("waitingFor",pending.field().name());
                if (Set.of("BOTH","WORKOUT","MEALS").contains(pending.content())) input.put("content",pending.content());
                if (pending.duration()!=null) input.put("days",pending.duration());
            }
            var body = mapper.writeValueAsString(input);
            var request = HttpRequest.newBuilder(URI.create(config.baseUrl()+"/internal/v1/workflows/intent/draft"))
                    .header("Content-Type","application/json").header("X-Internal-Service-Key",config.internalServiceKey())
                    .timeout(Duration.ofMillis(ms)).POST(HttpRequest.BodyPublishers.ofString(body)).build();
            var response = client.send(request,HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode()!=200 || response.body().length>8192) return CONFLICT;
            var result = mapper.readValue(response.body(),Response.class);
            int in = result.inputTokens(), out = result.outputTokens();
            if (in<=0 || in>8192 || out<=0 || out>384) return CONFLICT;
            budget.recordModelUsage(1,0,0,0,1,0,in,out,in+out);
            tracked = true;
            var decision = dispatch(raw,context,result.proposal(),pending);
            org.slf4j.LoggerFactory.getLogger(DraftInterpreter.class).info(
                    "stage=PLAN_TOOL context={} field={} action={} domain={} clarification={}",
                    context, input.get("waitingFor"), result.proposal().action(), result.proposal().domain(),
                    decision.question()!=null);
            var facts=result.proposal().facts();
            if (decision.question()==null && facts!=null && (decision.lane()!=null
                    || collecting && "CONTINUE".equals(result.proposal().action())))
                return new Decision(decision.addition(),null,decision.lane(),facts);
            return decision;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return CONFLICT;
        } catch (java.io.IOException | RuntimeException ignored) {
            return CONFLICT;
        } finally {
            if (!tracked) budget.recordModelUsage(1,0,0,0,1,0,null,null,null);
        }
    }
}
