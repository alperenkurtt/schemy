"""The full question-answering pipeline as one stream of events.

    agent steps → result table → report + chart → done

Each event is {"event": <name>, "data": <JSON-safe dict>}; the API sends them
to the browser as Server-Sent Events.
"""

import time
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from datetime import time as dtime
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any
from uuid import UUID

from openai import OpenAI

from api.agent import run_agent
from api.engine import QueryResult
from api.profile import DatasetProfile, build_profile
from api.report import write_report

DATASETS_DIR = Path(__file__).resolve().parents[2] / "data" / "datasets"
SAMPLE_DATASETS = {"northwind"}


def sample_path(name: str) -> Path:
    if name not in SAMPLE_DATASETS:
        raise KeyError(name)
    return DATASETS_DIR / f"{name}.duckdb"


@lru_cache(maxsize=16)
def cached_profile(path: Path, mtime: float) -> DatasetProfile:
    # mtime is part of the cache key, so a rebuilt dataset gets a fresh profile.
    return build_profile(path)


def to_json(value: Any) -> Any:
    """Make a DuckDB value JSON-safe."""
    if value is None or isinstance(value, bool | int | str):
        return value
    if isinstance(value, float):
        return value if value == value and value not in (float("inf"), float("-inf")) else None
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, datetime | date | dtime):
        return value.isoformat()
    if isinstance(value, timedelta):
        return str(value)
    if isinstance(value, bytes | bytearray):
        return f"<binary {len(value):,} bytes>"
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, list | tuple):
        return [to_json(v) for v in value]
    if isinstance(value, dict):
        return {str(k): to_json(v) for k, v in value.items()}
    return str(value)


def result_payload(result: QueryResult) -> dict[str, Any]:
    return {
        "columns": result.columns,
        "column_types": result.column_types,
        "rows": [[to_json(v) for v in row] for row in result.rows],
        "truncated": result.truncated,
        "elapsed_ms": result.elapsed_ms,
    }


def ask(
    question: str,
    dataset_path: Path,
    *,
    client: OpenAI,
    model: str,
    notes: str | None = None,
) -> Iterator[dict[str, Any]]:
    started = time.perf_counter()
    yield {"event": "start", "data": {"model": model}}

    profile = cached_profile(dataset_path, dataset_path.stat().st_mtime)
    events = run_agent(question, dataset_path, profile, client=client, model=model, notes=notes)
    try:
        while True:
            event = next(events)
            yield {"event": event.type, "data": event.data}
    except StopIteration as stop:
        outcome = stop.value

    if outcome.result is not None:
        yield {"event": "result", "data": result_payload(outcome.result)}
        yield {"event": "report_start", "data": {}}
        report = write_report(
            question,
            outcome.assumptions,
            outcome.result,
            client=client,
            model=model,
            usage=outcome.usage,
        )
        yield {
            "event": "report",
            "data": {
                "summary": report.summary,
                "chart": report.chart,
                "chart_source": report.chart_source,
            },
        }

    u = outcome.usage
    yield {
        "event": "done",
        "data": {
            "ok": outcome.result is not None,
            "sql": outcome.sql,
            "assumptions": outcome.assumptions,
            "llm_calls": u.llm_calls,
            "prompt_tokens": u.prompt_tokens,
            "completion_tokens": u.completion_tokens,
            "cost_usd": round(u.cost_usd, 6),
            "elapsed_ms": round((time.perf_counter() - started) * 1000),
        },
    }
