"""Drive an already authenticated synthetic session on the Expo Go test emulator."""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET


def adb(*args):
    return subprocess.check_output(["adb", "-s", "emulator-5580", *args], timeout=30).decode("utf-8", "replace")


def snapshot():
    for _ in range(4):
        raw = adb("exec-out", "uiautomator", "dump", "/dev/tty")
        if "</hierarchy>" in raw:
            root = ET.fromstring(raw.split("</hierarchy>")[0] + "</hierarchy>")
            nodes = [n.attrib for n in root.iter("node") if n.get("package") == "host.exp.exponent"]
            if nodes:
                return nodes
        time.sleep(1)
    raise RuntimeError("Expo is not visible or busy")


def tap(nodes, label):
    hits = [n for n in nodes if n["content-desc"] == label and n.get("enabled") == "true"]
    if not hits:
        hits = [n for n in nodes if n["text"] == label and n.get("enabled") == "true"]
    if label.startswith("prefix="):
        hits = [n for n in nodes if n["content-desc"].startswith(label[7:]) and n["clickable"] == "true" and n["enabled"] == "true"]
    if len(hits) != 1:
        show(nodes)
        raise RuntimeError("Expected one active control: " + label)
    a, b, c, d = map(int, re.findall(r"\d+", hits[0]["bounds"]))
    # Expo Go's floating Tools button overlaps the top right corner.
    x = a + 10 if label == "Cuộc trò chuyện mới" else (a + c) // 2
    y = b + 18 if label == "Cuộc trò chuyện mới" else (b + d) // 2
    adb("shell", "input", "tap", str(x), str(y))
    time.sleep(1)


def show(nodes):
    for n in nodes:
        label = n["content-desc"] or n["text"]
        if label and n["password"] != "true" and len(label)>1:
            print(label[:180])


def run(actions):
    nodes = snapshot()
    for action in actions:
        if action == "back":
            adb("shell", "input", "keyevent", "BACK")
            time.sleep(1)
        elif action.startswith("wait="):
            time.sleep(int(action[5:]))
        elif action.startswith("expect="):
            label = action[7:]
            deadline = time.monotonic() + 60
            while not any(label in (n["content-desc"] or n["text"]) for n in nodes):
                if time.monotonic() >= deadline:
                    show(nodes)
                    raise AssertionError("Missing UI label: " + label)
                time.sleep(2)
                nodes = snapshot()
            print("PASS", label, flush=True)
            continue
        elif action == "scroll-end":
            # Scroll only inside the apply preview on the Pixel 8 QA emulator.
            if not any(n["text"] == "Áp dụng giáo án" for n in nodes):
                raise RuntimeError("Apply preview is not open")
            for _ in range(3):
                adb("shell", "input", "swipe", "500", "1810", "500", "460", "260")
                time.sleep(0.5)
        elif action.startswith("say="):
            text = action[4:]
            if not re.fullmatch(r"[A-Za-z0-9 ,.?!/:-]+", text):
                raise ValueError("Use ASCII text with adb input")
            tap(nodes, "Tin nhắn cho ChatGiHiHi")
            for index in range(0, len(text), 32):
                adb("shell", "input", "text", text[index:index+32].replace(" ", "%s"))
                time.sleep(0.4)
            time.sleep(1)
            if "mInputShown=true" in adb("shell", "dumpsys", "input_method"):
                adb("shell", "input", "keyevent", "BACK")
                time.sleep(1)
            nodes = snapshot()
            if not any(n["text"] == text for n in nodes):
                raise RuntimeError("Input mismatch, nothing sent")
            tap(nodes, "Gửi câu hỏi")
        else:
            tap(nodes, action)
        nodes = snapshot()
    show(nodes)


if __name__ == "__main__":
    run(sys.argv[1:])
