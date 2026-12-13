package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.Instant;
import java.time.ZoneId;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

class ShadowParserExportTest {
    @Test @EnabledIfSystemProperty(named="shadow.fixture",matches="technical|smoke")
    void export() throws Exception {
        var mapper=new tools.jackson.databind.ObjectMapper();
        var now=Instant.parse("2026-12-12T05:00:00Z");
        var zone=ZoneId.of("Asia/Ho_Chi_Minh");
        var tc=new AgentTimeContext(now,zone.getId(),now.atZone(zone).toLocalDate(),"MONDAY",now);
        var resolver=new AgentDateResolver();
        boolean smoke="smoke".equals(System.getProperty("shadow.fixture"));
        var cases=mapper.readTree(new java.io.File(smoke?"target/m42c-input.json":"target/shadow-technical.json"));
        var results=new ArrayList<Object>();
        for (var row:cases) {
            var p=PlanIntent.parse(row.path("text").asString(),tc,resolver);
            var slots=new HashMap<>(p.reply().values());
            var period=p.reply().time().resolve(tc,null);
            if(period.startDate()!=null && (!smoke || p.reply().time().start()!=null)) slots.put("startDate",period.startDate().toString());
            if(period.totalDays()!=null && period.totalDays()>0) slots.put("durationDays",period.totalDays());
            results.add(Map.of("intent",p.action(),"domain",String.valueOf(p.domain()),"scope",p.scope(),
                    "negated",p.negation(),"correction",p.correction(),"slots",slots,
                    "requiresClarification",p.clarification()!=null || p.reply().question()!=null));
        }
        mapper.writeValue(new java.io.File(smoke?"target/m42c-parser.json":"target/shadow-parser.json"),results);
    }
}
