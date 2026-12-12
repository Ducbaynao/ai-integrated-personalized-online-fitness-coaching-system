package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;
import java.util.regex.Pattern;

/** Changes only an isolated draft copy. The caller must recompute nutrition before commit. */
final class ScopedMealEdit {
    private ScopedMealEdit() {}
    private static final Pattern SLOT=Pattern.compile("bữa (sáng|trưa|tối|phụ)");
    private static final Pattern PORTION=Pattern.compile("([1-9][0-9]{0,3}) *(g|ml|phần) (.{1,80})");
    private record Meal(String date,Map<String,Object> meal,List<Map<String,Object>> items) {}

    static boolean isItemEdit(String text) {
        return text.matches("thêm [1-9][0-9]* *g nữa|(?:thêm|bỏ|xóa|không ăn) .*bữa .*|(?:đổi|thay) bữa .* thành [0-9]+ *(?:g|ml|phần) .*");
    }

    @SuppressWarnings("unchecked")
    static boolean edit(String text, LocalDate start, Map<?,?> days,Map<String,Object> ref,Map<?,?> previous) {
        var slot=SLOT.matcher(text);
        var more=Pattern.compile("thêm ([1-9][0-9]{0,3}) *g nữa").matcher(text);
        boolean increment=more.matches();
        if (increment ? previous.get("item")==null : !slot.find()) return false;
        String wanted=increment?"":switch(slot.group(1)){
            case "sáng"->"BREAKFAST";case "trưa"->"LUNCH";case "tối"->"DINNER";default->"SNACK";
        };
        if (!increment && slot.find()) return false;
        List<Meal> matches=new ArrayList<>();
        for (var entry:days.entrySet()) {
            String date=entry.getKey().toString();
            if (increment ? !date.equals(previous.get("date")) : !ScopedPlanEdit.selected(text,start,date)) continue;
            if (!(entry.getValue() instanceof Map<?,?> day) || !(day.get("meals") instanceof List<?> meals)) return false;
            for (var value:meals) {
                var meal=(Map<String,Object>)value;
                if (meal.get("mealId")==null || !(meal.get("items") instanceof List<?> items)) continue;
                if (increment ? previous.get("meal").equals(meal.get("mealId")) : wanted.equals(meal.get("mealSlot")))
                    matches.add(new Meal(date,meal,(List<Map<String,Object>>)items));
            }
        }
        if (matches.size()!=1) return false;
        var target=matches.getFirst();
        var items=target.items();
        ref.put("date",target.date());
        ref.put("meal",target.meal().get("mealId"));
        if (increment) {
            var found=items.stream().filter(i->previous.get("item").equals(i.get("itemId"))).toList();
            if (found.size()!=1 || !"GRAM".equals(found.getFirst().get("basis"))
                    || !(found.getFirst().get("quantity") instanceof Number amount)) return false;
            var quantity=new java.math.BigDecimal(amount.toString()).add(new java.math.BigDecimal(more.group(1)));
            if (quantity.compareTo(java.math.BigDecimal.valueOf(10000))>0) return false;
            found.getFirst().put("quantity",quantity);
            ref.put("item",previous.get("item"));
            return true;
        }
        var drop=Pattern.compile("(?:bỏ|xóa|không ăn) (?:món )?(.+?) (?:khỏi|trong|ở) bữa .*").matcher(text);
        if (drop.matches()) {
            if (items.size()<2) return false;
            String name=drop.group(1);
            var found=items.stream().filter(i->name.equals("cuối cùng")
                    ? Integer.valueOf(items.size()).equals(i.get("sequenceNumber"))
                    : name.equalsIgnoreCase(Objects.toString(i.get("foodNameQuery"),""))).toList();
            if (found.size()!=1 || found.getFirst().get("itemId")==null) return false;
            items.remove(found.getFirst());
            for (int i=0;i<items.size();i++) items.get(i).put("sequenceNumber",i+1);
            return true;
        }
        if (text.matches("(?:bỏ|xóa) bữa phụ(?: ngày .+)?")) {
            var meals=(List<?>)((Map<?,?>)days.get(target.date())).get("meals");
            return meals.size()>1 && meals.remove(target.meal());
        }
        var add=Pattern.compile("thêm (.+?) vào bữa .*").matcher(text);
        var replace=Pattern.compile("(?:thay|đổi) bữa .+? thành (.+)").matcher(text);
        if (!add.matches() && !replace.matches()) return false;
        if (replace.matches()) items.clear();
        String[] parts=(add.matches()?add.group(1):replace.group(1)).split(" và ");
        for (String part:parts) {
            var match=PORTION.matcher(part);
            if (!match.matches()) return false;
            String id=UUID.randomUUID().toString();
            String basis=switch(match.group(2)) { case "ml" -> "MILLILITRE"; case "phần" -> "SERVING"; default -> "GRAM"; };
            items.add(new LinkedHashMap<>(Map.of("itemId",id,"sequenceNumber",items.size()+1,"basis",basis,
                    "quantity",Integer.parseInt(match.group(1)),"foodNameQuery",match.group(3))));
            if (parts.length==1) ref.put("item",id);
        }
        return true;
    }
}
