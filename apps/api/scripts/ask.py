"""Ask a question about a sample dataset from the terminal.

Usage (from apps/api):
    uv run python scripts/ask.py "Which category has the highest revenue?"
    uv run python scripts/ask.py --dataset northwind "Almanya'ya kaç sipariş gitti?"
"""

import argparse
import sys
import time
from pathlib import Path

from api.agent import run_agent
from api.config import llm_client, model_name
from api.profile import build_profile

DATASETS = Path(__file__).resolve().parent.parent / "data" / "datasets"


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("question")
    parser.add_argument("--dataset", default="northwind")
    args = parser.parse_args()

    path = DATASETS / f"{args.dataset}.duckdb"
    profile = build_profile(path)
    model = model_name()
    print(f"model: {model}\n")

    started = time.perf_counter()
    events = run_agent(args.question, path, profile, client=llm_client(), model=model)
    try:
        while True:
            event = next(events)
            if event.type == "sql":
                print(f"→ run_sql\n{event.data['sql']}")
            elif event.type == "sql_result":
                print(f"  ✓ {event.data['rows']} rows in {event.data['elapsed_ms']} ms\n")
            elif event.type == "sql_error":
                print(f"  ✗ {event.data['error']}\n")
            elif event.type == "error":
                print(f"✗ {event.data['message']}")
    except StopIteration as stop:
        result = stop.value

    print("=" * 60)
    print(f"SQL:\n{result.sql}\n")
    print(f"Assumptions: {result.assumptions}\n")
    if result.result:
        r = result.result
        print(" | ".join(r.columns))
        for row in r.rows[:15]:
            print(" | ".join(str(v) for v in row))
        if len(r.rows) > 15:
            print(f"... ({len(r.rows)} rows)")
    u = result.usage
    print(
        f"\n{u.llm_calls} LLM calls · {u.prompt_tokens:,} in / {u.completion_tokens:,} out tokens"
        f" · ${u.cost_usd:.5f} · {time.perf_counter() - started:.1f}s"
    )


if __name__ == "__main__":
    main()
