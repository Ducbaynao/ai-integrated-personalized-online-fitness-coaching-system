# Development tools

Place repeatable repository maintenance, data generation, validation, and local setup scripts here. Scripts must not contain secrets.

- `run_domain_agent_eval.py`: Hardened isolated evaluation runner (`preflight`, `zero-cost`, `live-compensation`) with SQL `ROLLBACK` dry-run preflight, per-request intent/outcome JSONL ledger (`fsync`), atomic summary rebuild, and `UNKNOWN`-usage halt guards. Regression tests: `test_run_domain_agent_eval.py`.

