"""Run checks against packaged bytecode only."""
import hashlib, sys, tempfile, subprocess, zipfile
from pathlib import Path
jar=Path(sys.argv[1]).resolve()
assert jar.name=="chat-qa-"+hashlib.sha256(jar.read_bytes()).hexdigest()[:12]+".jar"
root=Path(tempfile.mkdtemp(dir=jar.parent))
with zipfile.ZipFile(jar) as z:
    for n in z.namelist():
        if n.startswith("BOOT-INF/classes/") and n.endswith(".class"):
            p=root/n[17:]
            p.parent.mkdir(exist_ok=True,parents=True)
            p.write_bytes(z.read(n))
        if n.startswith("BOOT-INF/lib/") and n.endswith(".jar"):
            (root/Path(n).name).write_bytes(z.read(n))
if "--source" in sys.argv:
    files=list((jar.parent.parent/"src/qa-id/java").rglob("*.java"))
    subprocess.run(["javac","-encoding","UTF-8","-cp",".;*","-d",".",*map(str,files)],cwd=root,check=True)
subprocess.run(["javac","-encoding","UTF-8","-cp",".;*","-d",".",str(Path(__file__).with_name("QaMergeChecks.java").resolve())],cwd=root,check=True)
subprocess.run(["java","-ea","-cp",".;*","com.fitnesscoaching.platform.modules.ai.application.service.QaMergeChecks"],cwd=root,check=True)
