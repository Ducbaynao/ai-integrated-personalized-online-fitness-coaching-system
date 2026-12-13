package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.regex.Pattern;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaPreview.Memory;

/** A turn can supply evidence without authorizing a workflow transition. */
final class QaEvidence {
    enum Mode { CREATE, CONTINUE, EDIT, ASK, CANCEL, PAUSE, HISTORY }
    static boolean negative(PlanIntent p,String s){
        return s.matches(".*\\b(khong|ko|k)\\b.*")||p.evidence().toLowerCase(Locale.ROOT).contains("đừng");
    }
    static boolean cancel(String s){return s.matches("huy(?: yeu cau)?|thoi bo di");}
    static boolean history(String s){
        return s.matches(".*(?:nghi tap|moi tap duoc|da tap duoc|da tap trong|giu nguyen|khong doi|hien tai).*");
    }
    static Mode decide(Memory m,PlanIntent p,ContextInterpreter.Answer a,String s,boolean drafts){
        if(cancel(s))return Mode.CANCEL;
        if(s.contains("whey") || p.action()==PlanIntent.Action.READ || a.intent().equals("READ"))return Mode.PAUSE;
        if(history(s))return Mode.HISTORY;
        boolean resume=p.reply().resume()||s.startsWith("tiep tuc");
        boolean edit=s.matches(".*\\b(doi|chuyen|sua|chinh|thay|bo|cap nhat)\\b.*");
        boolean local=s.matches(".*(?:buoi|ngay|mon|bua) (?:thu |so )?\\d+.*")||!"PLAN".equals(m.scope);
        boolean explicit=s.matches(".*\\b(tao|lap|xay dung|len|cho minh|cho toi|thiet ke|soan)\\b.*\\b(tap|giao an|chuong trinh|thuc don)\\b.*");
        boolean neg=negative(p,s);
        boolean newPlan=!neg&&!edit&&!resume &&
            (explicit || s.matches(".*muon tap.*") && p.reply().time().days()!=null);
        boolean selected=m.plan!=null||m.target!=null||!m.choices.isEmpty()||m.session!=null;
        if(newPlan && (selected || m.creating || !m.fields.isEmpty() || drafts && !s.contains("moi") && !explicit))return Mode.ASK;
        if(newPlan && !local && (a.intent().equals("CREATE") && a.scope().equals("PLAN")
            || p.action()==PlanIntent.Action.CREATE || explicit && !a.intent().equals("UPDATE")))return Mode.CREATE;
        if(newPlan || a.intent().equals("CREATE") && (selected||edit) && !m.creating)return Mode.ASK;
        if(m.creating && !selected && !local && !s.contains("giao an cu"))return Mode.CONTINUE;
        if(a.intent().equals("CREATE")&&!selected&&!resume)return Mode.ASK;
        return Mode.EDIT;
    }

    static final Map<String,String> SLOT=Map.ofEntries(
        Map.entry("trainingLocation","location"),Map.entry("preferredDaysPerWeek","frequency"),
        Map.entry("preferredSessionMinutes","minutes"),Map.entry("preferredTime","time"),
        Map.entry("dumbbellQuantity","count"),Map.entry("weightPerDumbbellKg","kg"),
        Map.entry("allergies","allergy"),Map.entry("foodRestrictions","avoid"),
        Map.entry("dietaryPreferences","diet"),Map.entry("limitations","avoid"),
        Map.entry("unavailableWeekdays","busy"),Map.entry("preferredWeekdays","weekday"));
    static final Map<String,String> EQUIP=Map.of("DUMBBELL","WEIGHTS","RESISTANCE_BAND","BAND","BENCH","BENCH");
    static void add(Map<String,List<String>> map,String k,Object value){
        if(value==null)return;
        String v=value.toString();
        if(!v.isBlank()&&!map.getOrDefault(k,List.of()).contains(v))
            map.computeIfAbsent(k,ignored->new ArrayList<>()).add(v);
    }
    static Map<String,List<String>> candidates(PlanIntent p,String s,boolean plan){
        var out=new TreeMap<String,List<String>>();
        var reply=p.reply();
        var time=reply.time();
        boolean correction=s.matches(".*khong phai .*(?:chi|ma la) .*");
        boolean negative=negative(p,s);
        if(plan&&!history(s)){
            if(correction){
                var n=Pattern.compile("(?:chi|ma la) (\\d{1,2}) (tuan|ngay|buoi)\\b").matcher(s);
                if(n.find()) {
                    int value=Integer.parseInt(n.group(1))*(n.group(2).equals("tuan")?7:1);
                    boolean freq=n.group(2).equals("buoi");
                    if(value>0&&value<=(freq?7:90))add(out,freq?"frequency":"days",value);
                }
            }else if(!negative && time.question()==null){
                if(time.days()!=null && time.days()>0 && time.days()<=90)add(out,"days",time.days());
                if(time.start()!=null && s.matches(".*(bat dau|tu |tuan sau|ngay mai|\\d+/\\d+).*"))add(out,"date",time.start());
            }
        }
        var unavailable=Pattern.compile("\\b(?:khong (?:the )?tap(?: duoc)?|ban|nghi) (?:vao )?(thu hai|thu ba|thu tu|thu nam|thu sau|thu bay|chu nhat)\\b").matcher(s);
        var names=Map.of("thu hai","MON","thu ba","TUE","thu tu","WED","thu nam","THU","thu sau","FRI","thu bay","SAT","chu nhat","SUN");
        while(unavailable.find())add(out,"busy",names.get(unavailable.group(1)));
        var slots=reply.values();
        if(!negative){
            Object goal=slots.get("temporaryGoal");
            if("WEIGHT_LOSS".equals(goal))add(out,"goal","LOSS");
            if("MUSCLE_GAIN".equals(goal))add(out,"goal","GAIN");
            if(slots.get("equipment") instanceof List<?> list)for(var v:list)add(out,"equipment",EQUIP.get(v.toString()));
            if(s.contains("buoi toi"))add(out,"window","EVENING");
            if(s.contains("buoi sang"))add(out,"window","MORNING");
            if(s.contains("buoi chieu"))add(out,"window","AFTERNOON");
            if(s.contains("an chay"))add(out,"diet","VEG");
            if(s.contains("bua trua"))add(out,"meal","LUNCH");
            if(s.contains("bua toi"))add(out,"meal","DINNER");
            if(s.contains("bua sang"))add(out,"meal","BREAKFAST");
            var ordinal=Pattern.compile("\\b(ngay|buoi) thu (\\d{1,2})\\b").matcher(s);
            while(ordinal.find())if(!ordinal.group(2).startsWith("0"))
                add(out,ordinal.group(1).equals("ngay")?"day":"session",ordinal.group(2));
            var qty=Pattern.compile("\\b(\\d{1,4}) *(g|gram|ml|khau phan)\\b").matcher(s);
            while(qty.find()){
                int n=Integer.parseInt(qty.group(1));
                String key=switch(qty.group(2)){case "ml"->"volumeMl";case "khau phan"->"portions";default->"grams";};
                if(n>0&&n<=(key.equals("portions")?100:5000))add(out,key,n);
            }
        }
        if(Boolean.TRUE.equals(slots.get("bodyweightOnly")))add(out,"equipment","NONE");
        SLOT.forEach((slot,key)->{
            if(negative&&!key.equals("busy"))return;
            Object v=slots.get(slot);
            if(v instanceof Collection<?> list){
                for(Object item:list){
                    String word=item.toString();
                    if(key.equals("weekday")||key.equals("busy"))word=word.substring(0,3);
                    if(key.equals("allergy"))word=switch(ContextInterpreter.clean(word)){
                        case "trung"->"EGG";case "dau phong","lac"->"PEANUT";case "sua"->"MILK";default->word;
                    };
                    add(out,key,word);
                }
            }else add(out,key,v);
        });
        return out;
    }
}
