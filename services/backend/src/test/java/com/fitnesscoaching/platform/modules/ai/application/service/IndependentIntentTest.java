package com.fitnesscoaching.platform.modules.ai.application.service;
import org.junit.jupiter.api.Test;
import java.time.*;
import java.util.*;
import static org.assertj.core.api.Assertions.assertThat;

class IndependentIntentTest {
    private final AgentDateResolver resolver = new AgentDateResolver();

    private AgentTimeContext clock(String instant, String zone) {
        Instant now=Instant.parse(instant);
        return new AgentTimeContext(now,zone,now.atZone(ZoneId.of(zone)).toLocalDate(),"MONDAY",now);
    }
    private final AgentTimeContext tc=clock("2026-12-12T05:00:00Z","Asia/Ho_Chi_Minh");

    @Test void independent() throws Exception {
        var mapper=new tools.jackson.databind.ObjectMapper();
        var rows=mapper.readValue(getClass().getResourceAsStream("/conversation-m3.json"),Map[].class);
        var results=new ArrayList<Object>();
        assertThat(rows).hasSize(30);
        for (var row:rows) {
            var parsed=PlanIntent.parse(row.get("text").toString(),tc,resolver);
            results.add(Map.of("expected",row,"actual",parsed.action(),"scope",parsed.scope(),
                    "pass",parsed.action().name().equals(row.get("intent"))));
        }
        mapper.writeValue(new java.io.File(System.getProperty("m3-independent.output","target/m3-independent.json")),results);
    }

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="m41",matches="[ab]")
    void frozenIntent() throws Exception {
        var mapper=new tools.jackson.databind.ObjectMapper();
        String group=System.getProperty("m41");
        var rows=mapper.readTree(getClass().getResourceAsStream("/conversation-m41-"+group+".json")).path("samples");
        var results=new ArrayList<Object>();
        for (var row:rows) {
            var parsed=PlanIntent.parse(row.path("text").asString(),tc,resolver);
            results.add(Map.of("actual",parsed.action(),"scope",parsed.scope(),
                    "intentOk",parsed.action().name().equals(row.path("intent").asString()),
                    "scopeOk",parsed.scope().name().equals(row.path("scope").asString()),
                    "slots",parsed.reply().values()));
        }
        assertThat(results).hasSize(30);
        mapper.writeValue(new java.io.File("target/m41-"+System.getProperty("evalName")+"-intent.json"),results);
    }
}
