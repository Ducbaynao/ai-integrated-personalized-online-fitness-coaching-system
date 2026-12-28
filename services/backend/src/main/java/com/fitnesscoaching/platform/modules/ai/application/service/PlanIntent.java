package com.fitnesscoaching.platform.modules.ai.application.service;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

/** Request-scoped evidence only. Never persist the normalized wording as the user's message. */
record PlanIntent(Action action, AgentWorkflowRouter.PlanContent domain, Scope scope,
                  String text, String evidence, PlanReply reply, boolean negation,
                  boolean correction, String clarification) {
    enum Action { CREATE, UPDATE, RESUME, CANCEL, READ, UNKNOWN }
    enum Scope { PLAN, WORKOUT, MEALS, WEEK, DAY, FIRST_SESSION, SESSION, EXERCISE, MEAL, DISH }
    private static final Pattern QUESTION = Pattern.compile(
            "(?U)\\b(?:vì sao|tại sao|có nên|là gì|thế nào|hợp lý không|có .{1,48} không(?=[?!.]*$)|nên .{1,48} gì|bao nhiêu .{1,30} đủ)\\b");
    private static final Pattern STOP = Pattern.compile(
            "^(?:chưa chắc|sửa (?:một )?(?:chút|tí)|đừng (?:xóa|hủy|đổi)|(?:tôi )?không (?:muốn |cần )?(?:thay đổi|đổi|xóa|hủy|tạo)|(?:thôi )?để sau|quay lại bước|(?:tôi )?đổi ý|chỉnh lại chút|(?:tôi )?muốn một phương án khác).*");
    static boolean readOnly(String s) {
        return QUESTION.matcher(s).find() || s.matches(".*(?:tập|ăn|squat|buổi|hủy|xóa|lưu).*\\?$");
    }
    static String lexical(String raw) {
        String s=Normalizer.normalize(raw,Normalizer.Form.NFC).toLowerCase(Locale.ROOT).trim().replaceAll("\\s+"," ");
        for (String pair : new String[]{"tao:tạo","lap:lập","len:lên","giao an:giáo án","ga:giáo án",
                "giam can:giảm cân","tang co:tăng cơ","lich tap:lịch tập","thuc don:thực đơn","tuan:tuần",
                "ngay:ngày","buoi:buổi","moi buoi:mỗi buổi","moi buổi:mỗi buổi","tap:tập","o nha:ở nhà",
                "bat dau tu:bắt đầu từ","qua ta:quả tạ","ko:không","k:không","co dung cu:có dụng cụ",
                "dung ta:dùng tạ","luc:lúc","sang nay:sáng nay","dc:được","minh:mình","giup:giúp",
                "chi co:chỉ có","chi:chỉ","muon:muốn","phut:phút","tiep tuc:tiếp tục","doi:đổi"}) {
            String[] parts=pair.split(":");
            s=s.replaceAll("(?U)\\b"+parts[0]+"\\b",parts[1]);
        }
        return s.replaceAll("(?U)\\bt([2-7])\\b","thứ $1")
                .replace("thứ 2 tuần","thứ hai tuần").replace("thứ 3 tuần","thứ ba tuần")
                .replace("thứ 4 tuần","thứ tư tuần").replace("thứ 5 tuần","thứ năm tuần")
                .replace("thứ 6 tuần","thứ sáu tuần").replace("thứ 7 tuần","thứ bảy tuần")
                .replaceAll("(\\d) *b */ *tuần","$1 buổi mỗi tuần")
                .replace("buổi 1 tuần","buổi mỗi tuần")
                .replaceAll("(chỉ tập được \\d+) ngày\\b(?! mỗi)","$1 buổi mỗi tuần")
                .replaceAll("^(tạo|lên|lập) (?:giúp|cho) mình ","$1 cho tôi ");
    }

    static String normalize(String raw) {
        return lexical(raw)
                .replaceAll("^(tạo|lập|lên) thêm ","$1 khác ")
                .replaceAll("(?U)\\b1 (giáo án|lịch tập)","một $1")
                .replaceAll("không phải [^,;]{1,40}?(?: mà là |[,;] *)","")
                .replaceAll("không (?:muốn |tập )?(?:giảm cân|tăng cơ|ở nhà|ở phòng gym)(?: nữa)?","")
                .strip();
    }
    static PlanIntent parse(String raw, AgentTimeContext clock, AgentDateResolver resolver) {
        String s=normalize(raw);
        if (s.matches("^(?:đổi món |thay món |tôi dị ứng |dị ứng |tôi không ăn |không ăn ).*"))
            s=Normalizer.normalize(raw,Normalizer.Form.NFC).trim().toLowerCase(Locale.ROOT);
        // A request for a preview limits the action to drafting. It is never a save command.
        boolean preview=s.matches("^(?:giáo án mới|lịch tập mới|(?:gợi ý|tạo|lập|lên|đề xuất) .*(?:giáo án|lịch tập)).*")
                && s.contains("chỉ xem trước")
                && !s.matches(".*(?:không|đừng) (?:tạo|lập|đổi|sửa|gợi ý|đề xuất).*");
        if (preview) {
            s=s.replaceFirst("[, ]+(?:không|đừng) (?:lưu|áp dụng)(?: (?:hay|hoặc|và) áp dụng)?[.!]*$", "");
        }
        if (s.matches("^(?:giáo án|lịch tập) mới(?:[,.!]|$).*") && (preview || s.matches("(?:giáo án|lịch tập) mới[.!]?"))) {
            s="tạo " + s;
        }
        boolean negated=raw.toLowerCase(Locale.ROOT).matches("(?s).*(không|đừng|\\bko\\b|\\bk\\b).*");
        boolean correction=negated && raw.matches("(?isU).*(mà là|nhưng|,).*");
        Scope scope=scopeOf(s);
        var reply=PlanReply.parse(s,clock,resolver);
        String ask=reply.question();
        Action action;
        boolean transformedDecision=!s.equals(raw.strip().toLowerCase(Locale.ROOT))
                && s.matches("^(?:đồng ý|ok|lưu|xác nhận|chấp nhận|hủy|bỏ|accept|cancel|reject).*");
        if (raw.strip().toLowerCase(Locale.ROOT).matches(
                "(?:hủy|huỷ) yêu cầu (?:lập|tạo) (?:giáo án|lịch tập)(?:,? không lưu(?: hay áp dụng)?)?[.!]?")) {
            action = Action.CANCEL;
            s = "hủy giáo án này";
        } else if (readOnly(s)) action=Action.READ;
        else if (transformedDecision) {
            action=Action.UNKNOWN;
            ask="Bạn muốn làm gì với đề xuất này?";
        }
        else if (STOP.matcher(s).matches() || s.contains("không phải ") || s.matches(".*không (?:muốn )?(?:tập )?[0-9]+ *(?:buổi|ngày|tuần).*") || s.matches(".*(?:không|đừng) (?:tạo|lập|lưu|áp dụng|xóa|hủy|thêm).*") || s.isEmpty() || s.matches(".*(?:đừng|không muốn|không cần) (?:tạo|đổi|hủy|xóa|thay đổi|chuyển|dời|bỏ|thêm).*")) {
            action=Action.UNKNOWN;
            ask=s.contains("để sau") ? "Đã tạm dừng. Khi nào bạn muốn tiếp tục?"
                    : s.contains("bước trước") ? "Bạn muốn sửa thông tin nào ở bước trước?"
                    : "Bạn muốn sửa giáo án hiện tại hay tạo giáo án mới?";
        } else if (s.matches("(?:hủy|huỷ|hủy yêu cầu|thôi bỏ đi|không làm nữa(?: đâu)?|hủy (?:giáo án|yêu cầu) đang tạo|hủy giáo án này)[.!]?")) {
            action=Action.CANCEL;
            s="hủy giáo án này";
        } else if (s.matches("(?:tiếp tục|quay lại|làm tiếp)(?: .*)?[.!]?")) {
            action=Action.RESUME;
        } else if (AgentWorkflowRouter.createsPlan(s) || s.matches("^(?:lập|tạo|lên).*thực đơn.*")) {
            action=Action.CREATE;
        } else if (ScopedPlanEdit.requested(s) || reply.relevant() || s.matches(".*(?:đổi|sửa|thay bài|nghỉ vào|dời |chuyển ).*")) {
            action=Action.UPDATE;
        } else {
            action=Action.UNKNOWN;
            if (s.matches(".*(?:cái kia|cái đó|phương án khác|làm giúp|như cũ).*"))
                ask="Bạn muốn tiếp tục hay tạo giáo án mới?";
        }
        var domain=action!=Action.CREATE && (scope==Scope.MEALS || scope==Scope.MEAL || scope==Scope.DISH)
                ? AgentWorkflowRouter.PlanContent.MEALS : AgentWorkflowRouter.planContent(s);
        return new PlanIntent(action,domain,scope,s,raw,reply,negated,correction,ask);
    }
    boolean localEdit() {
        return action==Action.UPDATE && switch (scope) {
            case FIRST_SESSION, SESSION, DAY, WEEK, MEAL, DISH, EXERCISE -> true;
            default -> false;
        };
    }

    private static Scope scopeOf(String s) {
        if (s.contains("món ")) return Scope.DISH;
        if (s.contains("thay bài") || s.contains("đổi bài")) return Scope.EXERCISE;
        if (s.matches(".*bữa (sáng|trưa|tối|phụ).*")) return Scope.MEAL;
        if (s.contains("buổi đầu") || s.contains("buổi tập đầu")) return Scope.FIRST_SESSION;
        if (s.contains("buổi thứ") || s.contains("buổi tập thứ")) return Scope.SESSION;
        if (s.contains("tuần thứ")) return Scope.WEEK;
        if (s.matches(".*(?:ngày thứ|nghỉ vào|nghỉ thứ).*")) return Scope.DAY;
        if (s.contains("thực đơn")) return Scope.MEALS;
        if (s.matches(".*(?:lịch tập|mọi buổi|tất cả buổi).*")) return Scope.WORKOUT;
        return Scope.PLAN;
    }
}
