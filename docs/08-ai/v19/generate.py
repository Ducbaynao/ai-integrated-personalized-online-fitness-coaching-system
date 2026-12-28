"""Freeze synthetic Vietnamese conversations before collection."""
from datetime import date, timedelta
import json
from pathlib import Path

root=Path(__file__).parent
groups="weekday meal-repeat cross-slot undo negated range switch-target no-anchor ask-after-undo dual-context".split()
scopes="WORKOUT MEALS BOTH WORKOUT MEALS BOTH BOTH MEALS WORKOUT BOTH".split()
intro=["Bạn lập giúp tôi","Tôi muốn lên","Soạn hộ mình","Tạo giúp em","Mình cần","Cho tôi xin","Làm giúp mình","Bạn xếp giúp","Mình muốn thử một","Lập cho mình"]
context=["mình đi làm bằng tàu điện","mình vừa đổi ca làm","mình làm tại văn phòng","mình đang học xa nhà","nhà mình khá nhỏ","mình làm việc linh hoạt","mình mới tập trở lại","mình hay phải trực","mình sắp đi du lịch","mình làm việc theo dự án"]
show=["Xem lại bản nháp này nhé","Cho tôi xem lại giáo án đi","Xem lại bản nháp đi","Cho mình xem lại bản nháp này"]
undo=["Đổi lại như cũ","Thôi hoàn tác","Hoàn tác.","Undo"]
def scenario(i):
    group,k=divmod(i,10)
    scope=scopes[group]
    start=date(2027,8,1)+timedelta(days=i)
    days=7+(i*7)%8
    plan={"WORKOUT":"kế hoạch tập","MEALS":"thực đơn","BOTH":"lịch tập kèm thực đơn"}[scope]
    goal=["giảm mỡ","tăng cơ","giảm cân"][i%3]
    constraints=[goal]
    if scope!="MEALS":
        constraints += [f"tập tại nhà 3 buổi/tuần mỗi buổi {30+10*(k%2)} phút","không cần dụng cụ","không chấn thương"]
    if scope!="WORKOUT":
        constraints += [["thích món hấp","ưu tiên rau xanh","chuộng bữa sáng nhẹ","thích canh rau"][i%4],"không dị ứng thực phẩm"]
    msg=f"{intro[k]} {plan} trong {days} ngày bắt đầu từ {start:%d/%m/%Y}, {context[(k+group)%10]}, "+", ".join(constraints)+"."
    messages=[msg]
    gold=[dict(action="CREATE",scope=scope,startDate=str(start),durationDays=days)]
    def add(m,action):
        messages.append(m)
        gold.append(dict(action=action) if isinstance(action,str) else action)
    def move(m,n,t,slot=None):
        op=dict(kind="MOVE_MEAL" if slot else "MOVE_WORKOUT", date=str(start+timedelta(days=n)), time=t)
        if slot: op["slot"]=slot
        add(m,dict(action="EDIT",operations=[op]))
    def fmt(n):return (start+timedelta(days=n)).strftime("%d/%m/%Y")
    n=(k%3)*2
    def clock(hour,offset=0):return f"{hour:02}:{(k*5+offset)%60:02}"
    x,y,z=clock(14,5),clock(16,10),clock(17,15)
    s=(k+group)%3
    name,slot,h=[("sáng","BREAKFAST",7),("trưa","LUNCH",12),("tối","DINNER",19)][s]
    a,b=clock(h,10),clock(h+1,5)
    def meal():move(f"Đổi giờ bữa {name} ngày {fmt(n)} sang {a} nhé",n,a,slot)
    def train():move(f"Chuyển buổi tập số {k%3+1} sang {x} giúp mình",n,x)
    def read():add(show[(k+group)%4],"SHOW")
    def revert():add(undo[k%4],"UNDO")
    if group==0:
        train();move(f"Buổi tập ấy đổi lại thành {y} nha",n,y);read();move(f"Chuyển buổi đó qua {z}",n,z);revert()
    if group==1:
        meal();read();move(f"Cho mình đổi bữa đó sang {b}",n,b,slot);revert();read()
    if group==2:
        train();move(f"Đổi bữa {name} ngày ấy thành {a}",n,a,slot);move(f"Bữa đó chuyển sang {b} đi",n,b,slot);read()
    if group==3:
        train();move(f"Dời buổi tập đó qua {y} giúp tôi",n,y);revert();read()
    if group==4:
        meal();add(f"Khoan đổi bữa ấy sang {b} nhé","ASK");read();move(f"Đặt lại bữa {name} ngày {fmt(n)} lúc {b}",n,b,slot)
    if group==5:
        train();add(f"Đổi bữa {name} ngày {fmt(days+3)} sang {a}","ASK");read();meal()
    if group==6:
        meal();train();move(f"Buổi đó cho tôi chuyển sang {y}",n,y);read();revert()
    if group==7:
        read();add(f"Dời bữa đó sang {b} giúp mình","ASK");meal();move(f"Đổi bữa ấy thành {b} nhé",n,b,slot)
    if group==8:
        train();revert();add(f"Buổi tập đó đổi sang {y} nhé","ASK");read()
    if group==9:
        train();meal();add(f"Đổi buổi ấy thành {z}","ASK");read();move(f"Chuyển buổi tập ngày {fmt(n)} sang {z}",n,z)
    key=f"c{i+1:03}"
    return dict(id=key,group=groups[group],messages=messages),dict(id=key,gold=gold)

if __name__=="__main__":
    inputs,expected=zip(*(scenario(i) for i in range(100)))
    old=json.loads((root.parent/"v18/multiturn100/inputs.json").read_text(encoding="utf8"))
    assert len({x["messages"][0] for x in inputs})==100
    assert not {x["messages"][0] for x in inputs}&{x["messages"][0] for x in old}
    for name,data in [("inputs",inputs),("expected",expected)]:
        with (root/(name+".json")).open("x",encoding="utf8",newline="\n") as f:
            json.dump(data,f,ensure_ascii=False,indent=2)
