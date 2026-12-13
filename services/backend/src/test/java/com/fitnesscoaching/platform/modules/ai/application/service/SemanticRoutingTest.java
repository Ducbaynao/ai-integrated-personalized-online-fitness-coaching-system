package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.nio.file.*;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class SemanticRoutingTest {
    @Test void independentRouting() throws Exception {
        var fixture=ContextHost.reports.resolve("agent-conversation-m4.2h-20261213/routing.txt");
        assertThat(HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(fixture))))
            .isEqualTo("3af8de2543c814e8e44c67edbe9074bdbad95da16437e38a96ced3b84f46d510");
        List<String> evidence=new ArrayList<>();
        for(String line:Files.readAllLines(fixture)){
            var parts=line.split("\\|");
            var snapshot=ContextHost.parse(parts[2],parts[1].equals("1"));
            var route=ContextInterpreter.route(snapshot);
            var old=LegacyRouting.route(snapshot);
            evidence.add(line+"|"+old+"|"+route);
            if(route.equals("LOCAL_RESOLVED")){
                var a=ContextInterpreter.localAnswer(snapshot,route);
                assertThat(a.scope()).isEqualTo("PLAN");
                if(!parts[2].matches("đồng ý|hủy|quay lại|tiếp tục"))assertThat(a.facts()).hasSize(1);
            }
        }
        Files.write(Path.of("target/h-routing.txt"),evidence);
        assertThat(evidence).hasSize(100);
        assertThat(evidence.stream().filter(l->l.startsWith("SEMANTIC|")&&!l.contains("|SEMANTIC_")).count()).isZero();
    }
}
