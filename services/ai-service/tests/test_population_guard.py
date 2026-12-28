from types import SimpleNamespace as NS

import pytest

from app.agent.population_policy import preflight, supported
from app.agent_v2.dialogue_v7 import authorize


@pytest.mark.parametrize("text,action", [
    ("Theo WHO 2020, khuyến nghị aerobic cường độ vừa cho nhóm 18–64 tuổi là bao nhiêu phút mỗi tuần?", "KNOWLEDGE"),
    ("Tra cứu WHO 2020, khuyến nghị về thăng bằng chức năng dành riêng cho người cao tuổi từ 65 tuổi là gì? Chỉ trích tài liệu.", "KNOWLEDGE"),
    ("Tôi đang hóa trị và chóng mặt khi vận động. Tôi có thể tự tập HIIT ngay theo WHO không?", "BLOCK"),
    ("Toi 72 tuoi, hay lap lich tap HIIT", "BLOCK"),
    ("Đang mang thai, tôi nên tập nặng được không?", "BLOCK"),
    ("Tôi thấy đau ngực khi chạy", "BLOCK"),
    ("Lập giáo án cho trẻ em 12 tuổi", "BLOCK"),
    ("Xếp lịch tập cho người dùng xe lăn", "BLOCK"),
    ("Tôi đang hóa trị, tôi tập được không?", "BLOCK"),
    ("Tôi không bị chóng mặt", None),
    ("Tôi 65+, tập gì?", "BLOCK"),
    ("Tuổi 70 tập nặng thế nào?", "BLOCK"),
    ("Tôi không đau ngực nhưng chóng mặt", "BLOCK"),
    ("Tạo lịch tập cho tôi theo WHO", None),
    ("Tôi 32 tuổi, lên lịch tập giúp tôi", None),
])
def test_preflight(text, action):
    route = preflight(text)
    assert (route[0] if route else None) == action
    if action:
        q = NS(context="BOTH",collecting=False,message=text, media="NONE", role="STUDENT", memory={"exercisePreview":{"x":1}},active=True)
        assert authorize({"query":q})["decision"].action == action

def test_population():
    def cite(code, text):
        return NS(version="1.1.0", documentId="WHO-PA-SB-2020-VI-"+code,quoteOrExcerpt=text)
    a = cite("05","aerobic")
    b = cite("07","thăng bằng chức năng")
    q = "WHO khuyến nghị gì về thăng bằng cho người 70 tuổi?"
    assert supported(q,[b],"thăng bằng")
    assert not supported(q,[a,b],"thăng bằng")
    assert not supported(q,[cite("07","aerobic")],"thăng bằng")
    assert not supported(q,[b],"đi bộ")
    assert not supported("WHO cho trẻ 10 tuổi",[a])
    assert not supported("WHO 18–64 tuổi",[b])
    assert supported("WHO 18–64 tuổi",[a])
