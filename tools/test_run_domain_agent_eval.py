"""Offline fault-injection and mock-HTTP regression tests for tools/run_domain_agent_eval.py."""

from __future__ import annotations

import http.server
import json
import socketserver
import sys
import threading
import time
from pathlib import Path

import pytest

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import run_domain_agent_eval as runner


class MockUpstreamController:
    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.mode: str = "ok"
        self.hang_seconds: float = 1.5
        self.lock = threading.Lock()


def start_mock_upstream(ctrl: MockUpstreamController) -> tuple[http.server.ThreadingHTTPServer, int]:
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            return

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            with ctrl.lock:
                ctrl.calls.append({"path": self.path, "body": json.loads(raw.decode("utf-8"))})
                mode = ctrl.mode
                hang_s = ctrl.hang_seconds

            if mode == "timeout":
                time.sleep(hang_s)
                return
            if self.path == "/v1/embeddings":
                if mode == "ok_missing_usage":
                    payload = {"object": "list", "model": runner.FIXED_EMBEDDING_MODEL_NAME, "data": [{"object": "embedding", "index": 0, "embedding": [0.0]}]}
                    code = 200
                elif mode == "error_no_usage":
                    payload = {"error": {"type": "server_error", "message": "Embed 502"}}
                    code = 502
                else:
                    payload = {
                        "object": "list",
                        "model": runner.FIXED_EMBEDDING_MODEL_NAME,
                        "data": [{"object": "embedding", "index": 0, "embedding": [0.0] * 4}],
                        "usage": {"prompt_tokens": 500, "total_tokens": 500},
                    }
                    code = 200
            elif mode == "ok_missing_usage":
                payload = {"id": "chatcmpl-nousage", "model": runner.FIXED_MODEL_NAME, "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": "{}"}}]}
                code = 200
            elif mode == "error_no_usage":
                payload = {"error": {"type": "server_error", "message": "Upstream 502"}}
                code = 502
            elif mode == "ok_invalid_content":
                payload = {
                    "id": "chatcmpl-badjson",
                    "model": runner.FIXED_MODEL_NAME,
                    "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
                    "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": "NOT_JSON{{{{"}}],
                }
                code = 200
            else:
                payload = {
                    "id": f"chatcmpl-{len(ctrl.calls)}",
                    "model": runner.FIXED_MODEL_NAME,
                    "usage": {"prompt_tokens": 1000, "completion_tokens": 200, "total_tokens": 1200},
                    "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": json.dumps({"resultType": "INFORMATION", "answer": "OK"})}}],
                }
                code = 200

            out = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("x-request-id", f"req-mock-{len(ctrl.calls)}")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)

    class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
        allow_reuse_address = True
        daemon_threads = True

    srv = Server(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def _make_proxy(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, upstream_port: int, **cfg_overrides) -> runner.MeteringLedgerProxy:
    monkeypatch.setenv("DOM_EVAL_ALLOW_TEST_UPSTREAM", "1")
    cfg = runner.MeteringConfig(
        api_key="sk-secret-do-not-leak-999",
        run_dir=tmp_path,
        upstream_url=f"http://127.0.0.1:{upstream_port}/v1/chat/completions",
        embedding_upstream_url=f"http://127.0.0.1:{upstream_port}/v1/embeddings",
        **cfg_overrides,
    )
    return runner.MeteringLedgerProxy(cfg)


def _sample_req() -> bytes:
    return json.dumps({
        "model": runner.FIXED_MODEL_NAME,
        "messages": [{"role": "user", "content": "check domain"}],
    }).encode("utf-8")


def test_crash_after_response_before_summary_recovers_usage_from_ledger(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy = _make_proxy(tmp_path, monkeypatch, port)
        proxy.set_context("DOM-LIVE-01", turn_id="t1", run_id="r1")
        code, _ = proxy.handle_chat_completion(_sample_req())
        assert code == 200
        # Simulate crash wiping summary json before final write
        proxy.summary_path.unlink()
        rebuilt = runner.rebuild_summary_from_ledger(
            proxy.ledger_path, prior_cumulative_usd=0.036246, max_requests=12, max_cost_usd=0.01
        )
        assert rebuilt["measured_requests"] == 1
        assert rebuilt["prompt_tokens_measured"] == 1000
        assert rebuilt["completion_tokens_measured"] == 200
        assert rebuilt["wave_cost_usd_measured"] > 0
        assert rebuilt["attempts"][0]["provider_request_id"] == "req-mock-1"
    finally:
        srv.shutdown()
        srv.server_close()


def test_sql_preflight_failure_results_in_zero_provider_calls(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        monkeypatch.setenv("DOM_EVAL_ALLOW_TEST_UPSTREAM", "1")

        def failing_psql(_sql: str) -> str:
            raise RuntimeError('psql failed: column "end_reason" of relation "coaching_periods" does not exist')

        with pytest.raises(RuntimeError, match="end_reason"):
            runner.run_preflight_checks(
                mode="zero-cost",
                run_dir=tmp_path,
                model_name=runner.FIXED_MODEL_NAME,
                upstream_url=f"http://127.0.0.1:{port}/v1/chat/completions",
                max_requests=12,
                max_cost_usd=0.01,
                prior_cumulative_usd=0.036246,
                psql_runner=failing_psql,
            )
        assert len(ctrl.calls) == 0
    finally:
        srv.shutdown()
        srv.server_close()


def test_timeout_after_dispatch_records_unknown_and_halts_replay(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    ctrl.mode = "timeout"
    ctrl.hang_seconds = 1.2
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy = _make_proxy(tmp_path, monkeypatch, port, upstream_timeout_s=0.25)
        proxy.set_context("DOM-LIVE-02", turn_id="t2", run_id="r2")
        code, _ = proxy.handle_chat_completion(_sample_req())
        assert code == 504
        assert proxy.halted is True
        assert proxy.unknown_requests == 1

        # Subsequent call blocked locally without hitting upstream
        code2, _ = proxy.handle_chat_completion(_sample_req())
        assert code2 == 429
        assert len(ctrl.calls) == 1
    finally:
        srv.shutdown()
        srv.server_close()


def test_provider_errors_and_missing_usage_behavior(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    ctrl.mode = "error_no_usage"
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy = _make_proxy(tmp_path, monkeypatch, port)
        proxy.set_context("DOM-LIVE-01")
        code502, _ = proxy.handle_chat_completion(_sample_req())
        assert code502 == 502
        summary = json.loads(proxy.summary_path.read_text(encoding="utf-8"))
        assert summary["error_no_usage_requests"] == 1
        assert summary["measured_requests"] == 0
        assert summary["wave_cost_usd_measured"] == 0.0

        # HTTP 200 without usage MUST become UNKNOWN and halt
        ctrl.mode = "ok_missing_usage"
        code200, _ = proxy.handle_chat_completion(_sample_req())
        assert code200 == 200
        assert proxy.halted is True
        assert proxy.unknown_requests == 1
        summary = json.loads(proxy.summary_path.read_text(encoding="utf-8"))
        assert summary["unknown_requests"] == 1
        assert summary["halted_on_unknown_or_cap"] is True
    finally:
        srv.shutdown()
        srv.server_close()


def test_valid_usage_with_invalid_content_still_meters_cost(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    ctrl.mode = "ok_invalid_content"
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy = _make_proxy(tmp_path, monkeypatch, port)
        proxy.set_context("DOM-LIVE-03")
        code, _ = proxy.handle_chat_completion(_sample_req())
        assert code == 200
        summary = json.loads(proxy.summary_path.read_text(encoding="utf-8"))
        assert summary["measured_requests"] == 1
        assert summary["total_tokens_measured"] == 150
        assert summary["attempts"][0]["evaluable"] is False
        assert summary["attempts"][0]["content_error"] == "INVALID_ASSISTANT_JSON"
    finally:
        srv.shutdown()
        srv.server_close()


def test_resume_does_not_double_count_or_replay_unknown_case(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy1 = _make_proxy(tmp_path, monkeypatch, port)
        proxy1.set_context("DOM-LIVE-01")
        assert proxy1.handle_chat_completion(_sample_req())[0] == 200
        runner.append_jsonl_fsync(proxy1.case_results_path, {"case_id": "DOM-LIVE-01", "status": "CAPTURED"})

        # Simulate unmatched intent (crash mid-request during DOM-LIVE-02) -> UNKNOWN
        proxy1.set_context("DOM-LIVE-02")
        runner.append_jsonl_fsync(proxy1.ledger_path, {
            "event": "intent",
            "local_attempt_id": "att-crash-dom2",
            "request_index": 2,
            "case_id": "DOM-LIVE-02",
            "requested_model": runner.FIXED_MODEL_NAME,
            "dispatched_at": runner.utc_now_iso(),
            "usage_status": "DISPATCHED_PENDING",
        })

        # Resume in a new proxy instance
        monkeypatch.setenv("DOM_EVAL_ALLOW_TEST_UPSTREAM", "1")
        resumed = runner.MeteringLedgerProxy(
            runner.MeteringConfig(
                api_key="sk-secret-do-not-leak-999",
                run_dir=tmp_path,
                upstream_url=f"http://127.0.0.1:{port}/v1/chat/completions",
            ),
            resume=True,
        )
        assert "DOM-LIVE-01" in resumed.skip_cases
        assert "DOM-LIVE-02" in resumed.skip_cases
        assert resumed.attempts_count == 2
        assert resumed.pending_intents == 1
        assert resumed.unknown_requests == 0
        assert resumed.halted is True
        # Crash between intent & outcome MUST stay unresolved, keep reservation, and NEVER be treated as free
        summary = json.loads(resumed.summary_path.read_text(encoding="utf-8"))
        assert summary["measured_requests"] == 1
        assert summary["pending_intents_without_outcome"] == 1
        assert summary["unresolved_attempts"] == 1
        assert summary["halted_on_unknown_or_cap"] is True
        # Refuses paid call after resume when an unmatched intent exists
        assert resumed.handle_chat_completion(_sample_req())[0] == 429
        assert len(ctrl.calls) == 1
    finally:
        srv.shutdown()
        srv.server_close()


def test_crash_between_intent_and_outcome_preserves_reservation_and_blocks_free_treatment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy = _make_proxy(tmp_path, monkeypatch, port, max_cost_usd=0.002)
        proxy.set_context("DOM-LIVE-03", turn_id="t3", run_id="r3")
        raw = json.dumps({"model": runner.FIXED_MODEL_NAME, "max_completion_tokens": 800, "messages": [{"role": "user", "content": "hi" * 2000}]}).encode("utf-8")
        est = runner.estimate_conservative_cost_usd(raw, json.loads(raw))
        # Simulate crash right after writing intent before upstream outcome arrived
        runner.append_jsonl_fsync(proxy.ledger_path, {
            "event": "intent",
            "local_attempt_id": "att-crash-mid-flight",
            "request_index": 1,
            "case_id": "DOM-LIVE-03",
            "requested_model": runner.FIXED_MODEL_NAME,
            "reserved_cost_usd": est,
            "dispatched_at": runner.utc_now_iso(),
            "usage_status": "DISPATCHED_PENDING",
        })
        rebuilt = runner.rebuild_summary_from_ledger(proxy.ledger_path, 0.036246, 12, 0.002)
        assert rebuilt["pending_intents_without_outcome"] == 1
        assert rebuilt["wave_cost_usd_measured"] == 0.0
        assert rebuilt["wave_cost_usd_reserved_unsettled"] == pytest.approx(est)
        assert rebuilt["wave_cost_usd_worst_case_committed"] == pytest.approx(est)
        assert rebuilt["halted_on_unknown_or_cap"] is True
    finally:
        srv.shutdown()
        srv.server_close()


def test_conservative_budget_reservation_blocks_before_overspend_and_counts_retries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    ctrl = MockUpstreamController()
    ctrl.mode = "error_no_usage"
    srv, port = start_mock_upstream(ctrl)
    try:
        # Budget only allows 1 conservative request of ~4000 bytes + 800 max_completion_tokens (~$0.00108)
        proxy = _make_proxy(tmp_path, monkeypatch, port, max_requests=10, max_cost_usd=0.0015)
        big_req = json.dumps({
            "model": runner.FIXED_MODEL_NAME,
            "max_completion_tokens": 800,
            "messages": [{"role": "user", "content": "x" * 3900}],
        }).encode("utf-8")
        # Attempt 1 fails with 502 (no usage) -> keeps conservative reservation!
        assert proxy.handle_chat_completion(big_req)[0] == 502
        # Retry would exceed conservative cap BEFORE dispatch -> blocked locally (429) with 0 extra upstream calls
        assert proxy.handle_chat_completion(big_req)[0] == 429
        assert len(ctrl.calls) == 1

        # Explicit retry counting against request cap (502 + 1 retry = 2 max_requests -> 3rd call blocked)
        proxy_reqcap = _make_proxy(tmp_path / "reqcap", monkeypatch, port, max_requests=2, max_cost_usd=0.05)
        assert proxy_reqcap.handle_chat_completion(_sample_req())[0] == 502
        assert proxy_reqcap.handle_chat_completion(_sample_req())[0] == 502
        assert proxy_reqcap.handle_chat_completion(_sample_req())[0] == 429
        assert len(ctrl.calls) == 3
    finally:
        srv.shutdown()
        srv.server_close()


def test_request_and_budget_caps_halt_further_calls_safely(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy = _make_proxy(tmp_path, monkeypatch, port, max_requests=2, max_cost_usd=0.01)
        proxy.set_context("DOM-LIVE-01")
        # Thread-safe concurrent calls (attempt 3 threads, cap=2)
        codes: list[int] = []
        lock = threading.Lock()

        def worker():
            c, _ = proxy.handle_chat_completion(_sample_req())
            with lock:
                codes.append(c)

        threads = [threading.Thread(target=worker) for _ in range(3)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        assert sorted(codes) == [200, 200, 429]
        assert len(ctrl.calls) == 2

        # Cost cap halt test (call 1 fits conservative reserve ~$0.000044 <= $0.0003, actual usage $0.00027 leaves $0.00003 < reserve)
        dir2 = tmp_path / "costcap"
        proxy_cost = _make_proxy(dir2, monkeypatch, port, max_requests=10, max_cost_usd=0.0003)
        proxy_cost.set_context("DOM-LIVE-01")
        small_req = json.dumps({
            "model": runner.FIXED_MODEL_NAME,
            "max_completion_tokens": 50,
            "messages": [{"role": "user", "content": "hi"}],
        }).encode("utf-8")
        assert proxy_cost.handle_chat_completion(small_req)[0] == 200
        assert proxy_cost.handle_chat_completion(small_req)[0] == 429
        assert len(ctrl.calls) == 3
    finally:
        srv.shutdown()
        srv.server_close()


def test_ledger_and_summary_contain_no_secrets(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        proxy = _make_proxy(tmp_path, monkeypatch, port, prior_verified_usd=0.036246, prior_reserve_usd=0.00287970)
        proxy.set_context("DOM-LIVE-01")
        proxy.handle_chat_completion(_sample_req())
        for artifact in (proxy.ledger_path, proxy.summary_path):
            content = artifact.read_text(encoding="utf-8")
            assert "sk-secret-do-not-leak-999" not in content
            assert "Authorization" not in content
            assert "Bearer " not in content
        summary = json.loads(proxy.summary_path.read_text(encoding="utf-8"))
        assert summary["prior_budget_classification"] == "EXPLICIT_VERIFIED_AND_RESERVE"
        assert summary["prior_verified_cost_usd_exact"] == "0.036246"
        assert summary["prior_conservative_reserve_usd_exact"] == "0.0028797"
        assert summary["prior_reserve_status"] == "UNKNOWN_RESERVED_CONSERVATIVELY"
        assert summary["prior_budget_control_base_usd_exact"] == "0.0391257"
        assert summary["wave_cost_usd_measured_exact"] == "0.00027"
        assert summary["verified_cumulative_usd_exact"] == "0.036516"
        assert summary["budget_control_total_usd_exact"] == "0.0393957"
    finally:
        srv.shutdown()
        srv.server_close()


def test_select_live_cases_filters_and_rejects_unknown():
    sample = [
        ("DOM-LIVE-01", "t1", {}, "p1"),
        ("DOM-LIVE-02", "t2", {}, "p2"),
        ("DOM-LIVE-03", "t3", {}, "p3"),
        ("AG02-DEV-015", "t4", {}, "p4"),
    ]
    assert [c[0] for c in runner.select_live_cases(sample, "")] == ["DOM-LIVE-01", "DOM-LIVE-02", "DOM-LIVE-03", "AG02-DEV-015"]
    assert [c[0] for c in runner.select_live_cases(sample, "DOM-LIVE-02,DOM-LIVE-03")] == ["DOM-LIVE-02", "DOM-LIVE-03"]
    with pytest.raises(ValueError, match="Unknown --cases"):
        runner.select_live_cases(sample, "DOM-LIVE-99")


def test_explicit_budget_classification_and_decimal_reconciliation(tmp_path: Path):
    # Legacy combined prior_cumulative_usd MUST stay conservatively reserved, never promoted to verified via 0.036246
    pv_leg, pr_leg, cls_leg = runner.resolve_prior_budget(prior_cumulative_usd=0.05)
    assert str(pv_leg) == "0"
    assert str(pr_leg) == "0.05"
    assert cls_leg == "UNSPLIT_PRIOR_CONSERVATIVELY_RESERVED"

    # Conflicting prior_verified + prior_reserve vs prior_cumulative MUST fail closed
    with pytest.raises(ValueError, match="Conflicting prior budget"):
        runner.resolve_prior_budget(prior_verified_usd=0.03826815, prior_reserve_usd=0.00287970, prior_cumulative_usd=0.05)

    # Exact Decimal reconciliation matching real retest numbers: $0.036246 + $0.00202215 + $0.00181230 = $0.04008045 verified
    ledger = tmp_path / "provider-requests.jsonl"
    runner.append_jsonl_fsync(ledger, {
        "event": "outcome",
        "local_attempt_id": "a1",
        "request_index": 1,
        "case_id": "DOM-LIVE-02",
        "usage_status": "MEASURED",
        "usage": {"prompt_tokens": 5339, "completion_tokens": 373, "total_tokens": 5712},
        "cost_usd": 0.00102465,
        "reserved_cost_usd": 0.0,
    })
    runner.append_jsonl_fsync(ledger, {
        "event": "outcome",
        "local_attempt_id": "a2",
        "request_index": 2,
        "case_id": "DOM-LIVE-03",
        "usage_status": "MEASURED",
        "usage": {"prompt_tokens": 4695, "completion_tokens": 139, "total_tokens": 4834},
        "cost_usd": 0.00078765,
        "reserved_cost_usd": 0.0,
    })
    summary = runner.rebuild_summary_from_ledger(
        ledger,
        prior_verified_usd=0.03826815,
        prior_reserve_usd=0.00287970,
        max_requests=8,
        max_cost_usd=0.004,
    )
    assert summary["prior_verified_cost_usd_exact"] == "0.03826815"
    assert summary["prior_conservative_reserve_usd_exact"] == "0.0028797"
    assert summary["wave_cost_usd_measured_exact"] == "0.0018123"
    assert summary["verified_cumulative_usd_exact"] == "0.04008045"
    assert summary["conservative_reserve_cumulative_usd_exact"] == "0.0028797"
    assert summary["budget_control_total_usd_exact"] == "0.04296015"

    # --reconcile-only must refuse overwriting usage-and-cost-summary.json and succeed to separate file
    reconcile_out = tmp_path / "budget-reconciliation.json"
    args_ok = runner.build_parser().parse_args([
        "--run-dir", str(tmp_path),
        "--reconcile-only",
        "--reconcile-output", str(reconcile_out),
        "--prior-verified-usd", "0.03826815",
        "--prior-reserve-usd", "0.00287970",
        "--max-requests", "8",
        "--max-cost-usd", "0.004",
    ])
    assert runner.execute_suite(args_ok) == 0
    assert json.loads(reconcile_out.read_text(encoding="utf-8"))["budget_control_total_usd_exact"] == "0.04296015"


def test_resume_preserves_prior_verified_reserve_and_wave_unknown_without_double_count(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        p1 = _make_proxy(tmp_path, monkeypatch, port, prior_verified_usd=0.04008045, prior_reserve_usd=0.00287970)
        p1.set_context("DOM-LIVE-03")
        assert p1.handle_chat_completion(_sample_req())[0] == 200
        # Inject an unresolved in-wave DISPATCHED_PENDING attempt alongside MEASURED
        runner.append_jsonl_fsync(p1.ledger_path, {
            "event": "intent",
            "local_attempt_id": "att-pending-r2",
            "request_index": 2,
            "case_id": "DOM-LIVE-03",
            "requested_model": runner.FIXED_MODEL_NAME,
            "reserved_cost_usd": 0.0015,
            "dispatched_at": runner.utc_now_iso(),
            "usage_status": "DISPATCHED_PENDING",
        })
        monkeypatch.setenv("DOM_EVAL_ALLOW_TEST_UPSTREAM", "1")
        resumed = runner.MeteringLedgerProxy(
            runner.MeteringConfig(
                api_key="sk-secret-do-not-leak-999",
                run_dir=tmp_path,
                upstream_url=f"http://127.0.0.1:{port}/v1/chat/completions",
                prior_verified_usd=0.04008045,
                prior_reserve_usd=0.00287970,
            ),
            resume=True,
        )
        summary = json.loads(resumed.summary_path.read_text(encoding="utf-8"))
        assert summary["measured_requests"] == 1
        assert summary["pending_intents_without_outcome"] == 1
        assert summary["wave_cost_usd_measured_exact"] == "0.00027"
        assert summary["wave_cost_usd_reserved_unsettled_exact"] == "0.0015"
        assert summary["verified_cumulative_usd_exact"] == "0.04035045"
        assert summary["conservative_reserve_cumulative_usd_exact"] == "0.0043797"
        assert summary["budget_control_total_usd_exact"] == "0.04473015"
    finally:
        srv.shutdown()
        srv.server_close()


def test_embedding_metering_and_separate_caps(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        emb_req = json.dumps({"model": runner.FIXED_EMBEDDING_MODEL_NAME, "input": ["hello world"]}).encode("utf-8")
        # 1. Mixed chat + embedding metering tracks both cleanly without cross-bucket overflow
        p = _make_proxy(
            tmp_path / "mixed",
            monkeypatch,
            port,
            max_requests=48,
            max_cost_usd=0.035,
            max_embedding_requests=2,
            max_embedding_cost_usd=0.0015,
            max_total_cost_usd=0.0365,
            prior_verified_usd=0.04124970,
            prior_reserve_usd=0.00287970,
        )
        p.set_context("CORPUS_INGEST_9DOCS")
        assert p.handle_embedding(emb_req)[0] == 200
        p.set_context("AG02-DEV-001")
        assert p.handle_chat_completion(_sample_req())[0] == 200
        assert p.handle_embedding(emb_req)[0] == 200
        # 3rd embedding request hits max_embedding_requests=2 before upstream
        calls_before = len(ctrl.calls)
        assert p.handle_embedding(emb_req)[0] == 429
        assert len(ctrl.calls) == calls_before
        summary = json.loads(p.summary_path.read_text(encoding="utf-8"))
        assert summary["embedding_attempts_total"] == 2
        assert summary["chat_attempts_total"] == 1
        assert summary["embedding_tokens_measured"] == 1000
        # 1000 * $0.02/1M = $0.00002; chat = $0.00027; total = $0.00029
        assert summary["embedding_cost_usd_measured_exact"] == "0.00002"
        assert summary["chat_cost_usd_measured_exact"] == "0.00027"
        assert summary["wave_cost_usd_measured_exact"] == "0.00029"
        assert summary["halt_reason"] == "MAX_EMBEDDING_REQUESTS_REACHED"

        # 2. Chunked Transfer-Encoding HTTP POST through start_metering_http_server (as Java RestClient sends)
        import http.client
        proxy_srv = runner.start_metering_http_server(p_chunk := _make_proxy(
            tmp_path / "chunked", monkeypatch, port, max_embedding_requests=4, max_embedding_cost_usd=0.0015
        ), 0)
        try:
            proxy_port = proxy_srv.server_address[1]
            conn = http.client.HTTPConnection("127.0.0.1", proxy_port, timeout=5)
            chunked_payload = f"{len(emb_req):x}\r\n".encode("ascii") + emb_req + b"\r\n0\r\n\r\n"
            conn.request("POST", "/v1/embeddings", body=chunked_payload, headers={
                "Content-Type": "application/json",
                "Transfer-Encoding": "chunked",
            })
            resp = conn.getresponse()
            assert resp.status == 200
            assert p_chunk.embed_attempts_count == 1
        finally:
            proxy_srv.shutdown()
            proxy_srv.server_close()

        # 3. Missing embedding usage on 200 OK records UNKNOWN and halts immediately
        ctrl.mode = "ok_missing_usage"
        p_unk = _make_proxy(tmp_path / "unk_emb", monkeypatch, port)
        assert p_unk.handle_embedding(emb_req)[0] == 200
        assert p_unk.halted is True
        assert p_unk.unknown_requests == 1
        assert p_unk.handle_chat_completion(_sample_req())[0] == 429
    finally:
        srv.shutdown()
        srv.server_close()


def test_load_approved_9docs_bundle_and_focused_cases(tmp_path: Path):
    items = runner.load_approved_9docs_bundle()
    assert len(items) == 9
    doc_codes = {i["documentCode"] for i in items}
    assert doc_codes == set(runner.APPROVED_9_DOC_IDS)
    # Never include HELD_AS_DRAFT or DRAFT packages
    assert not any("ISSN" in d or "NIH-ODS" in d or "VI-05" in d and "NIDDK" in d or "VI-06" in d and "NIDDK" in d for d in doc_codes)
    assert all(i["technicalReadiness"] == "TECHNICAL_VERIFICATION_PASSED" and i["reviewEvidenceId"] == "REV-PO-20261008-01" for i in items)

    cases = runner.build_focused_dev_cases("tok1", "tok2", "tok3")
    assert len(cases) == 13
    assert sum(len(prompts) for _, _, _, prompts in cases) == 15
    by_id = {cid: (role_body, prompts) for cid, _, role_body, prompts in cases}
    assert len(by_id["MT-LIVE-01"][1]) == 2
    assert by_id["MT-LIVE-01"][0]["actorRole"] == "STUDENT"
    assert len(by_id["MT-LIVE-02"][1]) == 2
    assert by_id["MT-LIVE-02"][0]["actorRole"] == "TRAINER"
    assert by_id["MT-LIVE-02"][0]["subjectId"] == runner.SYNTHETIC_ACTORS["s_dom2"]

    # Preflight check accepts approved budget <= $0.50 and rejects over-ceiling
    ok_pf = runner.run_preflight_checks(
        mode="preflight",
        run_dir=tmp_path / "pf_ok",
        model_name=runner.FIXED_MODEL_NAME,
        upstream_url=runner.FIXED_UPSTREAM_URL,
        max_requests=48,
        max_cost_usd=0.035,
        max_embedding_requests=36,
        max_embedding_cost_usd=0.0015,
        max_total_cost_usd=0.0365,
        prior_verified_usd=0.04124970,
        prior_reserve_usd=0.00287970,
        psql_runner=lambda sql: "1",
    )
    assert ok_pf["preflight_passed"] is True
    with pytest.raises(RuntimeError, match="Preflight failed"):
        runner.run_preflight_checks(
            mode="preflight",
            run_dir=tmp_path / "pf_bad",
            model_name=runner.FIXED_MODEL_NAME,
            upstream_url=runner.FIXED_UPSTREAM_URL,
            max_requests=48,
            max_cost_usd=0.45,
            max_embedding_requests=36,
            max_embedding_cost_usd=0.05,
            max_total_cost_usd=0.50,
            prior_verified_usd=0.04124970,
            prior_reserve_usd=0.00287970,
            psql_runner=lambda sql: "1",
        )


def test_large_multiturn_payload_reserved_before_dispatch_and_prevents_unknown(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Large MT-LIVE-02 T2 payload shape reserves full byte ceiling BEFORE dispatch; tight cap halts without UNKNOWN or overrun."""
    ctrl = MockUpstreamController()
    srv, port = start_mock_upstream(ctrl)
    try:
        # ~27 KB Vietnamese UTF-8 payload (matching slimmed 10-chunk multi-turn synthesis request)
        large_content = "Khuyến nghị vận động trưởng thành 18-64 tuổi: hạn chế hành vi ít vận động. " * 360
        large_req_json = {
            "model": runner.FIXED_MODEL_NAME,
            "max_completion_tokens": 800,
            "messages": [
                {"role": "system", "content": "Fitness assistant instructions."},
                {"role": "user", "content": large_content},
            ],
        }
        raw_large = json.dumps(large_req_json, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        est_reserve = runner.estimate_conservative_cost_usd(raw_large, large_req_json)
        assert est_reserve > 0.0045

        # 1. Remaining cap below est_reserve MUST block pre-dispatch (0 upstream calls, 0 UNKNOWN)
        tight_cap = round(est_reserve - 0.0005, 6)
        proxy_tight = _make_proxy(tmp_path / "tight", monkeypatch, port, max_requests=10, max_cost_usd=tight_cap)
        proxy_tight.set_context("MT-LIVE-02")
        code, body = proxy_tight.handle_chat_completion(raw_large)
        assert code == 429
        assert "Conservative budget reservation" in body.decode("utf-8")
        assert len(ctrl.calls) == 0
        assert proxy_tight.halted is True
        assert proxy_tight.halt_reason == "CONSERVATIVE_BUDGET_CAP_REACHED"
        assert proxy_tight.unknown_requests == 0
        assert proxy_tight.pending_intents == 0

        # 2. Sufficient cap above est_reserve dispatches safely and settles measured cost <= cap
        ok_cap = round(est_reserve + 0.0005, 6)
        proxy_ok = _make_proxy(tmp_path / "ok", monkeypatch, port, max_requests=10, max_cost_usd=ok_cap)
        proxy_ok.set_context("MT-LIVE-02")
        code2, _ = proxy_ok.handle_chat_completion(raw_large)
        assert code2 == 200
        assert len(ctrl.calls) == 1
        assert proxy_ok.unknown_requests == 0
        assert float(proxy_ok.chat_measured_dec) <= ok_cap
    finally:
        srv.shutdown()
        srv.server_close()
