package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/** V5 draft routing proposals. No resource identifiers, executable requests, or model-written replies. */
@Component
@ConditionalOnProperty(name = "ai.agent.v5.enabled", havingValue = "true")
final class PlanTurn {
    private static final Set<String> SCOPES = Set.of("WORKOUT", "MEALS", "BOTH");
    private static final Set<String> CONTEXTS = Set.of("EMPTY", "PENDING", "WORKOUT", "MEALS", "BOTH", "MULTIPLE");
    private static final Set<String> QUESTIONS = Set.of("SCOPE", "TARGET", "MEMORY", "COMPOUND", "UNAVAILABLE", "AMBIGUOUS");
    private static final ObjectMapper STRICT = JsonMapper.builder().enable(
            DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).build();
    private static final Decision UNAVAILABLE = new Decision("PASS", null, List.of(), List.of(), "UNAVAILABLE");
    private final AiServiceProperties config;
    private final ObjectMapper mapper;
    private final HttpClient client;

    PlanTurn(AiServiceProperties config, ObjectMapper mapper) {
        this.config = config;
        this.mapper = mapper;
        client = HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
                .version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER)
                .connectTimeout(Duration.ofMillis(Math.min(500, config.connectTimeoutMs()))).build();
    }

    record Decision(String action, String scope, List<String> tasks, List<PlanFacts.Fact> facts, String reason) {
        String question() {
            if (!"ASK".equals(action)) return null;
            return switch (reason) {
                case "SCOPE" -> "Bạn muốn lập lịch tập, thực đơn hay cả hai?";
                case "TARGET" -> "Bạn muốn chỉnh bản nháp nào? Hãy cho mình biết phần cần chỉnh và ngày cụ thể.";
                case "MEMORY" -> "Bạn muốn mình nhớ bao nhiêu buổi mỗi tuần và bao nhiêu phút mỗi buổi cho lần sau?";
                case "COMPOUND" -> "Bạn muốn mình làm phần nào trước? Hãy gửi từng yêu cầu để mình xử lý đúng nhé.";
                case "UNAVAILABLE" -> "Mình chưa kiểm tra được yêu cầu. Bạn thử lại nhé.";
                default -> "Bạn muốn tạo bản mới hay chỉnh bản nháp hiện tại?";
            };
        }

        PlanPreferenceMemory preference() {
            if ("FORGET".equals(action)) return PlanPreferenceMemory.FORGET;
            if (!"REMEMBER".equals(action) || facts.size() != 2) return null;
            int sessions = 0, minutes = 0;
            for (var fact : facts) {
                if (!validValue(fact)) return null;
                if ("sessions".equals(fact.field())) sessions = Integer.parseInt(fact.value());
                if ("minutes".equals(fact.field())) minutes = Integer.parseInt(fact.value());
            }
            return sessions > 0 && minutes > 0 ? new PlanPreferenceMemory(sessions, minutes) : null;
        }
    }

    static Decision ask(String reason) {
        return new Decision("ASK", null, List.of(), List.of(), QUESTIONS.contains(reason) ? reason : "AMBIGUOUS");
    }

    Decision decide(String message, String context, boolean collecting, List<String> missing,
                    String pendingScope, boolean canRemember, WorkflowOperationBudget budget) {
        boolean uncertainUsage = false;
        try {
            if (!config.enabled() || !"http".equalsIgnoreCase(config.mode()) || config.internalServiceKey().isBlank()
                    || message == null || message.isBlank() || message.codePointCount(0, message.length()) > 600
                    || !CONTEXTS.contains(context) || pendingScope != null && !SCOPES.contains(pendingScope)
                    || missing == null || missing.size() > 32
                    || missing.stream().anyMatch(field -> !field.matches("[A-Za-z][A-Za-z0-9_.-]{0,63}"))
                    || DraftInterpreter.privateRequest(message) || budget == null || budget.remainingDeadlineMs() < 100) {
                return UNAVAILABLE;
            }
            long timeout = Math.min(4500L, Math.min(config.readTimeoutMs(), budget.remainingDeadlineMs()));
            boolean allow = timeout >= 3500 && budget.hasBudgetForModelCall(false) && budget.tokensComplete();
            var body = mapper.createObjectNode();
            body.put("message", message);
            body.put("context", context);
            body.put("collecting", collecting);
            body.set("missing", mapper.valueToTree(missing));
            if (pendingScope == null) body.putNull("pendingScope");
            else body.put("pendingScope", pendingScope);
            body.put("canRemember", canRemember);
            body.put("allowModel", allow);

            var request = HttpRequest.newBuilder(URI.create(config.baseUrl() + "/internal/v2/plans/turn"))
                    .header("Content-Type", "application/json")
                    .header("X-Internal-Service-Key", config.internalServiceKey())
                    .timeout(Duration.ofMillis(Math.min(timeout, budget.remainingDeadlineMs())))
                    .POST(HttpRequest.BodyPublishers.ofByteArray(mapper.writeValueAsBytes(body))).build();
            uncertainUsage = allow;
            var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() != 200) return UNAVAILABLE;
            long calls = response.headers().firstValueAsLong("X-Edit-Model-Calls").orElse(-1);
            if (calls != 0 && (calls != 1 || !allow)) return UNAVAILABLE;
            if (calls == 1) {
                int in = Math.toIntExact(response.headers().firstValueAsLong("X-Edit-Input-Tokens").orElse(0));
                int out = Math.toIntExact(response.headers().firstValueAsLong("X-Edit-Output-Tokens").orElse(0));
                if (in < 0 || out < 0 || in > 8192 || out > 256) return UNAVAILABLE;
                boolean known = in > 0 && out > 0;
                if (known) budget.recordModelUsage(1, 0, 0, 0, 1, 0, in, out, in + out);
                else budget.recordUnmeteredTurn();
            }
            uncertainUsage = false;
            if (response.body().length > 8192 || budget.remainingDeadlineMs() <= 0) return UNAVAILABLE;
            var result = decode(STRICT.readTree(response.body()), message);
            if (!permitted(result, context, collecting, pendingScope, canRemember, message, calls)) {
                // A well-formed but unsupported change must not fall through to an older
                // router that could silently mutate the existing draft instead.
                if ("CONTINUE".equals(result.action())) return ask("SCOPE");
                if (Set.of("EDIT", "ADD", "CREATE").contains(result.action())) return ask("TARGET");
                return UNAVAILABLE;
            }
            org.slf4j.LoggerFactory.getLogger(PlanTurn.class).info(
                    "stage=V5_TURN context={} action={} scope={} reason={} calls={}",
                    context, result.action(), result.scope(), result.reason(), calls);
            return result;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException ex) {
            org.slf4j.LoggerFactory.getLogger(PlanTurn.class).warn("stage=V5_TURN status=UNAVAILABLE");
        } finally {
            // A transport failure after dispatch cannot establish that a permitted attempt was free.
            if (uncertainUsage) budget.recordUnmeteredTurn();
        }
        return UNAVAILABLE;
    }

    private static Decision decode(JsonNode node, String message) {
        if (!node.isObject() || !node.propertyNames().equals(Set.of("action", "scope", "tasks", "facts", "reason"))
                || !node.path("action").isString() || !node.path("reason").isString()
                || !node.path("facts").isArray() || node.path("facts").size() > 10) throw new IllegalArgumentException();
        String scope = node.path("scope").isNull() ? null : node.path("scope").asString("");
        if (scope != null && !SCOPES.contains(scope)) throw new IllegalArgumentException();
        List<String> tasks = scope == null ? List.of() : "BOTH".equals(scope) ? List.of("WORKOUT", "MEALS") : List.of(scope);
        if (!node.path("tasks").equals(STRICT.valueToTree(tasks))) throw new IllegalArgumentException();
        List<PlanFacts.Fact> facts = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (JsonNode item : node.path("facts")) {
            if (!item.isObject() || !item.propertyNames().equals(Set.of("field", "value", "quote"))
                    || !item.path("field").isString() || !item.path("value").isString() || !item.path("quote").isString())
                throw new IllegalArgumentException();
            var f = new PlanFacts.Fact(item.path("field").asString(), item.path("value").asString(), item.path("quote").asString());
            if (!validValue(f) || f.quote().strip().length() < 2 || f.quote().length() > 80 || !message.contains(f.quote())
                    || !seen.add(f.field()) && !Set.of("equipment", "food").contains(f.field())) throw new IllegalArgumentException();
            facts.add(f);
        }
        return new Decision(node.path("action").asString(), scope, tasks, List.copyOf(facts), node.path("reason").asString());
    }

    private static boolean validValue(PlanFacts.Fact f) {
        String v = f.value();
        return switch (f.field()) {
            case "duration" -> v.matches("[1-9][0-9]?") && Integer.parseInt(v) <= 90;
            case "sessions" -> v.matches("[1-7]");
            case "minutes" -> v.matches("[1-9][0-9]{1,2}") && Integer.parseInt(v) >= 15 && Integer.parseInt(v) <= 180;
            case "venue" -> Set.of("HOME", "GYM").contains(v);
            case "availability" -> "ALL_WEEK".equals(v);
            case "equipment" -> Set.of("DUMBBELL", "BARBELL", "BENCH", "CABLE_MACHINE", "RESISTANCE_BAND", "BODYWEIGHT").contains(v);
            case "food" -> "PREFERENCE".equals(v);
            case "goal" -> Set.of("GAIN", "LOSE", "MAINTAIN", "BALANCED", "ENDURANCE").contains(v);
            default -> false;
        };
    }

    private static boolean permitted(Decision d, String context, boolean collecting, String pendingScope,
                                     boolean canRemember, String message, long calls) {
        if ("ASK".equals(d.action())) return d.scope() == null && d.facts().isEmpty() && QUESTIONS.contains(d.reason());
        if (!"OK".equals(d.reason())) return false;
        String pending = pendingScope != null ? pendingScope : SCOPES.contains(context) ? context : null;
        return switch (d.action()) {
            case "PASS" -> d.scope() == null && d.facts().isEmpty();
            case "CREATE" -> "EMPTY".equals(context) && d.scope() != null;
            case "ADD" -> "WORKOUT".equals(context) && "MEALS".equals(d.scope())
                    || "MEALS".equals(context) && "WORKOUT".equals(d.scope());
            case "CONTINUE" -> "PENDING".equals(context)
                    ? Objects.equals(pending, d.scope()) || explicitScope(message, d.scope(), pending == null)
                    : collecting && SCOPES.contains(context) && Objects.equals(pending, d.scope());
            case "EDIT" -> !collecting && SCOPES.contains(context) && d.facts().isEmpty()
                    && ("BOTH".equals(context) || d.scope() == null || context.equals(d.scope()));
            case "REMEMBER" -> calls == 0 && canRemember && "WORKOUT".equals(d.scope()) && explicitMemory(d, message);
            case "FORGET" -> calls == 0 && "WORKOUT".equals(d.scope()) && d.facts().isEmpty()
                    && forgetRequested(message);
            default -> false;
        };
    }

    // A pending calendar question can narrow or widen scope before a draft exists.
    // Once a draft exists, adding a missing component requires its own ADD proposal.
    private static boolean explicitScope(String message, String scope, boolean awaitingScope) {
        if (scope == null) return false;
        String s = normalized(message);
        if (s.contains("?") || s.matches(".*\\b(?:khong|ko|k|dung|chua|hoac)\\b.*")) return false;
        boolean workout = s.matches(".*\\b(?:tap|gym|workout)\\b.*");
        boolean meals = s.matches(".*\\b(?:thuc don|menu|an|bua an|dinh duong|meal)\\b.*");
        boolean both = s.matches(".*\\b(?:ca hai|ca 2|combo)\\b.*")
                || workout && meals && s.matches(".*\\b(?:va|lan|kem|cung|them)\\b.*");
        if ("BOTH".equals(scope)) return both;
        if (both || workout == meals || !awaitingScope && !s.matches(".*\\b(?:chi|thoi)\\b.*")) return false;
        return workout ? "WORKOUT".equals(scope) : "MEALS".equals(scope);
    }

    // Consent and both numbers are independently verified in Spring. Never accept an
    // implicit preference, a negated command, or a number borrowed from another field.
    private static final Pattern CONSENT = Pattern.compile(
            "^(?:(?:hay|ban|vui long|nho ban|giup minh) )?(?:ghi nho|nho)\\b"
            + "|\\b(?:ghi nho|nho)(?: (?:giup|gium|dum|cho|minh|toi|em|nhe|nha|nha ban|voi))*[.!]*$");
    private static final Pattern UNSAFE = Pattern.compile(
            "\\?|\\b(?:khong|ko|k|dung|quen|xoa|chua|neu|hoac|hay la|khoang|toi da|it nhat|vi du|bao nhieu|hoc vien|nguoi khac)\\b");
    private static final Pattern SESSIONS = Pattern.compile("\\b([1-7]|mot|hai|ba|bon|tu|nam|sau|bay)\\s*(?:buoi|lan)\\b");
    private static final Pattern MINUTES = Pattern.compile("\\b([1-9][0-9]{0,2}|mot|hai|ba|nua)\\s*(phut|p|min|tieng|gio|h)\\b");
    private static final List<String> WORDS = List.of("khong", "mot", "hai", "ba", "bon", "nam", "sau", "bay");

    private static String normalized(String input) {
        return PlanAvailability.fold(input).strip().replaceAll("\\s+", " ");
    }

    private static boolean forgetRequested(String message) {
        String s = normalized(message);
        return s.matches("(?:(?:hay|ban|vui long) )?(?:xoa|quen)(?: (?:di|giup minh|gium minh))? "
                + "(?:ghi nho|so thich|tuy chon|thoi quen|thong tin)(?: lich)? tap(?: luyen)?"
                + "(?: (?:cua minh|cua toi|da luu|da ghi nho|di|nhe|nha))*[.!]*");
    }

    private static boolean explicitMemory(Decision decision, String message) {
        var preference = decision.preference();
        String s = normalized(message);
        if (preference == null || !CONSENT.matcher(s).find() || UNSAFE.matcher(s).find()
                || !s.matches(".*\\btuan\\b.*") || s.matches(".*[-–].*")) return false;
        // "45 phút một buổi" describes a duration, not a second weekly frequency.
        String frequency = s.replaceAll("(phut|p|min|tieng|gio|h) mot buoi\\b", "$1");
        for (var fact : decision.facts()) {
            boolean sessions = "sessions".equals(fact.field());
            var matcher = sessions ? SESSIONS.matcher(frequency) : MINUTES.matcher(s);
            if (!matcher.find() || !normalized(fact.quote()).contains(matcher.group())) return false;
            String raw = matcher.group(1);
            int value = Character.isDigit(raw.charAt(0)) ? Integer.parseInt(raw) : "tu".equals(raw) ? 4 : WORDS.indexOf(raw);
            if (!sessions && !Set.of("phut", "p", "min").contains(matcher.group(2))) value = "nua".equals(raw) ? 30 : value * 60;
            if (value != (sessions ? preference.sessions() : preference.minutes()) || matcher.find()) return false;
        }
        return true;
    }
}
