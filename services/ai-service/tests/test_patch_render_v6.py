"""Validation of V6 patch templates and compact Spring wire data."""

import pytest

from app.agent_v2.patch_render_v6 import render_patch


def test_compound_change_renders_dates_and_times_without_draft_identity():
    text = render_patch("PATCH_OK:MOVE_WORKOUT|2026-12-31|16:00;MOVE_MEAL|2027-01-01|LUNCH|12:45")
    assert "31/12" in text and "16:00" in text
    assert "bữa trưa 01/01" in text and "12:45" in text
    assert "Lịch cá nhân chưa thay đổi" in text


@pytest.mark.parametrize(
    "payload,expected",
    [
        ("SKIP_WORKOUT|2026-12-29", "nghỉ tập 29/12"),
        ("SKIP_MEALS|2026-12-29", "bỏ thực đơn 29/12"),
        ("SCALE_PORTION|2027-01-02|DINNER|-20", "giảm 20%"),
        ("SCALE_PORTION|2027-01-02|BREAKFAST|12", "tăng 12%"),
        ("REPLACE_FOOD|2027-01-02|SNACK", "bữa phụ"),
        ("REPLACE_EXERCISE|2027-01-02", "thay bài"),
        ("UNDO", "hoàn tác"),
    ],
)
def test_action(payload, expected):
    assert expected in render_patch("PATCH_OK:" + payload)


@pytest.mark.parametrize(
    "code",
    [
        "TARGET",
        "MISSING",
        "ITEM",
        "ACTION",
        "PERIOD",
        "DETAILS",
        "CONFLICT",
        "COMPONENT",
        "STALE",
        "SESSION",
        "MIDNIGHT",
        "OVERRUN",
        "UNIT",
        "QUANTITY",
        "RANGE",
        "SWAP",
        "VARIATION",
        "COLLISION",
        "SCOPE",
        "VALIDATION",
        "UNAVAILABLE",
        "PAST",
        "NEEDS_REVIEW",
        "NO_CHANGE",
        "UNDO",
    ],
)
def test_error(code):
    reply = render_patch("PATCH_ERR:" + code)
    assert reply and "Đã cập nhật" not in reply and "PATCH_ERR:" not in reply


@pytest.mark.parametrize(
    "value",
    [
        None,
        "",
        "inject",
        "PATCH_OK:",
        "PATCH_ERR:INVALID",
        "PATCH_OK:ACCEPT|2027-01-01",
        "PATCH_OK:MOVE_MEAL|2027-01-01|DINNER|25:00",
        "PATCH_OK:MOVE_WORKOUT|2027-01-01|5:00",
        "PATCH_OK:MOVE_WORKOUT|2027-02-30|16:00",
        "PATCH_OK:MOVE_WORKOUT|20270101|16:01",
        "PATCH_OK:MOVE_MEAL|2027-01-01|SECRET|16:00",
        "PATCH_OK:SKIP_MEALS|2027-01-01;DO_SOMETHING",
        "PATCH_OK:SCALE_PORTION|2027-01-01|LUNCH|100",
        "PATCH_OK:SCALE_PORTION|2027-01-01|LUNCH|0",
        "PATCH_OK:REPLACE_FOOD|2027-01-01|LUNCH|secret",
        "PATCH_OK:UNDO;UNDO",
        "PATCH_OK:" + ";".join(["SKIP_WORKOUT|2027-01-01"] * 9),
    ],
)
def test_untrusted_or_malformed_details_do_not_echo(value):
    assert render_patch(value) is None
