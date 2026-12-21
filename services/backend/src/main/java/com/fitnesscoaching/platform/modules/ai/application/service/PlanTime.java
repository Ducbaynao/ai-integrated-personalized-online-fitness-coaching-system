package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import java.util.regex.Pattern;

/** Proposal grammar. Consume frequency before duration and weekday anchors before standalone weeks. */
record PlanTime(Integer days, Integer months, LocalDate start, Map<String,Object> slots, String question) {
    static final String NUMBER = "(?<![\\p{L}\\d.,/+-])(\\d+|mười(?: (?:một|hai|ba|bốn|lăm|sáu|bảy|tám|chín))?|một|hai|ba|bốn|năm|sáu|bảy|tám|chín)";
    private static final List<String> UNITS = List.of("", "một","hai","ba","bốn","năm","sáu","bảy","tám","chín");
    private static final Pattern FREQUENCY = Pattern.compile(NUMBER+" *(?:buổi(?: *(?:mỗi|một|/) *tuần)?|ngày *(?:mỗi|một|/) *tuần)\\b");
    private static final Pattern LENGTH = Pattern.compile("(?<!thứ )"+NUMBER+" *(ngày|tuần|tháng)\\b");
    private static final Pattern MINUTES = Pattern.compile(NUMBER+" *(?:phút|min|p)\\b");
    static final Pattern TIME = Pattern.compile("(?U)(?<![\\d:/])(\\d{1,2}) *(?:giờ|h|:)(?: *(\\d{1,2}))? *(sáng|trưa|chiều|tối)?\\b");
    private static final Pattern WEEK = Pattern.compile("\\b(?:đầu )?tuần (sau|tới|này)\\b");
    private static final Pattern WEEKDAY = Pattern.compile("(?U)\\b(?:thứ (hai|ba|tư|năm|sáu|bảy|[2-7])|chủ nhật|cn|t([2-7]))\\b(?! tuần (?:này|sau|tới))");
    static int number(String s) {
        if (s.startsWith("mười")) return s.length()==4 ? 10 : 10 + UNITS.indexOf(s.substring(5).replace("lăm","năm"));
        if (Character.isDigit(s.charAt(0))) return s.length()>4 ? 10000 : Integer.parseInt(s);
        return UNITS.indexOf(s);
    }
    static PlanTime parse(String text, AgentTimeContext clock, AgentDateResolver resolver) {
        String rest = text.toLowerCase(Locale.ROOT).replaceAll("\\s+"," ").trim();
        // Resolve quantities before the clock and calendar can consume them.
        rest=rest.replaceAll("(?U)\\b1[.,]5 *(?:tiếng|giờ|h)\\b","90 phút")
                .replaceAll("(?U)\\b(?:một|1) (?:tiếng|giờ) rưỡi\\b","90 phút")
                .replaceAll("(?U)\\b(?:ba phần tư|3/4) tiếng\\b","45 phút")
                .replaceAll("(?U)\\b(?:nửa|1/2) (?:tiếng|giờ)\\b","30 phút")
                .replaceAll("(?U)\\b(?:một|1) tiếng\\b","60 phút")
                .replaceAll("(?U)\\b(?:hai|2) tiếng\\b","120 phút")
                .replaceAll("(?U)(?:mỗi |một )?tuần (?:mình |tôi )?(tập|(?:ghé|tới|đến) (?:phòng (?:gym|tạ|tập)|gym)) "
                        +NUMBER+" (?:lần|buổi|bận)\\b","$1 $2 buổi mỗi tuần")
                .replaceAll("(?U)("+NUMBER+") lần *(?:mỗi |một |/ *)tuần\\b","$1 buổi mỗi tuần");
        var slots = new LinkedHashMap<String,Object>();
        String ask = null;
        var freq = FREQUENCY.matcher(rest);
        if (freq.find()) {
            int n = number(freq.group(1));
            if (n<1 || n>7 || freq.find()) ask="Bạn muốn tập bao nhiêu buổi mỗi tuần (1–7)?";
            else slots.put("preferredDaysPerWeek",n);
            rest=freq.replaceAll(" ");
        }
        var mins=MINUTES.matcher(rest);
        if (mins.find()) {
            int n=number(mins.group(1));
            if (n<15 || n>180 || mins.find()) ask="Mỗi buổi bạn muốn tập bao nhiêu phút (15–180)?";
            else slots.put("preferredSessionMinutes",n);
            rest=mins.replaceAll(" ");
        }
        var time=TIME.matcher(rest);
        if (time.find()) {
            int h=Integer.parseInt(time.group(1)), m=time.group(2)==null?0:Integer.parseInt(time.group(2));
            String part=time.group(3);
            if (part!=null && !part.equals("sáng") && h<12) h+=12;
            if (h>23 || m>59 || time.find()) ask="Bạn muốn tập vào giờ nào (HH:mm)?";
            else slots.put("preferredTime",String.format(Locale.ROOT,"%02d:%02d",h,m));
            rest=time.replaceAll(" ");
        }
        // Ordinals identify a proposal object, never a recurring weekday or calendar anchor.
        rest=rest.replaceAll("(?U)\\b(?:buổi(?: tập)?|tuần|ngày|giáo án|thực đơn) thứ (?:hai|ba|tư|năm|sáu|bảy|[2-7])\\b(?! tuần (?:này|sau|tới))"," ");
        // A bare weekday following a start verb is an anchor, not a recurring constraint.
        rest=rest.replaceAll("(trừ|nghỉ|bận|không tập) (?:ngày )?cuối tuần","$1 thứ bảy và chủ nhật");
        var weekdays=WEEKDAY.matcher(rest);
        var unconsumed=new StringBuilder();
        boolean excluding=false;
        int cursor=0;
        while (weekdays.find()) {
            if (rest.substring(0,weekdays.start()).matches(".*(?:bắt đầu|từ|kể từ) *$")) continue;
            weekdays.appendReplacement(unconsumed," ");
            String token=weekdays.group(1)!=null ? weekdays.group(1) : weekdays.group(2);
            int day=token==null?7:token.equals("tư")?3:number(token)-1;
            String link=rest.substring(cursor,weekdays.start());
            cursor=weekdays.end();
            if (!link.matches("(?:[, /&]|và|hoặc)*")) {
                excluding=link.matches("(?U).*\\b(?:trừ|ngoại trừ|không (?:thể )?(?:tập|rảnh)|bận|nghỉ)\\b[^,;.]*");
            }
            String key=excluding ? "unavailableWeekdays":"preferredWeekdays";
            List<Object> names=new ArrayList<>((List<?>)slots.getOrDefault(key,List.of()));
            if (!names.contains(DayOfWeek.of(day).name())) names.add(DayOfWeek.of(day).name());
            slots.put(key,names);
        }
        rest=weekdays.appendTail(unconsumed).toString();
        Integer days=null, months=null;
        var duration=LENGTH.matcher(rest);
        if (duration.find()) {
            int n=number(duration.group(1));
            if ("tháng".equals(duration.group(2))) months=n;
            else days=n*("tuần".equals(duration.group(2))?7:1);
            if (duration.find() || n<1 || days!=null && days>90) {
                days=null;
                ask="Bạn muốn giáo án kéo dài bao nhiêu ngày (1–90)?";
            }
            rest=duration.replaceAll(" ");
        }
        if (months!=null || rest.matches(".*(?:nửa tháng|tháng (?:này|sau|tới)).*"))
            ask="Bạn muốn tính khoảng tháng này từ ngày nào đến ngày nào?";
        if (rest.contains("cuối tuần")) ask="Bạn muốn bắt đầu thứ Bảy hay Chủ nhật? Vui lòng cho biết ngày cụ thể.";
        LocalDate start=null;
        var date=resolver.resolveCalendar(rest,clock);
        if (date.status()==AgentResolvedPeriod.Status.RESOLVED) {
            start=date.startDate();
            if (date.totalDays()>1) {
                if (days!=null && !days.equals(date.totalDays())) ask="Bạn muốn giữ khoảng ngày hay số ngày vừa nêu?";
                days=date.totalDays();
            }
        } else if (date.status()!=AgentResolvedPeriod.Status.NO_DATE_EXPRESSION && ask==null) {
            ask=date.clarificationQuestion()!=null?date.clarificationQuestion():"Bạn muốn bắt đầu ngày nào?";
        } else {
            var week=WEEK.matcher(rest);
            if (week.find() && !rest.contains("cuối tuần")) {
                start=clock.localToday().with(TemporalAdjusters.previousOrSame(DayOfWeek.valueOf(clock.weekStartsOn())))
                        .plusWeeks("này".equals(week.group(1))?0:1);
            }
        }
        return new PlanTime(days,months,start,slots,ask);
    }
    AgentResolvedPeriod resolve(AgentTimeContext clock, AgentResolvedPeriod previous) {
        if (question!=null) return AgentResolvedPeriod.needsClarification("", "PLAN_TIME","AMBIGUOUS_PLAN_TIME",question,List.of());
        if (days==null && start==null && previous==null) return AgentResolvedPeriod.noDateExpression();
        LocalDate from=start!=null?start:previous!=null?previous.startDate():clock.localToday();
        int count=days!=null?days:previous!=null?previous.totalDays():1;
        if (count<1 || count>90) return AgentResolvedPeriod.invalid("", "PLAN_TIME","INVALID_DURATION","Hãy chọn từ 1 đến 90 ngày.");
        return AgentResolvedPeriod.resolved(from,from.plusDays(count),clock,"","PLAN_TIME");
    }
}
