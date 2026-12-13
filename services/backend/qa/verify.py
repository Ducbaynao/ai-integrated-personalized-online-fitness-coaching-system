"""Exercise target code taken from the built artifact, without src/test or Maven."""

import tempfile, zipfile, subprocess, hashlib, sys
from pathlib import Path

jar = Path(sys.argv[1]).resolve()
with zipfile.ZipFile(jar) as z, tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    for n in z.namelist():
        if (
            n.startswith("BOOT-INF/lib/")
            and n.endswith(".jar")
            or n.startswith("BOOT-INF/classes/")
            and n.endswith(".class")
        ):
            z.extract(n, folder)
    cp = str(root / "BOOT-INF/classes") + ";" + str(root / "BOOT-INF/lib/*") + ";."
    subprocess.run(
        [
            "javac",
            "-encoding",
            "UTF-8",
            "-proc:none",
            "-cp",
            cp,
            "-d",
            ".",
            str(Path(__file__).with_name("CheckTargets.java").resolve()),
        ],
        cwd=root,
        check=True,
    )
    subprocess.run(
        [
            "java",
            "-ea",
            "-cp",
            cp,
            "com.fitnesscoaching.platform.modules.ai.application.service.CheckTargets",
        ],
        cwd=root,
        check=True,
    )
print(hashlib.sha256(jar.read_bytes()).hexdigest())
