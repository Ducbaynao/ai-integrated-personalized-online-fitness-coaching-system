package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaPreview.Memory;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaEvidence.*;

final class QaMerge {
    record Evidence(List<String> parser,List<String> semantic,List<String> previous,List<String> confirmed,
                    List<String> negative,boolean correction,String method,String reason,List<String> value){}
    static final Set<String> SAFETY=Set.of("avoid","allergy","keep","safety","negation","change","equipment");
    static final Set<String> MULTI=Set.of("equipment","avoid","allergy","busy","free","food","weekday","rest");
    static final Map<String,Integer> MAX=Map.of("days",90,"minutes",180,"frequency",7,"count",100,"kg",500);
    static boolean allowed(String k,String v){
        if(k.equals("date")){
            try{java.time.LocalDate.parse(v);return true;}catch(java.time.DateTimeException invalid){return false;}
        }
        if(!MAX.containsKey(k))return true;
        try{
            double n=Double.parseDouble(v);
            return n>= (k.equals("minutes")?15:1) && n<=MAX.get(k) && (k.equals("kg")||v.matches("[1-9][0-9]*"));
        }catch(NumberFormatException ex){return false;}
    }
    static String merge(Memory m,PlanIntent p,ContextInterpreter.Result r,String msg){
        var a=r.answer();
        var parsed=candidates(p,msg,m.creating);
        var semantic=new TreeMap<String,List<String>>();
        var method=new TreeMap<String,String>();
        var neg=new TreeMap<String,List<String>>();
        var corrected=new HashSet<String>();
        var unresolved=new LinkedHashSet<String>(m.unresolved);
        boolean correction=p.correction()||msg.matches(".*\\b(doi thanh|chinh lai|sua thanh|khong phai|thay bang)\\b.*");
        if("CONFLICT".equals(r.blocker()))return "scope";
        if(m.creating && !a.domain().equals("UNKNOWN")){
            if(m.domain==null||m.domain.equals("UNKNOWN"))m.domain=a.domain();
            else if(!m.domain.equals(a.domain()))return "scope";
        }
        for(var f:a.facts()){
            if(f.negative())add(neg,f.name(),f.value());
            else if(r.fields().getOrDefault(f.name(),List.of()).contains(f.value())){
                add(semantic,f.name(),f.value());
                method.put(f.name(),f.source());
                if(f.corrected())corrected.add(f.name());
            }
        }
        if(p.reply().values().get("excludedEquipment") instanceof List<?> excluded)
            for(Object v:excluded)add(neg,"equipment",EQUIP.get(v.toString()));
        var previous=new TreeMap<>(m.fields);
        var keys=new TreeSet<String>();
        keys.addAll(previous.keySet());keys.addAll(parsed.keySet());keys.addAll(semantic.keySet());
        keys.addAll(m.confirmed.keySet());keys.addAll(neg.keySet());keys.addAll(a.conflicts());
        for(String need:a.missing())if(!need.equals("validation"))unresolved.add(need);
        var out=new TreeMap<String,List<String>>();
        m.evidence.clear();
        for(String k:keys){
            var old=previous.getOrDefault(k,List.of());
            var fixed=m.confirmed.getOrDefault(k,List.of());
            var base=fixed.isEmpty()?old:fixed;
            var left=parsed.getOrDefault(k,List.of());

            var right=semantic.getOrDefault(k,List.of());
            var excluded=new LinkedHashSet<>(m.denied.getOrDefault(k,List.of()));
            excluded.addAll(neg.getOrDefault(k,List.of()));
            boolean revise=corrected.contains(k)||correction&&(!left.isEmpty()||!right.isEmpty());
            var next=new LinkedHashSet<>(base);
            var incoming=new LinkedHashSet<>(left);
            incoming.addAll(right);
            String reason=fixed.isEmpty()?"CONTEXT":"CONFIRMED";
            if(revise)excluded.removeIf(v->incoming.contains(v)&&!neg.getOrDefault(k,List.of()).contains(v));
            boolean rejected=a.conflicts().contains(k);
            boolean conflict=incoming.stream().anyMatch(v->!allowed(k,v)) ||
                    !MULTI.contains(k)&&incoming.size()>1 ||
                    k.equals("equipment")&&incoming.contains("NONE")&&incoming.size()>1 ||
                    !fixed.isEmpty()&&!revise&&!fixed.containsAll(incoming) ||
                    !Collections.disjoint(fixed,excluded)&&!revise;
            if(rejected&&(SAFETY.contains(k)||left.isEmpty()||!base.isEmpty())){
                reason="REJECTED";
                if(!k.equals("window") && (SAFETY.contains(k)||!m.creating||!base.isEmpty()||
                    !Set.of("goal","location","minutes","frequency","days","start","date").contains(k)))unresolved.add(k);
            }else if(conflict){
                reason="CONFLICT";unresolved.add(k);
            }else{
                next.removeAll(excluded);
                incoming.removeAll(excluded);
                if(!incoming.isEmpty()){
                    if(!MULTI.contains(k)||incoming.contains("NONE"))next.clear();
                    if(k.equals("equipment")&&!incoming.contains("NONE"))next.remove("NONE");
                    next.addAll(incoming);
                    if(!a.missing().contains(k) && (!SAFETY.contains(k)||!right.isEmpty()))unresolved.remove(k);
                    reason=left.isEmpty()?"SEMANTIC":right.isEmpty()?"PARSER":"MERGED";
                }else if(!excluded.isEmpty())reason="NEGATED";
                if(revise&&!fixed.isEmpty())m.confirmed.put(k,List.copyOf(next));
                if(!excluded.isEmpty())m.denied.put(k,List.copyOf(excluded));else m.denied.remove(k);
            }
            if(!next.isEmpty())out.put(k,List.copyOf(next));
            m.evidence.put(k,new Evidence(left,right,old,fixed,List.copyOf(excluded),revise,
                method.getOrDefault(k,rejected?"REJECTED":left.isEmpty()?"CONTEXT":"PARSED"),reason,List.copyOf(next)));
        }
        if(neg.getOrDefault("equipment",List.of()).contains("WEIGHTS")||out.getOrDefault("equipment",List.of()).contains("NONE")){
            out.remove("kg");out.remove("count");
        }
        if(out.containsKey("busy")&&out.containsKey("free")&&!Collections.disjoint(out.get("busy"),out.get("free")))unresolved.add("busy");
        if(out.containsKey("busy")&&out.containsKey("weekday")&&!Collections.disjoint(out.get("busy"),out.get("weekday")))unresolved.add("busy");
        if(!out.containsKey("date")&&out.getOrDefault("start",List.of()).contains("NEXT_WEEK")&&r.fields().containsKey("date"))
            out.put("date",r.fields().get("date"));
        out.remove("endDate");
        if(out.containsKey("date")&&out.containsKey("days")){
            String last=java.time.LocalDate.parse(out.get("date").getFirst())
                    .plusDays(Integer.parseInt(out.get("days").getFirst())-1L).toString();
            out.put("endDate",List.of(last));
            m.evidence.put("endDate",new Evidence(List.of(),List.of(),previous.getOrDefault("endDate",List.of()),
                List.of(),List.of(),false,"DERIVED","INCLUSIVE_RANGE",List.of(last)));
        }
        if(msg.matches("(?:toi )?khong tap duoc thu (hai|ba|tu|nam|sau|bay)") && parsed.containsKey("busy"))
            unresolved.remove("negation");
        m.unresolved=new ArrayList<>(unresolved);
        m.fields=out;
        m.scope=r.scope();
        m.semanticStatus=a.decision();
        m.proposal=null;
        if(!unresolved.isEmpty())return unresolved.iterator().next();
        return null;
    }
}
