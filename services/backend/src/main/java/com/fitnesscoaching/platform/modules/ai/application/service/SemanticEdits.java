package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.regex.*;

/** Scoped, non-executable suggestions. References are language labels, never identifiers. */
public final class SemanticEdits {
    public enum Operation { CREATE,READ,UPDATE,MOVE,REPLACE,ADD,REMOVE,KEEP,CANCEL,RESUME }
    public record Edit(Operation operation,String domain,String scope,String reference,String source,
                       String destination,String value,String evidence,Set<String> preserved,
                       List<String> missing,boolean conflict){
        public boolean executable(){return false;}
        public boolean confirmationRequired(){return operation!=Operation.READ;}
    }
    private static final String DAY="(?:thứ (?:hai|ba|tư|năm|sáu|bảy)|chủ nhật)";
    private static final Pattern MOVE=Pattern.compile("(?:chuyển|dời|đổi) (?:buổi )?(?:tập )?("+DAY+") (?:sang|qua) ("+DAY+")");
    private static final Pattern REPLACE=Pattern.compile("(?:đổi|thay) (bữa (?:sáng|trưa|tối)) ngày (?:thứ )?(\\d+) từ (.+?) (?:sang|bằng) (\\d+)\\s*g (.+)");
    private static final Pattern EDIT=Pattern.compile("(đổi|bỏ|xóa|thêm|sửa|chuyển) (buổi(?: tập)?|bài|bữa|món|ngày) (.+?)(?: (?:sang|thành|lúc) (.+))?$");
    public static List<Edit> parse(String text){
        var msg=text.toLowerCase(Locale.ROOT).replaceAll("\\s+"," ").replaceAll("[.!]+$","").strip();
        Set<String> keep=new LinkedHashSet<>();
        if(msg.contains("giữ nguyên giờ"))keep.add("time");
        if(msg.contains("ngày khác giữ nguyên"))keep.add("otherDays");
        List<Edit> list=new ArrayList<>();
        for(String part:msg.split("\\s*[,;]\\s*| và (?=đổi |bỏ |thêm |sửa |xóa |chuyển )")){
            var move=MOVE.matcher(part);
            var meal=REPLACE.matcher(part);
            var edit=EDIT.matcher(part);
            if(move.matches()){
                list.add(new Edit(Operation.MOVE,"WORKOUT","SESSION",move.group(1),move.group(1),move.group(2),null,part,Set.copyOf(keep),List.of("session"),move.group(1).equals(move.group(2))));
            }else if(meal.matches()){
                list.add(new Edit(Operation.REPLACE,"MEALS","DISH",meal.group(1)+" ngày "+meal.group(2),meal.group(3),meal.group(5),meal.group(4)+"g",part,Set.copyOf(keep),List.of("dish"),false));
            }else if(edit.matches()){
                String scope=switch(edit.group(2)){
                    case "bài"->"EXERCISE";case "món"->"DISH";case "bữa"->"MEAL";case "ngày"->"DAY";default->"SESSION";};
                String domain=switch(scope){case "MEAL","DISH"->"MEALS";case "DAY"->"UNKNOWN";default->"WORKOUT";};
                Operation op=switch(edit.group(1)){case "bỏ","xóa"->Operation.REMOVE;case "thêm"->Operation.ADD;default->Operation.UPDATE;};
                String value=edit.group(4);
                if(value!=null && value.matches("(?:[01]?\\d|2[0-3])h(?:[0-5]\\d)?")){
                    String[] hm=value.split("h");
                    value=String.format(Locale.ROOT,"%02d:%s",Integer.parseInt(hm[0]),hm.length==2?hm[1]:"00");
                }
                var ref=edit.group(3);
                boolean ambiguous=ref.matches(".*(?:\\d+h|\\d+:\\d+|thứ .+ và thứ).*") ||
                    value!=null && value.matches(".*\\d+h.*\\d+h.*");
                list.add(new Edit(op,domain,scope,ref,null,value,value,part,Set.copyOf(keep),List.of("target"),ambiguous));
            }
        }
        return list.stream().map(e->{
            boolean clash=list.stream().anyMatch(other->other!=e && e.scope.equals(other.scope) && e.reference.equals(other.reference)
                && (e.operation!=other.operation || !Objects.equals(e.destination,other.destination)));
            return !clash?e:new Edit(e.operation,e.domain,e.scope,e.reference,e.source,e.destination,e.value,e.evidence,e.preserved,e.missing,true);
        }).toList();
    }
}
