package com.fitnesscoaching.platform.modules.ai.application.service;

import static com.fitnesscoaching.platform.modules.ai.application.service.QaTargets.*;
import java.time.*;
import java.util.*;

public class CheckTargets {
    public static void main(String[] args) {
        var plan=new Plan(UUID.randomUUID(),1,"draft","Giảm cân",Instant.EPOCH,Instant.EPOCH,"""
          {"days":{"2026-12-17":{"exercises":[{"sessionId":"s90","itemId":"x9","name":"Squat"}]},
            "2026-12-14":{"exercises":[{"sessionId":"s23","itemId":"x3","name":"Squat","order":2},
             {"sessionId":"s6","itemId":"x1","name":"Plank","order":1},
             {"sessionId":"s5","itemId":"x5","name":"Gone","deleted":true}]},
            "2026-12-15":{},"2026-12-16":{"meals":[{"itemId":"lunch","name":"Bữa trưa","items":[
            {"name":"Cơm","itemId":"l1","order":1},{"name":"Cơm","itemId":"l2","order":2}]},
            {"itemId":"dinner","name":"Bữa tối","items":[{"name":"Cá","itemId":"d1","order":1},
            {"name":"Cơm","itemId":"d2","order":2}]}]}}}
          """);
        var date=LocalDate.parse("2026-12-15");
        assert session(plan,"1",date).id().equals("s6");
        assert session(plan,"2",date).id().equals("s23");
        assert session(plan,"3",date).id().equals("s90");
        assert session(plan,"4",date)==null;
        assert session(plan,"LAST",date).id().equals("s90");
        assert session(plan,"YESTERDAY",date)==null;
        assert session(plan,"NEXT",date).id().equals("s90");
        assert session(plan,"MON",date)==null;
        assert session(plan,"THU",date).id().equals("s90");
        assert child(plan,"DAY",null,null,null,2).day().equals("2026-12-15");
        assert child(plan,"EXERCISE",null,null,"Squat",0)==null;
        assert child(plan,"EXERCISE",null,null,"Gone",0)==null;
        assert child(plan,"EXERCISE",null,"s23","Squat",0).id().equals("x3");
        assert child(plan,"DISH",null,null,"Cơm",0)==null;
        assert child(plan,"DISH",null,"lunch","Cơm",0)==null;
        assert child(plan,"DISH",null,"dinner",null,2).id().equals("d2");
        assert child(plan,"DISH",null,"other",null,2)==null;
        System.out.println("17 target checks PASS");
    }
}
