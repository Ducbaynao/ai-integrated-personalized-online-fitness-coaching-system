package com.fitnesscoaching.platform.modules.ai.application.service;
import java.util.regex.Pattern;
final class LegacyRouting {
    private static final Pattern SIGNAL=Pattern.compile("(?iuU)[,;?0-9]|\\b(không|khong|ko|chỉ|chi|đừng|dung|buổi|buoi|ngày|ngay|giờ|gio|đổi|doi|bữa|món|tạ|tập|tối|sửa|bận|rảnh|trở lại|quay lại|tuần|tạo|dị ứng|tiếp tục|tạm dừng|hủy|giữ|tránh|thay|ăn|nhà|thứ|là gì)\\b");
    public static String route(ContextShadow.Snapshot s){
        if(s.message().length()>600 || s.message().matches("(?is).*(@|https?:|\\d{7}|[0-9a-f]{8}-[0-9a-f]{4}-|token|mật khẩu).*"))return "BLOCK";
        if("UPDATE".equals(s.intent()))return "EDIT";
        if(SIGNAL.matcher(s.message()).find())return "SIGNAL";
        if(s.message().matches("[\\x00-\\x7f]+") && s.message().trim().contains(" "))return "ASCII";
        return s.pending()?"CONTEXT":"SKIP";
    }
}
