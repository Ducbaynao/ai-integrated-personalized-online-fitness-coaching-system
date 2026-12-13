package com.fitnesscoaching.platform.modules.ai.application.service;
import java.util.*;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaPreview.*;

final class QaDialogue {
    static String clarify(Memory m,String key){
        return switch(key){
            case "scope"->"Bạn muốn chỉnh phần tập hay phần ăn uống?";
            case "intent"->"Bạn muốn tạo mới hay chỉnh giáo án hiện tại?";
            case "minutes"->"Mỗi buổi bạn muốn tập bao nhiêu phút?";
            case "date","start"->"Bạn muốn bắt đầu từ ngày nào?";
            case "food","meal"->"Bạn muốn đổi món nào trong bữa nào?";
            case "grams","volumeMl","portions"->"Bạn muốn dùng bao nhiêu và theo đơn vị nào?";
            case "count","kg"->"Bạn có mấy quả tạ và mỗi quả nặng bao nhiêu kg?";
            case "window"->"Bạn muốn tập vào buổi nào?";
            case "session"->"Bạn muốn đổi buổi thứ mấy?";
            case "day"->"Bạn muốn đổi ngày thứ mấy?";
            case "month"->"Bạn muốn tính tháng này từ ngày nào đến ngày nào?";
            case "allergy"->"Bạn cần tránh thực phẩm nào do dị ứng?";
            case "avoid","safety"->"Bạn cần tránh bài tập hoặc thực phẩm nào?";
            case "keep","negation"->"Bạn muốn giữ nguyên hay loại bỏ phần nào?";
            case "goal"->"Bạn muốn giảm cân, tăng cơ hay cải thiện thể lực?";
            case "days"->"Bạn muốn tập trong bao nhiêu ngày?";
            case "location"->"Bạn muốn tập tại nhà hay phòng gym?";
            case "frequency"->"Bạn muốn tập mấy buổi mỗi tuần?";
            case "equipment"->"Bạn có dụng cụ tập nào?";
            case "busy"->"Ngày nào bạn không thể tập?";
            case "time"->{
                var e=m.evidence.get(key);
                yield e!=null&&!e.parser().isEmpty()&&!e.semantic().isEmpty()?
                    "Bạn muốn tập lúc "+e.parser().getFirst()+" hay "+e.semantic().getFirst()+"?":"Bạn muốn tập lúc mấy giờ?";
            }
            default->"Bạn muốn chỉnh phần nào của giáo án?";
        };
    }
    enum Need { GOAL, RANGE, START, FREQUENCY, BOTH, PLACE, EQUIPMENT, MINUTES, SUMMARY }
    static Need decide(Memory m){
        boolean start=first(m,"start").isEmpty()&&first(m,"date").isEmpty();
        boolean freq=first(m,"frequency").isEmpty();
        if(first(m,"goal").isEmpty())return Need.GOAL;
        if(first(m,"days").isEmpty())return Need.RANGE;
        if(start&&freq)return Need.BOTH;
        if(start)return Need.START;
        if(freq)return Need.FREQUENCY;
        if(first(m,"location").isEmpty())return Need.PLACE;
        if(first(m,"location").equals("HOME")&&first(m,"equipment").isEmpty())return Need.EQUIPMENT;
        if(first(m,"minutes").isEmpty())return Need.MINUTES;
        return Need.SUMMARY;
    }
    static String render(Memory m,String msg){
        Need need=decide(m);
        String field=need==Need.SUMMARY?null:need.name();
        boolean repeat=field!=null&&field.equals(m.lastRequestedField);
        m.repeatedQuestionCount=repeat?m.repeatedQuestionCount+1:0;
        m.unansweredField=field;
        m.dialoguePhase=field==null?"SUMMARY":"COLLECT";
        if(field!=null&&msg.matches(".*(khong biet|tuy ban|bo qua|chua ro).*")){
            m.dialoguePhase="PAUSED";
            return "Mình để ngỏ phần này nhé. Bạn có thể bổ sung khi sẵn sàng.";
        }
        String question=ask(m);
        if(repeat){
            var facts=new ArrayList<String>();
            if("HOME".equals(first(m,"location")))facts.add("tại nhà");
            if("GYM".equals(first(m,"location")))facts.add("ở phòng tập");
            if(!first(m,"days").isEmpty())facts.add("trong "+first(m,"days")+" ngày");
            if(!first(m,"frequency").isEmpty())facts.add(first(m,"frequency")+" buổi mỗi tuần");
            String intro=facts.isEmpty()?"Mình ghi nhận thông tin này. ":"Bạn tập "+String.join(", ",facts)+". ";
            if(need==Need.GOAL)question="Bạn muốn giảm cân, tăng cơ hay cải thiện thể lực?";
            if(m.repeatedQuestionCount>1)intro="Khi sẵn sàng, bạn cho mình biết thêm nhé. ";
            question=intro+question;
            if(question.equals(m.lastQuestion))question="Mình giữ các thông tin đã có. Bạn có thể bổ sung phần còn thiếu sau nhé.";
        }
        m.lastRequestedField=field;
        m.lastQuestion=field==null?null:question;
        return question;
    }
    static String ask(Memory m){
        Need need=decide(m);
        boolean repeated=need.name().equals(m.blocker);
        m.blocker=need==Need.SUMMARY?null:need.name();
        if(repeated&&need==Need.FREQUENCY){
            if(first(m,"location").equals("HOME")&&first(m,"equipment").isEmpty())return "Bạn có dụng cụ nào ở nhà?";
            if(!first(m,"equipment").isEmpty())return "Với dụng cụ này, bạn muốn tập bao nhiêu buổi mỗi tuần?";
        }
        return switch(need){
            case GOAL->"Bạn muốn tập để đạt mục tiêu gì?";
            case RANGE->"Bạn muốn theo giáo án trong bao lâu?";
            case BOTH->"Bạn muốn bắt đầu từ ngày nào?";
            case START->{
                int days=Integer.parseInt(first(m,"days"));
                String range=days%7==0?days/7+" tuần":days+" ngày";
                String goal=switch(first(m,"goal")){case "GAIN"->" tăng cơ";case "LOSS"->" giảm cân";default->"";};
                yield "Bạn muốn bắt đầu lịch tập"+goal+" "+range+" từ ngày nào?";
            }
            case FREQUENCY->"Bạn sắp xếp được mấy buổi mỗi tuần?";
            case PLACE->"Bạn định tập ở nhà hay ở phòng tập?";
            case EQUIPMENT->"Ở nhà bạn có dụng cụ tập nào không?";
            case MINUTES->"Mỗi buổi bạn có thể dành bao nhiêu phút?";
            case SUMMARY->summary(m);
        };
    }
    static String summary(Memory m){
        int days=Integer.parseInt(first(m,"days"));
        String goal=switch(first(m,"goal")){case "LOSS"->"giảm cân";case "GAIN"->"tăng cơ";default->"tập luyện";};
        String equipment=switch(first(m,"equipment")){
            case "WEIGHTS"->" với "+(first(m,"count").equals("2")?"đôi ":"")+"tạ"+(first(m,"kg").isEmpty()?"":" "+first(m,"kg")+" kg");
            case "BAND"->" với dây kháng lực";case "NONE"->" không dụng cụ";default->"";};
        return "Dự kiến "+goal+" trong "+(days%7==0?days/7+" tuần":days+" ngày")+
            (first(m,"start").equals("NEXT_WEEK")?", từ tuần sau":"")+
            (first(m,"location").equals("HOME")?", tập tại nhà":", tập ở phòng tập")+
            " "+first(m,"frequency")+" buổi/tuần, "+first(m,"minutes")+" phút mỗi buổi"+
            (first(m,"window").equals("EVENING")?" vào buổi tối":"")+equipment+(m.fields.getOrDefault("busy",List.of()).contains("WED")?". Mình sẽ tránh xếp buổi tập vào thứ tư":"")+".";
    }
    static String dish(Memory m,String old,String meal,String day){
        String food=switch(first(m,"food")){case "TOFU"->"đậu phụ";case "SALMON"->"cá hồi";case "CHICKEN"->"thịt gà";case "RICE"->"cơm";default->"";};
        if(food.isEmpty())return "Bạn muốn thay "+old+" bằng món gì?";
        String amount=first(m,"grams");
        return "Thay "+old.toLowerCase(Locale.ROOT)+" bằng "+(amount.isEmpty()?"":amount+"g ")+food+" trong "+meal.toLowerCase(Locale.ROOT)
            +(day.isEmpty()?"":" ngày "+day)+" nhé?"+(m.keep.stream().map(QaTargets::clean).anyMatch(v->v.equals("giu nguyen com"))?" Cơm vẫn giữ nguyên.":"");
    }
}
