package com.fitnesscoaching.platform.modules.ai.application.service;

import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

/** Offline contract replay, using synthetic candidates and a target exercise for remove/update. */
class ExerciseReplayTest {
    @Test @EnabledIfSystemProperty(named="v26.replay",matches="true")
    void replay() throws Exception {
        var mapper=JsonMapper.builder().build();
        var folder=Path.of("../../scratch/v26/26-retest");
        var results=new ArrayList<Map<String,Object>>();
        for(int i=0;i<100;i++) {
            var raw=mapper.readTree(Files.readString(folder.resolve("%03d.json".formatted(i))));
            assertTrue(raw.path("ok").asBoolean(), "planner "+i);
            var op=mapper.treeToValue(raw.at("/decision/operations/0"),PlanPatch.Op.class);
            String date=op.date().toString();
            var day=new LinkedHashMap<>(PlanPatch.map(ExerciseEditTest.fixture().get(ExerciseEditTest.KEY)));
            var rows=new ArrayList<Map<String,Object>>();
            for (var item:(List<?>)day.get("exercises")) rows.add(new LinkedHashMap<>(PlanPatch.map(item)));
            boolean adding=op.kind().startsWith("ADD");
            if (!adding) {
                rows.get(2).put("displayName",op.exercise());
                if (Integer.valueOf(3).equals(op.sets())) rows.get(2).put("sets",2);
            }
            day.put("date",date);
            day.put("exercises",rows);
            var result=ExerciseEdit.apply(Map.of(date,day),Map.of(),op,raw.at("/request/message").asString(),
                    Map.of("preferredSessionMinutes",i>=25 && i<75?52:60,"noLimitations",true),
                    name->name.equals("Jump Rope")?null:new PlanRangeGenerationService.CandidateTarget(
                            "",UUID.randomUUID(),UUID.randomUUID(),name,name));
            var edited=(List<?>)PlanPatch.map(result.days().get(date)).get("exercises");
            assertEquals(adding?7:op.sets()==null?5:6,edited.size());
            var items=edited.stream().map(PlanPatch::map).filter(r->op.exercise().equalsIgnoreCase((String)r.get("displayName"))).toList();
            if(op.kind().equals("REMOVE_EXERCISE")) assertTrue(items.isEmpty());
            else {
                assertEquals(1,items.size());
                if(op.sets()!=null) assertEquals(op.sets(),items.getFirst().get("sets"));
                if(op.time()!=null) assertEquals(op.time(),items.getFirst().get("time"));
            }
            results.add(Map.of("id",i,"day",result.days().get(date)));
        }
        Files.writeString(folder.resolveSibling("java-replay.json"),mapper.writeValueAsString(results));
    }
}
