package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class SemanticEditsTest {
    @Test void directions(){
        var m=SemanticEdits.parse("Chuyển buổi tập thứ tư sang thứ năm, giữ nguyên giờ.").getFirst();
        assertThat(m.source()).isEqualTo("thứ tư");
        assertThat(m.destination()).isEqualTo("thứ năm");
        assertThat(m.scope()).isEqualTo("SESSION");
        assertThat(m.preserved()).contains("time");
        var dish=SemanticEdits.parse("Đổi bữa trưa ngày thứ 4 từ thịt gà sang 120g đậu phụ.").getFirst();
        assertThat(dish.reference()).isEqualTo("bữa trưa ngày 4");
        assertThat(dish.source()).isEqualTo("thịt gà");
        assertThat(dish.destination()).isEqualTo("đậu phụ");
        assertThat(dish.value()).isEqualTo("120g");
        assertThat(dish.scope()).isEqualTo("DISH");
        assertThat(dish.domain()).isEqualTo("MEALS");
    }
    @Test void mixed(){
        var edits=SemanticEdits.parse("Đổi buổi tập thứ hai sang 18h, bỏ bài squat và đổi bữa tối sang cá hồi, các ngày khác giữ nguyên.");
        assertThat(edits).extracting(SemanticEdits.Edit::scope).containsExactly("SESSION","EXERCISE","MEAL");
        assertThat(edits.getFirst().value()).isEqualTo("18:00");
        assertThat(edits.get(1).operation()).isEqualTo(SemanticEdits.Operation.REMOVE);
        assertThat(edits.get(2).value()).isEqualTo("cá hồi");
        assertThat(edits).allMatch(e->!e.executable() && e.confirmationRequired() && e.preserved().contains("otherDays"));
    }
    @Test void incompatible(){
        for(String msg:java.util.List.of("Bỏ bài squat và sửa bài squat sang plank","Đổi buổi 2 sang 7h và đổi buổi 2 sang 9h"))
            assertThat(SemanticEdits.parse(msg)).hasSize(2).allMatch(SemanticEdits.Edit::conflict);
    }
}
