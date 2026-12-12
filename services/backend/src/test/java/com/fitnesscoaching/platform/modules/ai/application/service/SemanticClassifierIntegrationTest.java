package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.*;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.List;
import java.util.concurrent.atomic.*;
import static org.assertj.core.api.Assertions.assertThat;

class SemanticClassifierIntegrationTest {
    @Test void optInAndFailClosed() throws Exception {
        var requests=new AtomicInteger();
        var response=new AtomicReference<String>();
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var release=new java.util.concurrent.CountDownLatch(1);
        server.createContext("/internal/v1/workflows/intent/classify",exchange->{
            try(exchange) {
                var request=new tools.jackson.databind.ObjectMapper().readTree(exchange.getRequestBody());
                if (!"fixture".equals(exchange.getRequestHeaders().getFirst("X-Internal-Service-Key"))
                        || request.size()!=2 || !request.has("message") || !request.has("remainingMs")) {
                    exchange.sendResponseHeaders(403,-1);
                    return;
                }
                requests.incrementAndGet();
                String text=response.get();
                if (text.equals("timeout")) {
                    try {release.await(5,java.util.concurrent.TimeUnit.SECONDS);}
                    catch(InterruptedException ex){Thread.currentThread().interrupt();}
                    return;
                }
                byte[] bytes=text.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(text.equals("down")?503:200,bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
        try {
            var runner=new ApplicationContextRunner().withUserConfiguration(AgentDateResolver.class,
                    AgentWorkflowRouter.class,HttpStructuredIntentClassifier.class)
                    .withBean(AiServiceProperties.class,()->new AiServiceProperties(true,"simulated",
                            "http://127.0.0.1:"+server.getAddress().getPort(),"fixture",500,2500));
            runner.run(ctx->assertThat(ctx).doesNotHaveBean(WorkflowIntentFallbackClassifier.class));
            runner.withPropertyValues("ai.workflow.semantic-classifier-enabled=true").run(ctx->{
                assertThat(ctx).hasSingleBean(StructuredIntentClassifier.class);
                var router=ctx.getBean(AgentWorkflowRouter.class);
                Instant now=Instant.parse("2026-12-12T05:00:00Z");
                var clock=new AgentTimeContext(now,"Asia/Ho_Chi_Minh",LocalDate.of(2026,12,12),"MONDAY",now);
                var clear=new WorkflowOperationBudget(1,0,0,0,3000,System.nanoTime());
                assertThat(router.route("Tạo giáo án tăng cơ trong 7 ngày",false,clock,clear,List::of).route())
                        .isEqualTo(WorkflowRoute.PLAN_RANGE_CREATE);
                var exhausted=new WorkflowOperationBudget(0,0,0,0,3000,System.nanoTime());
                assertThat(router.route("mình cần bạn giải nghĩa squat",false,clock,exhausted,List::of).route())
                        .isEqualTo(WorkflowRoute.NEEDS_CLARIFICATION);
                assertThat(requests.get()).isZero();
                String valid="""
                        {"intent":"READ","scope":"PLAN","domain":"BOTH","slots":[],"confidence":0.96,
                         "evidence":"giải nghĩa","negated":false,"correction":false,"requiresClarification":false}
                        """;
                for(String answer:List.of(valid,"{",valid.replace("PLAN","WRONG"),valid.replace("giải nghĩa","xyz"),
                        valid.replace("0.96","0.3"),valid.replace("READ","CANCEL"),"down","timeout")) {
                    response.set(answer);
                    var budget=new WorkflowOperationBudget(1,0,0,0,answer.equals("timeout")?600:3000,System.nanoTime());
                    var result=router.route("mình cần bạn giải nghĩa squat",false,clock,budget,List::of);
                    assertThat(result.route()).isEqualTo(answer.equals(valid)?WorkflowRoute.KNOWLEDGE_QUERY:WorkflowRoute.NEEDS_CLARIFICATION);
                    assertThat(budget.usedModelCalls()).isEqualTo(1);
                    assertThat(result.targetDraftId()).isNull();
                }
                assertThat(requests.get()).isEqualTo(8);
            });
        } finally {release.countDown();server.stop(0);}
    }
}
