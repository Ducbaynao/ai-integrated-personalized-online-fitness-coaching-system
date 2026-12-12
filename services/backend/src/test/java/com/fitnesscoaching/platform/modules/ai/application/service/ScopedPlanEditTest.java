package com.fitnesscoaching.platform.modules.ai.application.service;
import org.junit.jupiter.api.Test;
import java.time.*;
import java.util.*;
import static org.assertj.core.api.Assertions.assertThat;

class ScopedPlanEditTest {
    @Test void reducesOnlyUnambiguousExercise() {
        var ex=new HashMap<String,Object>(Map.of("itemId","stable","sets",4));
        Map<String,Object> days=Map.of("2027-01-01",Map.of("exercises",List.of(ex)));
        assertThat(ScopedPlanEdit.workout("giảm bài này từ 4 hiệp xuống 3 hiệp",LocalDate.of(2027,1,1),days,null,null)).isTrue();
        assertThat(ex).containsEntry("sets",3).containsEntry("itemId","stable");
    }

    @Test void offsetsAndLegacyAmbiguity() {
        var date=LocalDate.of(2027,1,1);
        var exs=List.of("18:00","18:15","18:30").stream().map(time->new HashMap<>(Map.of("time",time))).toList();
        Map<String,Object> days=Map.of(date.toString(),Map.of("exercises",exs,"estimatedDurationMinutes",45));
        assertThat(ScopedPlanEdit.workout("chuyển buổi đầu sang 19h",date,days,null,"19:00")).isFalse();
        exs.forEach(e->e.put("sessionId","a"));
        assertThat(ScopedPlanEdit.workout("chuyển buổi đầu sang 19h",date,days,null,"19:00")).isTrue();
        assertThat(exs.stream().map(e->e.get("time"))).containsExactly("19:00","19:15","19:30");
    }

    @Test void chronologicalSessionsSkipRestAndMeals() {
        var start=LocalDate.of(2026,12,31);
        Map<String,Object> early=new HashMap<>(Map.of("time","06:00","sessionId","a"));
        Map<String,Object> late=new HashMap<>(Map.of("time","15:00","sessionId","b"));
        Map<String,Object> days=Map.of("2027-01-02",Map.of("exercises",List.of(late,early),"estimatedDurationMinutes",45),
                "2026-12-31",Map.of("isRestDay",true),"2027-01-01",Map.of("meals",List.of("Breakfast")));
        assertThat(ScopedPlanEdit.workout("chuyển buổi đầu sang 15h10",start,days,null,"15:10")).isFalse();
        assertThat(ScopedPlanEdit.workout("chuyển buổi đầu sang 19h",start,days,null,"19:00")).isTrue();
        assertThat(early.get("time")).isEqualTo("19:00");
        assertThat(late.get("time")).isEqualTo("15:00");
        assertThat(ScopedPlanEdit.workout("chuyển buổi thứ hai sang 6 giờ sáng",start,days,null,"06:00")).isTrue();
        assertThat(early.get("time")).isEqualTo("06:00");
    }

    @Test void moveAndSwapRequireUniqueWeekdays() {
        var start=LocalDate.of(2026,12,7);
        Map<String,Object> days=new HashMap<>();
        for (int n : List.of(0,2,4)) {
            String key=start.plusDays(n).toString();
            days.put(key,Map.of("date",key,"exercises",List.of(Map.of("time","18:00","sessionId","s"+n))));
        }
        days.put("2026-12-10",Map.of("isRestDay",true));
        assertThat(ScopedPlanEdit.workout("thứ tư tôi bận, chuyển buổi tập sang thứ năm",start,days,null,null)).isTrue();
        assertThat(days.get("2026-12-10").toString()).contains("s2","18:00");
        String swap="đổi lịch tập thứ hai và thứ sáu cho nhau";
        assertThat(ScopedPlanEdit.workout(swap,start,days,null,null)).isTrue();
        assertThat(days.get("2026-12-11").toString()).contains("s0");
        days.put("2026-12-14",Map.of("isRestDay",true));
        assertThat(ScopedPlanEdit.workout(swap,start,days,null,null)).isFalse();
    }

    @Test void durationOnlyTargetsUniqueTimedExerciseAndRejectsWrongUnits() {
        var date=LocalDate.of(2027,1,1);
        Map<String,Object> plank=new HashMap<>(Map.of("displayName","Plank","kind","DURATION",
                "count",60,"itemId","p","sessionId","s","restSeconds",40));
        Map<String,Object> days=Map.of(date.toString(),Map.of("exercises",List.of(plank)));
        Map<String,Object> reference=new HashMap<>();
        assertThat(ScopedPlanEdit.workout("giảm thời gian plank xuống 30 giây",date,days,null,null,
                null,reference,Map.of())).isTrue();
        assertThat(plank.get("count")).isEqualTo(30);
        for (String text:List.of("mỗi hiệp 12 lần","mỗi hiệp 10 giây","nghỉ giữa hiệp 15 lần"))
            assertThat(ScopedPlanEdit.workout(text,date,days,null,null,null,new HashMap<>(),reference)).isFalse();
        assertThat(plank.get("restSeconds")).isEqualTo(40);
        plank.put("kind","REPS");
        assertThat(ScopedPlanEdit.workout("giảm thời gian plank xuống 10 giây",date,days,null,null)).isFalse();
    }

    @Test void moveAcrossMonthPreservesAllOffsetsAndRejectsMealCollision() {
        var start=LocalDate.of(2027,1,31);
        Map<String,Object> days=new HashMap<>();
        var items=List.of(new HashMap<>(Map.of("sessionId","x","time","17:30")),
                new HashMap<>(Map.of("sessionId","x","time","17:45")));
        days.put(start.toString(),new HashMap<>(Map.of("exercises",items,"estimatedDurationMinutes",45)));
        var dest=start.plusDays(1).toString();
        days.put(dest,Map.of("isRestDay",true,"exercises",List.of()));
        var meal=Map.of("meals",List.of(Map.of("time","18:00")));
        String move="chuyển buổi đầu sang ngày 2";
        assertThat(ScopedPlanEdit.workout(move,start,days,Map.of("days",Map.of(dest,meal)),null)).isFalse();
        assertThat(ScopedPlanEdit.workout(move,start,days,null,null)).isTrue();
        assertThat(((Map<?,?>)days.get(dest)).get("exercises")).isEqualTo(items);
        assertThat(((Map<?,?>)days.get(start.toString())).get("isRestDay")).isEqualTo(true);
        var tied=List.of(Map.of("sessionId","a","time","17:30"),Map.of("sessionId","b","time","17:30"));
        days.put(dest,Map.of("exercises",tied));
        assertThat(ScopedPlanEdit.workout("chuyển buổi đầu sang 19h",start,days,null,"19:00")).isFalse();
    }

    @Test void sameNamedRowsInOneSessionRequireDisambiguation() {
        var first=new HashMap<String,Object>(Map.of("sessionId","s","displayName","Row","itemId","one","sets",4));
        var second=new HashMap<String,Object>(Map.of("sessionId","s","displayName","Row","itemId","two","sets",4));
        var date=LocalDate.of(2027,1,1);
        for(var rows:List.of(List.of(first,second),List.of(second,first))) {
            Map<String,Object> days=Map.of(date.toString(),Map.of("exercises",rows));
            assertThat(ScopedPlanEdit.workout("giảm bài row từ 4 hiệp xuống 3 hiệp",date,days,null,null)).isFalse();
            assertThat(first).containsEntry("sets",4);
            assertThat(second).containsEntry("sets",4);
        }
        Map<String,Object> unique=Map.of(date.toString(),Map.of("exercises",List.of(first)));
        assertThat(ScopedPlanEdit.workout("giảm bài row từ 4 hiệp xuống 3 hiệp",date,unique,null,null)).isTrue();
        assertThat(first).containsEntry("sets",3).containsEntry("itemId","one");
    }
}
