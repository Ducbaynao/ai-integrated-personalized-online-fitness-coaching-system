package com.fitnesscoaching.platform.modules.ai.application.service;

import java.text.Normalizer;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.*;
import java.util.regex.Pattern;

/** Evidence for a proposal, never a scheduling command. */
record PlanAvailability(List<Window> windows, Integer dayOrdinal, Integer sessionOrdinal,
                        Integer planWeekOrdinal, boolean explicitMove) {
    enum Status { AVAILABLE, UNAVAILABLE, UNKNOWN }
    record Window(DayOfWeek weekday, Integer relativeWeek, Status status, String evidence) {
        LocalDate date(AgentTimeContext time, AgentDateResolver dates) {
            if (relativeWeek == null) return null;
            String label = switch (relativeWeek) {
                case -1 -> "tuần trước";
                case 0 -> "tuần này";
                case 1 -> "tuần sau";
                default -> throw new IllegalArgumentException("week");
            };
            var week = dates.resolve(label, time);
            return week.startDate()==null ? null : week.startDate().plusDays(weekday.getValue()-1L);
        }
    }
    private static final String NUM = "(hai|ba|tu|bon|nam|sau|bay|[1-9][0-9]?)";
    private static final Pattern TOKEN = Pattern.compile(
            "\\b(?:(ngay|buoi(?: tap)?|tuan) thu "+NUM+"|(?:thu *|t)(hai|ba|tu|bon|nam|sau|bay|[2-7])|cn|chu nhat|cuoi tuan)\\b");
    private static final Pattern WEEK = Pattern.compile("\\btuan (sau|toi|nay|truoc)\\b");
    static String fold(String raw) {
        return Normalizer.normalize(raw.toLowerCase(Locale.ROOT),Normalizer.Form.NFD)
                .replaceAll("\\p{M}","").replace('đ','d');
    }
    private static int number(String word) {
        return switch(word) {
            case "hai" -> 2;
            case "ba" -> 3;
            case "tu","bon" -> 4;
            case "nam" -> 5;
            case "sau" -> 6;
            case "bay" -> 7;
            default -> Integer.parseInt(word);
        };
    }
    static PlanAvailability parse(String raw) {
        String original=Normalizer.normalize(raw,Normalizer.Form.NFC);
        String text=fold(original);
        Integer day=null, session=null, planWeek=null;
        boolean move=text.matches("(?s).*\\b(chuyen|doi|doi lich|sap xep)\\b.*")
                && !text.matches("(?s).*\\b(khong|dung) (muon )?(doi|chuyen)\\b.*");
        var windows=new ArrayList<Window>();
        var matcher=TOKEN.matcher(text);
        var positions=new ArrayList<Integer>();
        while (matcher.find()) positions.add(matcher.start());
        matcher.reset();
        Status carry=Status.UNKNOWN;
        int index=0;
        while(matcher.find()) {
            int end=++index<positions.size()?positions.get(index):text.length();
            if(matcher.group(1)!=null) {
                int n=number(matcher.group(2));
                if (matcher.group(1).startsWith("buoi")) session=n;
                else if(matcher.group(1).equals("ngay")) day=n;
                else planWeek=n;
                continue;
            }
            int start=matcher.start();
            int boundary=Math.max(text.lastIndexOf(',',start),text.lastIndexOf(';',start))+1;
            String prefix=text.substring(boundary,start);
            if (!TOKEN.matcher(prefix).find()) start=boundary;
            String clause=text.substring(start,end);
            var week=WEEK.matcher(clause);
            Integer rel=null;
            if(week.find()) rel=switch(week.group(1)){case "truoc"->-1; case "nay"->0; default->1;};
            Status status=Status.UNKNOWN;
            if(clause.matches("(?s).*\\b(khong (the )?(tap duoc|ranh|tap)|ban|nghi)\\b.*")) status=Status.UNAVAILABLE;
            else if(clause.matches("(?s).*\\b(ranh|tap duoc|thi duoc|co the tap)\\b.*")) status=Status.AVAILABLE;
            else if(text.matches("(?s).*\\bchi tap duoc\\b.*")) status=carry;
            carry=status;
            var days=matcher.group().equals("cuoi tuan") ? List.of(DayOfWeek.SATURDAY,DayOfWeek.SUNDAY)
                    : List.of(matcher.group(3)==null?DayOfWeek.SUNDAY:DayOfWeek.of(number(matcher.group(3))-1));
            for(var weekday:days) windows.add(new Window(weekday,rel,status,
                    original.substring(start,end).strip().replaceFirst("[,;.!]+$","")));
        }
        return new PlanAvailability(List.copyOf(windows),day,session,planWeek,move);
    }
    boolean statement() {
        return !explicitMove && windows.stream().anyMatch(w->w.status()!=Status.UNKNOWN);
    }
}