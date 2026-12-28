"""Render only authenticated, domain-verified change codes. Never echo free text."""

from datetime import date, time

_ERRORS = {
    "DAY_OCCUPIED": "Ngày đích đã có buổi tập. Bạn muốn hoán đổi hai ngày không?",
    "DAY_INVALID": "Hãy chọn hai ngày khác nhau trong bản nháp, có buổi tập ở ngày nguồn.",
    "IMAGE_REFERENCE": "Không xác minh được bài từ ảnh. Hãy gửi lại ảnh hoặc nêu tên bài.",
    "REST_DAY": "Ngày này đang nghỉ, không có buổi tập để chỉnh. Hãy chọn ngày tập khác hoặc đổi lịch tập trong tuần.",
    "NO_ACTIVE_SESSION": "Không tìm thấy buổi tập trước khi nghỉ trong phiên bản liền trước. Mình giữ nguyên bản nháp.",
    "SET_BUDGET": "Chưa sửa bản nháp vì vượt giới hạn 20 hiệp/ngày. Bạn muốn giảm số hiệp hay đổi ngày?",
    "EXERCISE": "Chưa sửa bản nháp. Kiểm tra tên bài, dụng cụ, giới hạn thời lượng và giờ trùng. Bài ngoài thư viện cần xác nhận riêng.",
    "TARGET": "Bạn muốn chỉnh lịch tập hay thực đơn nào?",
    "MISSING": "Ngày này chưa có dữ liệu. Bạn muốn chỉnh ngày nào khác?",
    "ITEM": "Mình chưa xác định được đúng một mục. Bạn cho biết tên cụ thể và buổi tập hoặc bữa ăn nhé.",
    "ACTION": "Bạn muốn chỉnh gì và vào ngày nào?",
    "PERIOD": "Ngày này nằm ngoài khoảng của bản nháp. Bạn muốn chỉnh ngày nào khác?",
    "DETAILS": "Bạn cho biết ngày và nội dung cần chỉnh nhé.",
    "CONFLICT": "Hai thay đổi đang trùng hoặc mâu thuẫn. Bạn muốn giữ thay đổi nào?",
    "COMPONENT": "Bản nháp chưa có phần này. Bạn muốn bổ sung trước khi chỉnh không?",
    "STALE": "Bản nháp đã thay đổi. Bạn kiểm tra lại phiên bản mới nhất nhé.",
    "SESSION": "Ngày này chưa có đúng một buổi tập có giờ rõ ràng. Bạn muốn chỉnh buổi nào?",
    "MIDNIGHT": "Buổi tập sẽ kéo dài qua nửa đêm. Bạn chọn giờ sớm hơn nhé.",
    "OVERRUN": "Buổi tập sẽ kéo dài qua nửa đêm. Bạn chọn giờ sớm hơn nhé.",
    "UNIT": "Bạn cho biết lượng theo gam hoặc ml nhé.",
    "QUANTITY": "Khẩu phần sau khi chỉnh chưa hợp lệ. Bạn muốn dùng bao nhiêu gam hoặc ml?",
    "RANGE": "Thao tác này sẽ làm đổi khoảng lịch. Mình giữ nguyên bản nháp.",
    "SWAP": "Bạn cho biết chính xác tên mục muốn thay, tên thay thế và ngày áp dụng nhé.",
    "VARIATION": "Mình chưa tìm được đúng một biến thể phù hợp với điều kiện tập. Bạn muốn chọn bài nào khác?",
    "COLLISION": "Giờ này trùng với một bữa hoặc buổi tập. Bạn muốn chọn giờ nào khác?",
    "SCOPE": "Việc chỉnh sửa sẽ ảnh hưởng đến phần khác. Mình giữ nguyên bản nháp.",
    "VALIDATION": "Mình chưa xác minh được thay đổi. Bản nháp vẫn giữ nguyên.",
    "UNAVAILABLE": "Hiện mình chưa kiểm tra được thay đổi. Bạn thử lại sau nhé.",
    "PAST": "Ngày này đã qua. Bạn muốn chỉnh ngày nào sắp tới?",
    "NEEDS_REVIEW": "Bạn xem lại các lưu ý về vận động trên thẻ trước khi lưu nhé.",
    "NO_CHANGE": "Bản nháp đã đúng yêu cầu này. Mình giữ nguyên các ngày còn lại.",
    "UNDO": "Mình chưa thể hoàn tác an toàn. Bạn kiểm tra lại phiên bản hiện tại nhé.",
}
_SLOTS = {"BREAKFAST": "sáng", "LUNCH": "trưa", "DINNER": "tối", "SNACK": "phụ"}


def _clock(raw: str) -> str:
    if len(raw) != 5 or time.fromisoformat(raw).strftime("%H:%M") != raw:
        raise ValueError
    return raw


def _action(raw: str) -> str:
    kind, stamp, *extra = raw.split("|")
    parsed = date.fromisoformat(stamp)
    if stamp != parsed.isoformat():
        raise ValueError
    label = parsed.strftime("%d/%m")
    match [kind, *extra]:
        case ["MOVE_WORKOUT_DAY", target]:
            return f"chuyển buổi tập từ {label} sang {date.fromisoformat(target):%d/%m}"
        case ["SWAP_WORKOUT_DAY", target]:
            return f"hoán đổi buổi tập {label} và {date.fromisoformat(target):%d/%m}"
        case ["CANCEL_SESSION", clock]:
            return f"hủy buổi tập ngày {label} lúc {_clock(clock)}"
        case ["ADD_TO_SESSION", clock]:
            return f"thêm bài vào buổi ngày {label} lúc {_clock(clock)}"
        case ["ADD_SESSION", clock]:
            return f"thêm buổi riêng ngày {label} lúc {_clock(clock)}, giữ nguyên buổi cũ"
        case ["ADD_EXERCISE"]:
            return f"thêm bài tập ngày {label}"
        case ["REMOVE_EXERCISE"]:
            return f"xóa bài tập ngày {label}"
        case ["UPDATE_EXERCISE"]:
            return f"sửa số hiệp ngày {label}"
        case ["SKIP_WORKOUT"]:
            return f"nghỉ tập {label}"
        case ["SKIP_MEALS"]:
            return f"bỏ thực đơn {label}"
        case ["MOVE_WORKOUT", clock]:
            return f"dời buổi tập {label} sang {_clock(clock)}"
        case ["MOVE_MEAL", slot, clock]:
            return f"dời bữa {_SLOTS[slot]} {label} sang {_clock(clock)}"
        case ["SCALE_PORTION", slot, percent]:
            n = int(percent)
            if not 0 < abs(n) <= 99 or str(n) != percent:
                raise ValueError
            change = "tăng" if n > 0 else "giảm"
            return f"{change} {abs(n)}% khẩu phần đã chọn trong bữa {_SLOTS[slot]} {label}"
        case ["REPLACE_FOOD", slot]:
            return f"thay món trong bữa {_SLOTS[slot]} {label}"
        case ["REPLACE_EXERCISE"]:
            return f"thay bài tập ngày {label}"
    raise ValueError


def render_patch(detail: str | None) -> str | None:
    """Produce a complete response, or None for unknown/malformed details."""
    if not isinstance(detail, str) or len(detail) > 500:
        return None
    prefix, _, body = detail.partition(":")
    if prefix == "PATCH_ERR":
        return _ERRORS.get(body)
    if prefix != "PATCH_OK":
        return None
    if body == "UNDO":
        return "Đã hoàn tác lần chỉnh sửa gần nhất trên bản nháp. Lịch cá nhân chưa thay đổi."
    parts = body.split(";")
    if len(parts) > 8:
        return None
    try:
        if len(parts)>1 and all(item.startswith("ADD_EXERCISE|") for item in parts):
            from collections import Counter
            summary = ", ".join(action.replace("bài tập",f"{n} bài tập")
                                for action,n in Counter(_action(item) for item in parts).items())
        else:
            summary = ", ".join(_action(item) for item in parts)
    except (ValueError, KeyError):
        return None
    return f"Đã cập nhật bản nháp, {summary}. Lịch cá nhân chưa thay đổi."
