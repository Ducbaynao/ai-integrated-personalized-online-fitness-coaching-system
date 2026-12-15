package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.assertj.core.api.Assertions.assertThat;

class SessionRescheduleTest {
    @ParameterizedTest
    @ValueSource(strings = {
        "buổi đầu tiên tôi bận rồi, chuyển sang 19h giúp tôi, các buổi khác giữ nguyên nhé.",
        "buổi tập đầu dời sang 19:00",
        "19h nhé, đổi giúp mình buổi đầu tiên",
        "chỉ đổi buổi tập đầu tiên sang 19h",
        "mình muốn dời buổi đầu đến 7 giờ tối, giữ nguyên các buổi còn lại"
    })
    void shiftsOnlyTheTargetWithRelativeOffsets(String text) {
        var first = new HashMap<>(Map.of("time","18:00","sessionId","a"));
        var next = new HashMap<>(Map.of("time","18:12","sessionId","a"));
        var last = new HashMap<>(Map.of("time","18:00","sessionId","b"));
        Map<String,Object> days = Map.of(
            "2026-12-16", Map.of("exercises",List.of(first,next),"estimatedDurationMinutes",45),
            "2026-12-18", Map.of("exercises",List.of(last),"estimatedDurationMinutes",45));
        assertThat(ScopedPlanEdit.requested(text)).isTrue();
        assertThat(ScopedPlanEdit.workout(text,LocalDate.of(2026,12,16),days,null,"19:00")).isTrue();
        assertThat(List.of(first.get("time"),next.get("time"),last.get("time")))
            .containsExactly("19:00","19:12","18:00");
    }
    @ParameterizedTest
    @ValueSource(strings = {
        "buổi đầu tiên tôi không muốn đổi sang 19h",
        "đổi buổi đầu sang 19h và buổi thứ hai sang 20h",
        "đổi buổi đầu sang 19h hay 20h",
        "đổi buổi đầu sang 25h", "đổi buổi đầu sang 19h được không?",
        "đổi buổi đầu sang 19h rồi thêm squat", "tôi bận buổi đầu lúc 19h",
        "buổi đầu đổi sang 19h và bỏ buổi cuối",
        "buổi đầu tôi bận lúc 19h đổi giúp tôi", "đổi buổi thứ hai sang 19h60"
    })
    void rejectsAmbiguousNegatedAndMixedCommands(String text) {
        assertThat(SessionReschedule.parse(text)).isNull();
    }
}
