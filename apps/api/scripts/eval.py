"""Run the eval set for a sample dataset and score the agent.

Usage (from apps/api):
    uv run python scripts/eval.py --check                      # gold SQL only, no LLM
    uv run python scripts/eval.py                              # default model, all cases
    uv run python scripts/eval.py --only orders-to-germany --tag dates
    uv run python scripts/eval.py --model anthropic/claude-haiku-5.5 --model openai/gpt-5-mini

Cases: evals/<dataset>.toml. Reports: evals/results/<dataset>-<model>-<time>.json.
"""

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from pathlib import Path

from api.config import llm_client, model_name
from api.engine import QueryError, run_query
from api.evals import CaseResult, EvalCase, load_cases, run_case
from api.profile import build_profile

ROOT = Path(__file__).resolve().parent.parent
DATASETS = ROOT / "data" / "datasets"
EVALS = ROOT / "evals"


def check(cases: list[EvalCase], path: Path) -> None:
    """Run each gold query and show its result, so a new case can be eyeballed."""
    failed = 0
    for case in cases:
        try:
            r = run_query(path, case.sql)
        except QueryError as e:
            failed += 1
            print(f"✗ {case.id}: {e}\n")
            continue
        flag = " ⚠ truncated" if r.truncated else ""
        print(f"✓ {case.id} — {len(r.rows)} rows{flag}  [{', '.join(r.columns)}]")
        for row in r.rows[:3]:
            print("   ", " | ".join(str(v) for v in row))
    print(f"\n{len(cases) - failed}/{len(cases)} gold queries ran.")
    if failed:
        sys.exit(1)


def evaluate(cases: list[EvalCase], path: Path, model: str, workers: int) -> list[CaseResult]:
    profile = build_profile(path)
    client = llm_client()
    print(f"\n=== {model} · {len(cases)} cases ===")

    def one(case: EvalCase) -> CaseResult:
        r = run_case(case, path, profile, client=client, model=model)
        mark = "✓" if r.passed else "✗"
        detail = "" if r.passed else f" — {r.reason}" + (f" ({r.error})" if r.error else "")
        print(f"{mark} {case.id} [{r.elapsed_s:.1f}s, {r.llm_calls} calls]{detail}", flush=True)
        return r

    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(one, cases))


def summarize(model: str, results: list[CaseResult]) -> dict:
    n = len(results)
    passed = sum(r.passed for r in results)
    tags: dict[str, list[bool]] = {}
    for r in results:
        for t in r.case.tags:
            tags.setdefault(t, []).append(r.passed)
    times = sorted(r.elapsed_s for r in results)
    return {
        "model": model,
        "cases": n,
        "passed": passed,
        "accuracy": passed / n if n else 0.0,
        "cost_usd": sum(r.cost_usd for r in results),
        "avg_cost_usd": sum(r.cost_usd for r in results) / n if n else 0.0,
        "median_s": times[n // 2] if n else 0.0,
        "avg_llm_calls": sum(r.llm_calls for r in results) / n if n else 0.0,
        "by_tag": {t: f"{sum(v)}/{len(v)}" for t, v in sorted(tags.items())},
    }


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", default="northwind")
    parser.add_argument("--model", action="append", help="repeat to compare models")
    parser.add_argument("--only", action="append", help="case id (repeatable)")
    parser.add_argument("--tag", action="append", help="only cases with this tag (repeatable)")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--check", action="store_true", help="run gold SQL only (no LLM)")
    args = parser.parse_args()

    path = DATASETS / f"{args.dataset}.duckdb"
    cases = load_cases(EVALS / f"{args.dataset}.toml")
    if args.only:
        cases = [c for c in cases if c.id in args.only]
    if args.tag:
        cases = [c for c in cases if set(c.tags) & set(args.tag)]
    if not cases:
        sys.exit("No cases selected.")

    if args.check:
        check(cases, path)
        return

    summaries = []
    for model in args.model or [model_name()]:
        started = time.time()
        results = evaluate(cases, path, model, args.workers)
        summary = summarize(model, results)
        summaries.append(summary)

        out = EVALS / "results"
        out.mkdir(exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(started))
        report = out / f"{args.dataset}-{model.replace('/', '_')}-{stamp}.json"
        report.write_text(
            json.dumps(
                {"summary": summary, "results": [asdict(r) for r in results]},
                indent=2,
                ensure_ascii=False,
                default=str,
            ),
            encoding="utf-8",
        )
        print(f"report: {report.relative_to(ROOT)}")

    print("\nmodel                                 acc      cost/q   median  calls")
    for s in summaries:
        print(
            f"{s['model']:<36} {s['passed']:>2}/{s['cases']:<3} {s['accuracy']:>5.0%}"
            f"  ${s['avg_cost_usd']:.4f}  {s['median_s']:>5.1f}s  {s['avg_llm_calls']:.1f}"
        )
    for s in summaries:
        print(f"\n{s['model']} by tag: " + ", ".join(f"{t} {v}" for t, v in s["by_tag"].items()))


if __name__ == "__main__":
    main()
