"""Build the isolated source set in a new target directory. Never repackage the dev JAR."""

from pathlib import Path
import hashlib, shutil, subprocess, tempfile, zipfile

b = Path(__file__).resolve().parents[1]
base = b / "target"
root = Path(tempfile.mkdtemp(dir=base, prefix="ia-build-"))
shutil.copytree(
    b / "src/main",
    root / "src/main",
    ignore=shutil.ignore_patterns("application-dev.yml"),
)
shutil.copytree(b / "src/qa/java", root / "src/main/java", dirs_exist_ok=True)
shutil.copytree(b / "src/qa-id/java", root / "src/main/java", dirs_exist_ok=True)
import sys
blocks = "--blocks" in sys.argv
generation = blocks or "--plans" in sys.argv
if generation:
    shutil.copytree(b / "src/qa-b/java", root / "src/main/java", dirs_exist_ok=True)
if blocks:
    shutil.copytree(b / "src/qa-c/java", root / "src/main/java", dirs_exist_ok=True)
pom = (b / "pom.xml").read_text()
tag = "<artifactId>spring-boot-maven-plugin</artifactId>"
(root / "pom.xml").write_text(
    pom.replace(
        tag,
        tag
        + "<configuration><mainClass>com.fitnesscoaching.platform.modules.ai.application.service.QaMain</mainClass></configuration>",
    )
)
with (base / ("blocks-build.log" if blocks else "plans-build.log" if generation else "id-build.log")).open("w") as f:
    subprocess.run(
        [
            str(b / "mvnw.cmd"),
            "-o",
            "-B",
            "-f",
            str(root / "pom.xml"),
            "-Dmaven.test.skip=true",
            "package",
        ],
        cwd=b,
        stdout=f,
        stderr=subprocess.STDOUT,
        check=True,
    )
jar = next((root / "target").glob("*.jar"))
with zipfile.ZipFile(jar) as z:
    assert "service.QaMain" in z.read("META-INF/MANIFEST.MF").decode().replace(
        "\r\n ", ""
    )
    assert not any(
        "junit" in n.lower()
        or "/reports/" in n
        or "application-dev.yml" in n
        or "InteractiveHost.class" in n
        for n in z.namelist()
    )
    for name in [
        "QaMain","QaMerge","QaEvidence","QaDialogue",
        "QaPreview",
        "ContextInterpreter",
        "SemanticEdits",
        "QaTargets",
    ]:
        assert any(n.endswith("/" + name + ".class") for n in z.namelist())
    if blocks: assert any(n.endswith("/QaJobs.class") for n in z.namelist())
    if generation: assert any(n.endswith("/QaPlans.class") for n in z.namelist())
    for n in z.namelist():
        if n.startswith("BOOT-INF/classes/") and b"sk-proj-" in z.read(n):
            raise ValueError("credential pattern")
digest = hashlib.sha256(jar.read_bytes()).hexdigest()
out = base / ("chat-qa-" + digest[:12] + ".jar")
if not out.exists(): shutil.copyfile(jar, out)
print(out.name, digest)
