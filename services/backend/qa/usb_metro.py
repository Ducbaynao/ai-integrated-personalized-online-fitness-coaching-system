"""Own the loopback Metro child and only the two new reverse mappings."""
import contextlib
import http.client
import json
import re
import subprocess
import time
from urllib.parse import urlsplit

import runtime as q

METRO = 18091 + q.offset


def verify_bundle(wifi_host=None):
    client = http.client.HTTPConnection("127.0.0.1", METRO, timeout=240)
    try:
        host = wifi_host or "127.0.0.1"
        client.request("GET", "/", headers={"Host":f"{host}:{METRO}","Expo-Platform":"android","Accept":"application/expo+json"})
        response = client.getresponse()
        url = urlsplit(json.loads(response.read())["launchAsset"]["url"])
        if url.hostname != host or url.port != METRO:
            raise RuntimeError("Unexpected Expo host")
        client.request("GET", url.path + "?" + url.query)
        response = client.getresponse()
        bundle = response.read()
        if response.status != 200 or not all(x in bundle for x in (
            b"CHATQA1:", host.encode(), b"qa-plans", b"AgentQaRoot", b"QaDraft")):
            raise RuntimeError("Android bundle mismatch " + str(response.status))
        mode = b"wifi-v1" if wifi_host else b"usb-v1"
        if not re.search(rb'"EXPO_PUBLIC_CHATGIHIHI_QA":\s*\{[^}]*value:\s*"' + mode + b'"', bundle):
            raise RuntimeError("QA environment not injected")
        if q.blocks and (b":18380" not in bundle or b"qaJob" not in bundle or
                         not re.search(rb'"EXPO_PUBLIC_CHATGIHIHI_ALT":\s*\{[^}]*value:\s*"300"',bundle)):
            raise RuntimeError("Missing M4.3C bundle")
        print("QA Android bundle", len(bundle), url.path, flush=True)
    finally:
        client.close()


@contextlib.contextmanager
def metro(mobile, wifi_host=None):
    if q.free(METRO) != METRO:
        raise RuntimeError("Metro port in use")
    env = dict(q.env, EXPO_PUBLIC_CHATGIHIHI_QA="usb-v1", EXPO_NO_DOTENV="1",
               EXPO_NO_TELEMETRY="1", EXPO_OFFLINE="1", CI="1")
    if wifi_host:
        env.update(EXPO_PUBLIC_CHATGIHIHI_ALT=str(q.offset), EXPO_PUBLIC_CHATGIHIHI_QA="wifi-v1", EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST=wifi_host,
                   REACT_NATIVE_PACKAGER_HOSTNAME=wifi_host)
    with (q.root/"metro.log").open("wb") as log:
        child = subprocess.Popen(["node","node_modules/expo/bin/cli","start","--go","--localhost",
            "--port",str(METRO)], env=env, cwd=mobile, stdin=subprocess.DEVNULL,
            stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(100):
                if child.poll() is not None:
                    raise RuntimeError("Expo stopped. Check metro.log")
                if q.free(METRO) != METRO:
                    break
                time.sleep(0.5)
            listeners = subprocess.check_output(["netstat","-ano","-p","tcp"], text=True)
            addresses = [line.split()[1] for line in listeners.splitlines()
                         if "LISTENING" in line and line.split()[-1]==str(child.pid)]
            if addresses != [f"127.0.0.1:{METRO}"]:
                raise RuntimeError("Unexpected Metro listeners " + str(addresses))
            verify_bundle(wifi_host)
            yield
        finally:
            if child.poll() is None:
                child.terminate()
            child.wait()


@contextlib.contextmanager
def usb():
    def adb(*args):
        return subprocess.check_output(["adb",*args], text=True, timeout=15)
    rows = [l.split() for l in adb("devices","-l").splitlines()[1:] if l.strip()]
    if len(rows)!=1 or rows[0][1]!="device" or not re.fullmatch(r"[a-zA-Z0-9_-]+", rows[0][0]):
        raise RuntimeError("Connect exactly one authorized USB phone")
    serial = adb("-d","get-serialno").strip()
    if serial!=rows[0][0] or serial.startswith("emulator-"):
        raise RuntimeError("USB only")
    owned = []
    try:
        for port in ("tcp:18080","tcp:18091"):
            adb("-s",serial,"reverse","--no-rebind",port,port)
            owned.append(port)
        result = adb("-s",serial,"shell","am","start","-a","android.intent.action.VIEW",
                     "-d","exp://127.0.0.1:18091","host.exp.exponent")
        if "Error" in result:
            raise RuntimeError("Expo Go required")
        yield
    finally:
        for port in owned:
            with contextlib.suppress(subprocess.SubprocessError):
                adb("-s",serial,"reverse","--remove",port)
