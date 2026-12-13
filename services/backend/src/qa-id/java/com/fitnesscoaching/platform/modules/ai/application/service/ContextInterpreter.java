package com.fitnesscoaching.platform.modules.ai.application.service;

import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.regex.Pattern;
import tools.jackson.databind.ObjectMapper;

/** Stateless adapter. No component scan, only test hosts construct it. */
public final class ContextInterpreter {
    static final String VERSION="cv13-context-qa1";
    public record Fact(String name,String value,String evidence,String source,Double confidence,boolean negative,boolean corrected,String origin,Boolean verified) {
        Fact(String name,String value,String evidence,String source,double confidence,boolean negative,boolean corrected){
            this(name,value,evidence,source,confidence,negative,corrected,"PARSER",false);
        }
        boolean acceptable(boolean aligned){
            boolean natural=Set.of("food","exercise","avoid","allergy").contains(name);
            if(!value.matches("[A-Za-z0-9_:./-]{1,40}") &&
                    !(aligned && natural && value.matches("[\\p{L}][\\p{L}0-9 ’'()-]{0,99}")))return false;
            if(!aligned)return confidence!=null && confidence>=0.8 && confidence<=1;
            return confidence==null && Boolean.TRUE.equals(verified) && "PROVIDER".equals(origin)
                && Set.of("DIRECT","DERIVED","NORMALIZED").contains(source);
        }
    }
    public record Answer(String version,String intent,String domain,String operation,String target,String reference,
        String scope,List<Fact> facts,List<String> constraints,List<String> preserved,List<String> changes,
        List<String> conflicts,List<String> missing,boolean clarify,String contract,String decision,Boolean executable) {}
    public record Result(Map<String,List<String>> fields,String scope,String question,String blocker,Answer answer,
                         long snapshot,long http,long validation,long merge) {}
    private static final Set<String> MANY=Set.of("equipment","allergy","avoid","window","rest","weekday","food","free","busy");
    private static final Set<String> LOCAL=Set.of("SESSION","EXERCISE","DISH","MEAL","DAY");
    private final ObjectMapper json=new ObjectMapper();
    private final HttpClient client=HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
        .followRedirects(HttpClient.Redirect.NEVER).proxy(HttpClient.Builder.NO_PROXY)
        .connectTimeout(Duration.ofMillis(500)).build();
    private final URI endpoint;
    private final String credential;
    public ContextInterpreter(int port,String credential){
        endpoint=URI.create("http://127.0.0.1:"+port+"/internal/v1/workflows/intent/interpret/context");
        this.credential=credential;
    }
    private static final Map<String,String> WEEKDAYS=Map.of("thu hai","MON","thu ba","TUE","thu tu","WED","thu nam","THU","thu sau","FRI","thu bay","SAT","chu nhat","SUN");
    static String clean(String message){return normalize(message).replaceFirst("[.!]+$","");}
    public static String route(ContextShadow.Snapshot s){
        String text=clean(s.message());
        if(s.message().length()>600 || text.matches("(?s).*(@|https?:|\\d{7}|[0-9a-f]{8}-[0-9a-f]{4}-|token|mat khau).*"))return "BLOCK";
        if(text.matches("u|ok|cam on"))return "SKIP";
        if(text.matches("doi no di|nhu truoc|cai do|buoi cuoi|doi cai kia|ke hoach nao|mon do|hom ay|lan truoc|cai cu"))return "CLARIFICATION_REQUIRED";
        if(text.matches("huy(?: yeu cau)?") || s.pending() && (WEEKDAYS.containsKey(text) || text.matches(
            "(?:[01]?\\d|2[0-3])(?:h(?:[0-5]\\d)?|:[0-5]\\d)|[1-7] buoi|[1-9]\\d? tuan|(?:[1-9]\\d?|[12]\\d\\d) phut|tai nha|o nha|khong co dung cu|dong y|quay lai|tiep tuc")))
            return "LOCAL_RESOLVED";
        return text.matches(".*(?:[,;?]|khong|doi|chuyen|sua|giu|quay lai|ban nhap|thay|bo |chi | va |tiep tuc).*")
            || "UPDATE".equals(s.intent()) || "UNKNOWN".equals(s.intent())?"SEMANTIC_REQUIRED":"SEMANTIC_OPTIONAL";
    }
    static Answer localAnswer(ContextShadow.Snapshot s,String route){
        String text=clean(s.message());
        String action="INFORM";
        List<Fact> facts=new ArrayList<>();
        boolean ask=route.equals("CLARIFICATION_REQUIRED");
        if(!ask){
            String k=null,v=null;
            if(text.matches("huy(?: yeu cau)?"))action="CANCEL";
            else if(text.equals("quay lai")||text.equals("tiep tuc"))action="RESUME";
            else if(WEEKDAYS.containsKey(text)){k="weekday";v=WEEKDAYS.get(text);}
            else if(text.endsWith(" nha")){k="location";v="HOME";}
            else if(text.equals("khong co dung cu")){k="equipment";v="NONE";}
            else if(text.matches("\\d+ (buoi|tuan|phut)")){
                var parts=text.split(" ");
                k=switch(parts[1]){case "buoi"->"frequency";case "tuan"->"days";default->"minutes";};
                v=k.equals("days")?Integer.toString(Integer.parseInt(parts[0])*7):parts[0];
            }else if(text.matches("\\d+[:h]\\d*")){
                var parts=text.split("[:h]");
                k="time";v=String.format(Locale.ROOT,"%02d:%s",Integer.parseInt(parts[0]),parts.length>1?parts[1]:"00");
            }
            if(k!=null)facts.add(new Fact(k,v,text,"NORMALIZED",1,false,false));
        }
        return new Answer(VERSION,action,"UNKNOWN",action,"PLAN","","PLAN",facts,List.of(),List.of(),List.of(),List.of(),ask?List.of("target"):List.of(),ask,null,null,null);
    }
    static Map<String,List<String>> wire(Map<String,List<String>> values){
        var copy=new TreeMap<>(values);
        copy.remove("date");
        copy.remove("endDate");
        return copy;
    }
    public Result run(ContextShadow.Snapshot s,Map<String,List<String>> previous,String local,boolean selected,
                      BooleanSupplier current,long timeout) throws java.io.IOException,InterruptedException {
        long start=System.nanoTime();
        String decision=route(s);
        if(Set.of("BLOCK","SKIP").contains(decision))return null;
        Answer a;
        long sent=start,received=start;
        if(!decision.startsWith("SEMANTIC"))a=localAnswer(s,decision);
        else {
        var body=new LinkedHashMap<String,Object>();
        body.put("version",VERSION);body.put("message",s.message());body.put("language","vi");
        body.put("today",s.today());body.put("timezone",s.zone());
        body.put("domain",Set.of("WORKOUT","MEALS","BOTH").contains(s.domain())?s.domain():"UNKNOWN");
        body.put("pending",s.pending());body.put("waiting",s.waiting());
        // Absolute calendar anchors stay authoritative in Spring. The R2 privacy
        // filter rejects digit sequences in ISO dates, including our own derived date.
        body.put("confirmed",wire(s.confirmed()));body.put("temporary",wire(previous));
        body.put("drafts",s.drafts()==0?"NONE":s.drafts()==1?"ONE":"MANY");
        body.put("scope",local);body.put("target",selected?local:"UNKNOWN");
        body.put("reference",selected?"SELECTED":s.drafts()==0?"NONE":"UNRESOLVED");
        var req=HttpRequest.newBuilder(endpoint).timeout(Duration.ofMillis(timeout))
                .header("Content-Type","application/json").header("X-Internal-Service-Key",credential)
                .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body))).build();
        sent=System.nanoTime();
        var response=client.send(req,HttpResponse.BodyHandlers.ofByteArray());
        received=System.nanoTime();
        if(response.statusCode()!=200 || response.body().length>65536)return null;
        try {a=json.readValue(response.body(),Answer.class);}
        catch(tools.jackson.core.JacksonException malformed){return null;}
        }
        if(a==null || !VERSION.equals(a.version()) || a.facts()==null || a.facts().size()>64 ||
            a.scope()==null || a.domain()==null || a.intent()==null || a.operation()==null || a.target()==null ||
            a.missing()==null || a.conflicts()==null || a.changes()==null || a.preserved()==null ||
            a.constraints()==null || a.reference()==null || !a.scope().equals(a.target()) ||
            !Set.of("PLAN","SESSION","EXERCISE","MEAL","DISH","WEEK","DAY","UNKNOWN").contains(a.scope()))return null;
        long checked=System.nanoTime();
        boolean aligned=a.contract()!=null;
        if(aligned && (!"cv13-r2".equals(a.contract()) || !Boolean.FALSE.equals(a.executable())
            || !Set.of("VALID","PARTIAL").contains(a.decision())))return null;
        var out=new TreeMap<>(previous);
        out.putAll(s.confirmed());
        boolean conflict=(!aligned || !"PARTIAL".equals(a.decision())) && (!a.conflicts().isEmpty() || a.missing().contains("validation"));
        var scope=LOCAL.contains(local)?local:a.scope();
        if(LOCAL.contains(s.scope()) && !LOCAL.contains(scope) && a.intent().equals("UPDATE")){
            scope=s.scope();
            conflict=true;
        }
        if("UPDATE".equals(s.intent()) && a.intent().equals("CREATE") && LOCAL.contains(s.scope()))conflict=true;
        boolean mealContinuation=(Set.of("DISH","MEAL").contains(local) || Set.of("DISH","MEAL").contains(a.scope())) && a.domain().equals("MEALS")
            && a.facts().stream().anyMatch(f->Set.of("grams","food","meal").contains(f.name()));
        if(!mealContinuation && (("WORKOUT".equals(s.domain()) && a.domain().equals("MEALS")) ||
           ("MEALS".equals(s.domain()) && a.domain().equals("WORKOUT"))))conflict=true;
        if(LOCAL.contains(local) && LOCAL.contains(a.scope()) && !local.equals(a.scope())){
            if((local.equals("MEAL")||local.equals("DAY")) && a.scope().equals("DISH"))scope="DISH";
            else conflict=true;
        }
        if(a.intent().equals("CANCEL")){out.clear();scope="PLAN";}
        else if(!a.intent().equals("READ")){
            for(var fact:a.facts()){
                if(fact==null || fact.name()==null || fact.value()==null || fact.evidence()==null ||
                   fact.evidence().isBlank() || !normalize(s.message()).contains(normalize(fact.evidence())) ||
                   !fact.acceptable(aligned)){
                    conflict=true;continue;
                }
                String key=fact.name(),value=fact.value();
                var values=new LinkedHashSet<>(out.getOrDefault(key,List.of()));
                if(s.confirmed().containsKey(key) && (fact.negative() || !values.contains(value))){
                    conflict=true;continue;
                }
                if(fact.negative()){
                    values.remove(value);
                    if(key.equals("equipment") && value.equals("WEIGHTS")){
                        for(var dependent:List.of("kg","count"))if(!s.confirmed().containsKey(dependent))out.remove(dependent);
                    }
                }else{
                    if(!MANY.contains(key) || key.equals("equipment") && value.equals("NONE"))values.clear();
                    if(key.equals("equipment") && !value.equals("NONE"))values.remove("NONE");
                    values.add(value);
                    if(key.equals("start") && !s.confirmed().containsKey("date"))out.remove("date");
                    if(key.equals("start") && value.equals("NEXT_WEEK") && !s.confirmed().containsKey("date"))
                        out.put("date",List.of(LocalDate.parse(s.today()).with(TemporalAdjusters.next(DayOfWeek.MONDAY)).toString()));
                }
                if(values.isEmpty())out.remove(key);else out.put(key,List.copyOf(values));
                if(!fact.negative() && (key.equals("free")||key.equals("busy"))){
                    var opposite=key.equals("free")?"busy":"free";
                    if(s.confirmed().containsKey(opposite)){conflict=true;continue;}
                    var remaining=new ArrayList<>(out.getOrDefault(opposite,List.of()));
                    remaining.remove(value);
                    if(remaining.isEmpty())out.remove(opposite);else out.put(opposite,List.copyOf(remaining));
                }
            }
        }
        boolean detail=s.pending() && a.scope().equals("PLAN") && a.facts().stream().anyMatch(f->Set.of("frequency","start").contains(f.name()));
        boolean pendingCreate=s.pending() && !selected && !LOCAL.contains(scope) && out.containsKey("days")
            && !Set.of("READ","PAUSE","AVAILABILITY","CANCEL").contains(a.intent());
        boolean suspended=Set.of("READ","PAUSE","LOG","CANCEL","AVAILABILITY").contains(a.intent());
        String blocker=decision.equals("CLARIFICATION_REQUIRED")?"TARGET":suspended?"NONE":a.missing().contains("unit")?"UNIT":conflict?"CONFLICT":
            a.changes().size()>1 || "MULTIPLE".equals(s.waiting())?"MULTIPLE":
            !selected && !detail && (a.intent().equals("UPDATE") || a.intent().equals("RESUME")&&!s.pending()
                || "TARGET".equals(s.waiting())&&LOCAL.contains(scope))?"TARGET":
            "END_MONTH".equals(first(out,"start"))?"DATE":
            (a.intent().equals("CREATE")||pendingCreate) && !out.containsKey("frequency") && !out.containsKey("diet") && !a.domain().equals("MEALS")?"FREQUENCY":
            pendingCreate && !out.containsKey("start")?"START":"NONE";
        String ask=switch(blocker){
            case "CONFLICT"->a.operation().equals("MOVE")?"Bạn muốn chuyển buổi tập nào?":"Bạn muốn giữ thông tin nào?";
            case "MULTIPLE"->"Bạn muốn chỉnh phần nào trước?";
            case "UNIT"->"Bạn muốn nói một tuần hay một tháng?";
            case "TARGET"->"Bạn muốn chỉnh giáo án nào?";
            case "DATE"->"Cụ thể là ngày nào?";
            case "FREQUENCY"->"Bạn tập được mấy buổi mỗi tuần?";
            case "START"->"Bạn muốn bắt đầu khi nào?";
            default->"";
        };
        if(blocker.equals(s.waiting()) && ("TARGET".equals(blocker) && Set.of("MEAL","DISH").contains(scope)
                || !a.facts().isEmpty() || blocker.equals("MULTIPLE") || blocker.equals("START") || blocker.equals("FREQUENCY"))
            && !a.intent().equals("RESUME"))ask="";
        if(suspended && !a.intent().equals("CANCEL") && s.waiting()!=null)blocker=s.waiting();
        if(!current.getAsBoolean() || System.nanoTime()-sent>timeout*1_000_000L)return null;
        if(aligned && conflict){
            blocker="CONFLICT";
            ask="Bạn muốn chỉnh phần nào của giáo án?";
        }
        return new Result(Map.copyOf(out),scope,ask,blocker,a,sent-start,received-sent,checked-received,System.nanoTime()-checked);
    }
    private static String first(Map<String,List<String>> fields,String key){
        var values=fields.get(key);
        return values==null || values.isEmpty()?"":values.getFirst();
    }
    private static String normalize(String text){
        return java.text.Normalizer.normalize(text.toLowerCase(Locale.ROOT).replace('đ','d'),java.text.Normalizer.Form.NFD)
            .replaceAll("\\p{M}","").replaceAll("\\s+"," ").strip();
    }
}
