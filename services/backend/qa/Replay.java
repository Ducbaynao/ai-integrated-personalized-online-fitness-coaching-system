package com.fitnesscoaching.platform.modules.ai.application.service;
import java.util.*;
import java.io.*;
import java.net.*;
import java.time.*;
import java.nio.charset.StandardCharsets;
import tools.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;

/** Offline only. No provider or credentials. Reuse requires identical Snapshot. */
public class Replay {
    record Input(String id,String message,String today,String timezone,String domain,String scope,
        String waiting,boolean pending,String drafts,String reference,Map<String,List<String>> confirmed,
        Map<String,List<String>> temporary,Map<String,Object> snapshot,ContextInterpreter.Answer answer){}
    public static void main(String[] args)throws Exception{
        var json=new ObjectMapper();
        var in=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
        for(String line;(line=in.readLine())!=null;){
            var x=json.readValue(line,Input.class);
            var day=LocalDate.parse(x.today);
            var now=day.atTime(12,0).atZone(ZoneId.of(x.timezone)).toInstant();
            var tc=new AgentTimeContext(now,x.timezone,day,"MONDAY",now);
            var out=new LinkedHashMap<String,Object>();
            long start=System.nanoTime();
            var p=PlanIntent.parse(x.message,tc,new AgentDateResolver());
            out.put("parser",p);
            out.put("parserMs",(System.nanoTime()-start)/1e6);
            int drafts=x.drafts.equals("NONE")?0:x.drafts.equals("ONE")?1:2;
            var h=new HybridPlan(HybridPlan.Mode.SHADOW,(req,ms)->null);
            start=System.nanoTime();
            var hybrid=h.interpret(p,new HybridPlan.Context(drafts,x.pending,false,x.domain,new HashMap<>(x.confirmed),x.waiting),2000,()->true);
            out.put("hybrid",hybrid);
            out.put("hybridMs",(System.nanoTime()-start)/1e6);
            var s=new ContextShadow.Snapshot(x.message,x.today,x.timezone,x.domain,p.action().name(),x.scope,x.waiting,x.pending,drafts,x.confirmed);
            out.put("route",ContextInterpreter.route(s));
            var http=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
            http.createContext("/internal/v1/workflows/intent/interpret/context",ex->{
                try(ex){
                    if(x.answer==null||!json.readTree(ex.getRequestBody()).equals(json.valueToTree(x.snapshot))){
                        ex.sendResponseHeaders(409,-1);return;
                    }
                    var bytes=json.writeValueAsBytes(x.answer);
                    ex.sendResponseHeaders(200,bytes.length);
                    ex.getResponseBody().write(bytes);
                }
            });
            http.start();
            try{
                var client=new ContextInterpreter(http.getAddress().getPort(),"offline");
                out.put("context",client.run(s,x.temporary,x.scope,x.reference.equals("SELECTED"),()->true,2250));
            }finally{http.stop(0);}
            System.out.write(("ROW "+json.writeValueAsString(out)+"\n").getBytes(StandardCharsets.UTF_8));
        }
    }
}
