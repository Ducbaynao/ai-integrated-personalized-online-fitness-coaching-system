"""Keep Recovery tests away from all real session directories."""
import pytest


@pytest.fixture(autouse=True)
def isolated_sessions(tmp_path, monkeypatch):
    import recovery as r

    old = tmp_path / "prior"
    old.mkdir()
    (old / "session.db.stop").touch()
    monkeypatch.setattr(r, "LIVE", tmp_path / "recovery-unused")
    monkeypatch.setattr(r.orig, "LIVE", old)

    def manifest_only():
        r.require(r.orig.fingerprint() == r.orig.LOCK)
        return r.orig.read(r.orig.MANIFEST)["cases"]

    def recovery_only():
        r.require(r.policy() == r.LOCK)
        return manifest_only()

    monkeypatch.setattr(r.orig, "preflight", manifest_only)
    monkeypatch.setattr(r, "preflight", recovery_only)
