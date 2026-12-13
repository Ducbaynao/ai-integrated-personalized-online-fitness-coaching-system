package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.nio.file.*;
import java.time.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;
import static org.assertj.core.api.Assertions.assertThat;

/** Test classpath only. provider has no internet transport. */
public class ContextHost implements ContextShadow,AutoCloseable {
    static final Path reports=Path.of("../../reports").toAbsolutePath().normalize();
    static final Path folder=reports.resolve("agent-conversation-m4.2g-20261213");
    static final ObjectMapper JSON=new ObjectMapper();
    final String auth=UUID.randomUUID().toString();
    Process worker;
    ContextInterpreter client;
    public final CompletableFuture<String> observed=new CompletableFuture<>();
    public int calls;
    Path hostPath(){return folder.resolve("host.py");}
    int workerPort;
    public void start(int delay) throws Exception {
        close();
        Path python=Path.of("../ai-service/.venv",System.getProperty("os.name").startsWith("Windows")?"Scripts/python.exe":"bin/python").toAbsolutePath();
        var builder=new ProcessBuilder(python.toString(),"-I",hostPath().toString(),""+delay).directory(folder.toFile());
        builder.environment().keySet().removeIf(k->!Set.of("PATH","SYSTEMROOT","TEMP","TMP","WINDIR").contains(k.toUpperCase(Locale.ROOT)));
        worker=builder.redirectError(ProcessBuilder.Redirect.INHERIT).start();
        worker.getOutputStream().write((auth+"\n").getBytes());
        worker.getOutputStream().close();
        String port=worker.inputReader().readLine();
        if(port==null)throw new IllegalStateException("host startup");
        workerPort=Integer.parseInt(port);client=new ContextInterpreter(workerPort,auth);
    }
    public void close(){if(worker!=null)worker.destroyForcibly();}
    @Override public void observe(Snapshot s,BooleanSupplier current){
        try{
            calls++;
            var r=client.run(s,Map.of(),"PLAN",false,current,2600);
            observed.complete(r==null?"DISCARDED":"VALID");
        }catch(Exception e){observed.completeExceptionally(e);}
    }
    static Snapshot parse(String msg,boolean pending){
        var time=Instant.parse("2026-12-13T02:00:00Z");
        var clock=new AgentTimeContext(time,"Asia/Ho_Chi_Minh",LocalDate.parse("2026-12-13"),"MONDAY",time);
        var p=PlanIntent.parse(msg,clock,new AgentDateResolver());
        return new Snapshot(msg,clock.localToday().toString(),clock.timezone(),p.domain()==null?"UNKNOWN":p.domain().name(),p.action().name(),p.scope().name(),null,pending,0,Map.of());
    }
    public void exercise(JdbcTemplate db) throws Exception {
        ContextCheckpoint.verify(db);
        db.execute("create table if not exists cv13_test_changes(session uuid,draft text,step int,edits text,primary key(session,draft,step))");
        db.execute("create table if not exists cv13_test_state(session uuid, draft text, step int, payload text, primary key(session,draft))");
        var log=new ArrayList<Map<String,Object>>();
        var failures=new ArrayList<String>();
        int chain=0;
        for(var file:List.of(reports.resolve("agent-conversation-m4.2f-20261213/chains.txt"),folder.resolve("chains.txt"))){
            String digest=HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(file)));
            assertThat(digest).isIn("1c0941ba98db85a392147df9a18e2e87a0005c516f4f09d5171e0c1e86c6b49d","e431c9c24685f785f72bcd20269d00d9e99a6c4c1768339cf59c85c16be5f65a");
            for(String block:Files.readString(file).replace("\r","").strip().split("\\n\\n")){
                chain++;
                UUID session=UUID.randomUUID();
                String draft="-";
                db.execute("create table if not exists cv13_test_titles(session uuid,title text,draft text)");
                db.update("insert into cv13_test_titles values(?,?,?)",session,"giáo án giảm cân",UUID.randomUUID().toString());
                int turn=0;
                for(String line:block.split("\\R")){
                    turn++;
                    String[] parts=line.split("\\|",-1);
                    String message=parts[0];
                    String key=chain+"."+turn;
                    boolean choose=message.startsWith("@");
                    if(message.toLowerCase(Locale.ROOT).contains("vừa tạo") && draft.equals("-")){
                        var matches=db.queryForList("select draft from cv13_test_titles where session=? and ? like title || ' %'",String.class,session,message.toLowerCase(Locale.ROOT));
                        if(matches.size()==1){
                            db.update("update cv13_test_state set draft=? where session=? and draft='-'",matches.getFirst(),session);
                            draft=matches.getFirst();
                        }
                    }
                    if(choose){
                        String target=message.substring(1);
                        if(draft.equals("-"))db.update("update cv13_test_state set draft=? where session=? and draft='-'",target,session);
                        draft=target;
                    }
                    var stored=db.query("select payload from cv13_test_state where session=? and draft=?",(rs,n)->JSON.readValue(rs.getString(1),ContextInterpreter.Result.class),session,draft);
                    var old=stored.isEmpty()?null:stored.getFirst();
                    Map<String,List<String>> fields=old==null?Map.of():old.fields();
                    var row=new LinkedHashMap<String,Object>();
                    row.put("key",key);row.put("selected",!draft.equals("-"));
                    if(!choose){
                        long begin=System.nanoTime();
                        var request=parse(message,old!=null&&!fields.isEmpty());
                        row.put("parser",System.nanoTime()-begin);
                        if(old!=null)request=new Snapshot(request.message(),request.today(),request.zone(),
                            request.domain(),request.intent(),request.scope(),old.blocker(),request.pending(),draft.equals("-")?0:1,Map.of());
                        row.put("route",ContextInterpreter.route(request));
                        var r=client.run(request,fields,old==null?"PLAN":old.scope(),!draft.equals("-"),()->true,3000);
                        if(r==null){failures.add(key+" skipped");continue;}
                        if(chain==7 && turn==1)assertThat(r.blocker()).isEqualTo("TARGET");
                        if(chain==9 && turn==1)assertThat(r.blocker()).isEqualTo("UNIT");
                        if(chain==16 && turn>1)assertThat(r.question()).isEmpty();
                        if(chain==7 && turn==4)assertThat(r.question()).isEmpty();
                        if(chain==14 && turn==3){
                            assertThat(draft).isNotEqualTo("-");
                            assertThat(r.scope()).isEqualTo("SESSION");
                            assertThat(r.question()).isEmpty();
                        }
                        if(chain==18 && turn<=2)assertThat(r.answer().intent()).isEqualTo("AVAILABILITY");
                        if(chain==23 && turn==1)assertThat(r.answer().changes()).hasSize(2);
                        if(chain==15 && turn==2)assertThat(r.question()).isEmpty();
                        row.put("total",System.nanoTime()-begin);
                        row.put("http",r.http());row.put("merge",r.merge());row.put("validation",r.validation());row.put("snapshot",r.snapshot());
                        row.put("blocker",r.blocker());row.put("scope",r.scope());row.put("ask",r.question());row.put("intent",r.answer().intent());
                        fields=r.fields();
                        if(r.answer().changes().size()>1)
                            db.update("insert into cv13_test_changes values (?,?,?,?) on conflict do nothing",session,draft,turn,JSON.writeValueAsString(r.answer().changes()));
                        if("MULTIPLE".equals(r.blocker()))
                            assertThat(db.queryForObject("select count(*) from cv13_test_changes where session=? and draft=?",Integer.class,session,draft)).isPositive();
                        db.update("insert into cv13_test_state values(?,?,?,?) on conflict(session,draft) do update set step=excluded.step,payload=excluded.payload where cv13_test_state.step < excluded.step",session,draft,turn,JSON.writeValueAsString(r));
                    }
                    if(!choose && "READ".equals(row.get("intent"))){
                        var answer=db.queryForObject("select payload from cv13_test_state where session=? and draft=?",String.class,session,draft);
                        var view=new TreeMap<>(fields);
                        for(var fact:JSON.readValue(answer,ContextInterpreter.Result.class).answer().facts())if(!fact.negative())view.put(fact.name(),List.of(fact.value()));
                        fields=view;
                    }
                    if(parts.length==3)row.put("expectedQuestion",!parts[2].equals("-"));
                    row.put("fields",fields);
                    log.add(row);
                    for(String pair:parts[1].split(" ")){
                        if(pair.isBlank())continue;
                        String[] kv=pair.split("=");
                        if(pair.startsWith("!")?fields.containsKey(pair.substring(1)):!fields.getOrDefault(kv[0],List.of()).contains(kv[1]))
                            failures.add(key+" "+pair);
                    }
                    if(chain==13 && turn==7)assertThat(fields.get("date")).containsExactly("2026-12-14");
                }
            }
        }
        assertThat(chain).isEqualTo(24);
        JSON.writeValue(Path.of("target/g-chains.json").toFile(),log);
        JSON.writeValue(Path.of("target/g-errors.json").toFile(),failures);
        assertThat(failures).isEmpty();
    }
}
