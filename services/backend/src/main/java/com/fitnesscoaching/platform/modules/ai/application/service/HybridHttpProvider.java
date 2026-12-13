package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
@Profile("semantic-qa")
final class HybridHttpProvider implements HybridPlan.Provider {
    private final AiServiceProperties config;
    private final ObjectMapper mapper=new ObjectMapper();
    private final HttpClient client=HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER)
            .proxy(HttpClient.Builder.NO_PROXY).connectTimeout(Duration.ofMillis(500)).build();
    HybridHttpProvider(AiServiceProperties config){this.config=config;}

    @Override public HybridPlan.Proposal analyze(HybridPlan.Request request,long deadline){
        if(!Boolean.TRUE.equals(config.enabled()) || config.internalServiceKey().isBlank() ||
                !config.baseUrl().matches("http://127[.]0[.]0[.]1:[0-9]+")) throw new IllegalStateException();
        var call=HttpRequest.newBuilder(URI.create(config.baseUrl()+"/internal/v1/workflows/intent/interpret"))
                .timeout(Duration.ofMillis(deadline)).header("Content-Type","application/json")
                .header("X-Internal-Service-Key",config.internalServiceKey())
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(request))).build();
        try {
            var response=client.send(call,HttpResponse.BodyHandlers.ofInputStream());
            try(var stream=response.body()){
                org.slf4j.LoggerFactory.getLogger(HybridPlan.class).debug("interpret status={}",response.statusCode());
                if(response.statusCode()!=200)throw new IllegalStateException();
                var bytes=stream.readNBytes(32769);
                if(bytes.length>32768)throw new IllegalArgumentException();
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
        }catch(InterruptedException e){
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted");
        }catch(java.io.IOException e){throw new IllegalStateException("Analysis unavailable");}
    }
}