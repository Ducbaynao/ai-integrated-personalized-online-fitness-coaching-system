package com.fitnesscoaching.platform.modules.ai.application.service;

import java.nio.file.*;
import java.time.*;
import java.util.*;
import tools.jackson.databind.ObjectMapper;

/** Local replay. No HTTP client, service container, JDBC or persistence. */
public class Probe {
    static final ObjectMapper mapper = new ObjectMapper();
    // Same adapter validation as M4.2D after HTTP response decoding.
    static HybridPlan.Proposal decode(byte[] bytes) {
        if (bytes.length > 32768) throw new IllegalArgumentException();
                var data=mapper.readTree(bytes);
                if(!data.path("version").asString("").equals("cv13-v3")
                        || !"PLAN".equals(data.path("scope").asString("")) || !data.path("correction").isBoolean()
                        || data.path("correction").asBoolean() || !data.path("missingInformation").isArray()
                        || !data.path("missingInformation").isEmpty() || !data.path("requiresClarification").isBoolean() || !data.path("negated").isBoolean()
                        || !data.path("slots").isArray() || !data.path("explicitAction").isBoolean() || !data.path("availability").isArray()
                        || !data.path("availability").isEmpty() || !data.path("planWeekOrdinal").isNull())
                    throw new IllegalArgumentException();
                var slots=new ArrayList<HybridPlan.Item>();
                for(var slot:data.path("slots")){
                    if(!slot.path("negated").isBoolean() || !slot.path("requiresClarification").isBoolean()
                            || slot.path("requiresClarification").asBoolean() || !slot.path("confidence").isNumber()
                            || !(slot.path("confidence").asDouble()>=0 && slot.path("confidence").asDouble()<=1))
                        throw new IllegalArgumentException();
                    slots.add(new HybridPlan.Item(slot.path("name").asString(""),slot.path("value").asString(""),
                            slot.path("evidence").asString(""),slot.path("negated").asBoolean()));
                }
                return new HybridPlan.Proposal(data.path("intent").asString(""),data.path("domain").asString(""),
                    data.path("requiresClarification").asBoolean(),data.path("negated").asBoolean(),slots);
    }

    public static void main(String[] args) throws Exception {
        var now = Instant.parse("2026-12-13T05:00:00Z");
        var time = new AgentTimeContext(now,"Asia/Ho_Chi_Minh",LocalDate.of(2026,12,13),"MONDAY",now);
        var resolver = new AgentDateResolver();
        var results = new ArrayList<Object>();
        for (var row : mapper.readTree(System.in.readAllBytes())) {
            var turns = row.path("turns");
            var p = PlanIntent.parse(turns.get(turns.size()-1).asString(),time,resolver);
            var previous = turns.size()==2 ? PlanIntent.parse(turns.get(0).asString(),time,resolver) : null;
            var pending = previous!=null && previous.action()==PlanIntent.Action.CREATE
                    && previous.reply().time().days()==null
                    ? PendingPlan.update(null,previous.text(),previous.reply()) : null;
            var context = new HybridPlan.Context(0,pending!=null,false,pending==null?"UNKNOWN":pending.content(),
                    pending==null?Map.of():pending.slots(),pending==null?null:pending.waitingFor());
            var query = new HybridPlan.Request("cv13-v3",p.evidence(),context.pending(),p.domain().name());
            var engine = new HybridPlan(HybridPlan.Mode.ASSIST,(request,ms)->{
                if(!query.equals(request)) throw new IllegalStateException();
                return decode(mapper.writeValueAsBytes(row.path("response")));
            });
            var result = engine.interpret(p,context,6000,()->true);
            var record = new LinkedHashMap<String,Object>();
            record.put("prior",previous);
            record.put("query",query);
            record.put("parser",p);
            record.put("hybrid",result);
            results.add(record);
        }
        System.out.write(mapper.writeValueAsBytes(results));
        System.out.flush();
    }
}
