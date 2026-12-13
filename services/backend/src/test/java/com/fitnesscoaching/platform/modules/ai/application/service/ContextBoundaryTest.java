package com.fitnesscoaching.platform.modules.ai.application.service;

import com.sun.net.httpserver.HttpServer;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import static org.assertj.core.api.Assertions.*;

class ContextBoundaryTest {
    @Test void skipAndPrivacy(){
        assertThat(ContextInterpreter.route(ContextHost.parse("Ừ",false))).isEqualTo("SKIP");
        assertThat(ContextInterpreter.route(ContextHost.parse("Đổi số 0123456789",false))).isEqualTo("BLOCK");
        assertThat(ContextInterpreter.route(ContextHost.parse("doi gio buoi 2 sang 6h",false))).isNotIn("SKIP","BLOCK");
    }
    @Test void errorsAndStale() throws Exception {
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var status=new AtomicInteger(400);
        var body=new AtomicReference<>("bad");
        var entered=new CountDownLatch(1);
        var release=new CountDownLatch(1);
        var wait=new AtomicBoolean();
        server.createContext("/",e->{
            try(e){
                e.getRequestBody().readAllBytes();
                if(wait.get()){
                    entered.countDown();
                    try{release.await(3,TimeUnit.SECONDS);}catch(InterruptedException x){Thread.currentThread().interrupt();}
                }
                byte[] bytes=body.get().getBytes(java.nio.charset.StandardCharsets.UTF_8);
                e.sendResponseHeaders(status.get(),bytes.length);
                e.getResponseBody().write(bytes);
            }
        });
        server.start();
        var client=new ContextInterpreter(server.getAddress().getPort(),"fixture");
        var q=ContextHost.parse("đổi buổi 2 sang 6h",false);
        var previous=Map.of("goal",List.of("GAIN"));
        try{
            for(int code:new int[]{400,429,500,200}){
                status.set(code);
                assertThat(client.run(q,previous,"SESSION",false,()->true,2000)).isNull();
            }
            body.set("{}");
            assertThat(client.run(q,previous,"SESSION",false,()->true,2000)).isNull();
            body.set(Files.readString(ContextHost.folder.resolve("answer.json")));
            var confirmed=new ContextShadow.Snapshot(q.message(),q.today(),q.zone(),q.domain(),q.intent(),q.scope(),null,false,1,Map.of("time",List.of("07:00")));
            var result=client.run(confirmed,previous,"SESSION",false,()->true,2000);
            assertThat(result.fields().get("time")).containsExactly("07:00");
            assertThat(result.question()).isNotEmpty();
            var mismatch=new ContextShadow.Snapshot(q.message(),q.today(),q.zone(),"MEALS","UPDATE","SESSION",null,false,1,Map.of());
            assertThat(client.run(mismatch,previous,"SESSION",false,()->true,2000).blocker()).isEqualTo("CONFLICT");
            wait.set(true);
            var version=new AtomicInteger(1);
            try(var pool=Executors.newVirtualThreadPerTaskExecutor()){
                var first=pool.submit(()->client.run(q,previous,"SESSION",false,()->version.get()==1,2000));
                assertThat(entered.await(1,TimeUnit.SECONDS)).isTrue();
                version.incrementAndGet();
                var second=pool.submit(()->client.run(q,previous,"SESSION",false,()->version.get()==2,2000));
                release.countDown();
                assertThat(first.get()).isNull();
                assertThat(second.get().fields()).containsEntry("session",List.of("2"));
            }
        }finally{release.countDown();server.stop(0);}
        assertThatThrownBy(()->client.run(q,previous,"SESSION",false,()->true,1000)).isInstanceOf(java.io.IOException.class);
        assertThat(previous).containsOnlyKeys("goal");
    }

    @Test @EnabledIfSystemProperty(named="qa.context.test",matches="true")
    void latencyAndWorkers() throws Exception {
        var q=ContextHost.parse("đổi buổi 2 sang 6h",false);
        try(var one=new ContextHost();var two=new ContextHost()){
            two.start(0);
            var expected=two.client.run(q,Map.of(),"PLAN",false,()->true,3000);
            for(int delay:new int[]{0,500,1500,2600}){
                one.start(delay);
                long start=System.nanoTime();
                if(delay==2600)assertThatThrownBy(()->one.client.run(q,Map.of(),"PLAN",false,()->true,300))
                    .isInstanceOf(java.net.http.HttpTimeoutException.class);
                else assertThat(one.client.run(q,Map.of(),"PLAN",false,()->true,3000).fields()).isEqualTo(expected.fields());
                System.out.println("G_DELAY "+delay+" "+(System.nanoTime()-start)/1000000);
            }
            assertThat(two.client.run(q,Map.of(),"PLAN",false,()->true,3000).fields()).isEqualTo(expected.fields());
        }
    }
}
