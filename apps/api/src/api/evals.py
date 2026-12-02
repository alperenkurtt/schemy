"""Evaluation: score the agent against hand-written gold SQL by comparing result sets.

A case is a question plus a gold query. The gold query returns only the columns
that *are* the answer; the agent may return extra columns, name them however it
likes and order its columns freely. A case passes when every gold column can be
mapped to a distinct agent column so that the rows match:

- as a multiset (default), or in the same order when `ordered = true`;
- numbers within a small tolerance (rounding differences are fine);
- dates/timestamps compared by their date part, text trimmed and case-sensitive.

Cases live in TOML files (stdlib `tomllib`, so multi-line SQL stays readable):

    [[case]]
    id = "orders-to-germany"
    question = "Almanya'ya kaç sipariş gitti?"
    tags = ["count", "value-match", "tr"]
    ordered = false        # optional, default false
    sql = '''
    SELECT count(*) FROM "Orders" WHERE "ShipCountry" = 'Germany'
    '''
"""

import datetime as dt
import decimal
import itertools
import math
import time
import tomllib
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from openai import OpenAI

from api.agent import AgentResult, run_agent
from api.engine import QueryError, QueryResult, run_query
from api.profile import DatasetProfile

REL_TOL = 1e-3
ABS_TOL = 0.01
MAX_MAPPINGS = 5000  # safety cap on column mappings tried per comparison


@dataclass
class EvalCase:
    id: str
    question: str
    sql: str
    tags: list[str] = field(default_factory=list)
    ordered: bool = False


@dataclass
class Comparison:
    passed: bool
    reason: str  # short explanation, e.g. "row count 5 vs 7"


@dataclass
class CaseResult:
    case: EvalCase
    passed: bool
    reason: str
    sql: str | None
    assumptions: str
    llm_calls: int
    cost_usd: float
    elapsed_s: float
    error: str | None = None


def load_cases(path: str | Path) -> list[EvalCase]:
    with open(path, "rb") as f:
        data = tomllib.load(f)
    cases = [
        EvalCase(
            id=c["id"],
            question=c["question"],
            sql=c["sql"].strip(),
            tags=list(c.get("tags", [])),
            ordered=bool(c.get("ordered", False)),
        )
        for c in data.get("case", [])
    ]
    ids = [c.id for c in cases]
    duplicates = {i for i in ids if ids.count(i) > 1}
    if duplicates:
        raise ValueError(f"Duplicate case ids in {path}: {sorted(duplicates)}")
    return cases


# --- result comparison -------------------------------------------------------


def _norm(value: Any) -> Any:
    """Normalize a cell so equivalent values from different queries compare equal."""
    if value is None:
        return None
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, int | float | decimal.Decimal):
        f = float(value)
        return None if math.isnan(f) else f
    if isinstance(value, dt.datetime):
        if value.time() == dt.time(0):
            return value.date().isoformat()
        return value.isoformat(sep=" ")
    if isinstance(value, dt.date):
        return value.isoformat()
    if isinstance(value, str):
        return value.strip()
    return str(value)


def _cell_equal(a: Any, b: Any) -> bool:
    if isinstance(a, float) and isinstance(b, float):
        return math.isclose(a, b, rel_tol=REL_TOL, abs_tol=ABS_TOL)
    return a == b


def _rows_equal(a: Sequence[Any], b: Sequence[Any]) -> bool:
    return all(_cell_equal(x, y) for x, y in zip(a, b, strict=True))


def _sort_key(row: Sequence[Any]) -> tuple[Any, ...]:
    # Group by type, then value; floats are rounded so near-equal values sort together.
    return tuple(
        (0, 0) if v is None else (1, round(v, 2)) if isinstance(v, float) else (2, str(v))
        for v in row
    )


def _multiset_equal(gold: list[tuple[Any, ...]], pred: list[tuple[Any, ...]]) -> bool:
    gold_sorted = sorted(gold, key=_sort_key)
    pred_sorted = sorted(pred, key=_sort_key)
    if all(_rows_equal(g, p) for g, p in zip(gold_sorted, pred_sorted, strict=True)):
        return True
    # Sorting can split near-equal floats across a rounding boundary: fall back to matching.
    unused = list(pred)
    for g in gold:
        for i, p in enumerate(unused):
            if _rows_equal(g, p):
                del unused[i]
                break
        else:
            return False
    return True


def _column_compatible(gold_col: list[Any], pred_col: list[Any], ordered: bool) -> bool:
    if ordered:
        return all(_cell_equal(g, p) for g, p in zip(gold_col, pred_col, strict=True))
    return _multiset_equal([(v,) for v in gold_col], [(v,) for v in pred_col])


def compare_results(gold: QueryResult, pred: QueryResult, *, ordered: bool = False) -> Comparison:
    """Does `pred` contain the answer in `gold`? See the module docstring for the rules."""
    if gold.truncated or pred.truncated:
        return Comparison(False, "result too large to compare (truncated)")
    if len(gold.rows) != len(pred.rows):
        return Comparison(False, f"row count {len(pred.rows)}, expected {len(gold.rows)}")
    if len(pred.columns) < len(gold.columns):
        return Comparison(
            False, f"{len(pred.columns)} columns, expected at least {len(gold.columns)}"
        )

    gold_rows = [tuple(_norm(v) for v in row) for row in gold.rows]
    pred_rows = [tuple(_norm(v) for v in row) for row in pred.rows]
    gold_cols = list(zip(*gold_rows, strict=True)) or [()] * len(gold.columns)
    pred_cols = list(zip(*pred_rows, strict=True)) or [()] * len(pred.columns)

    # Which agent columns could stand for each gold column, judged column by column.
    candidates = [
        [j for j, pc in enumerate(pred_cols) if _column_compatible(list(gc), list(pc), ordered)]
        for gc in gold_cols
    ]
    for i, cands in enumerate(candidates):
        if not cands:
            return Comparison(False, f"no column matches expected column {gold.columns[i]!r}")

    # Then check that some one-to-one mapping also matches row by row.
    for n, mapping in enumerate(itertools.product(*candidates)):
        if n >= MAX_MAPPINGS:
            return Comparison(False, "too many possible column mappings")
        if len(set(mapping)) != len(mapping):
            continue
        projected = [tuple(row[j] for j in mapping) for row in pred_rows]
        if ordered:
            if all(_rows_equal(g, p) for g, p in zip(gold_rows, projected, strict=True)):
                return Comparison(True, "match")
        elif _multiset_equal(gold_rows, projected):
            return Comparison(True, "match")
    return Comparison(False, "columns match individually but not as rows")


# --- running -----------------------------------------------------------------


def run_case(
    case: EvalCase,
    dataset_path: str | Path,
    profile: DatasetProfile,
    *,
    client: OpenAI,
    model: str,
) -> CaseResult:
    started = time.perf_counter()

    def done(passed: bool, reason: str, agent: AgentResult | None, error: str | None = None):
        return CaseResult(
            case=case,
            passed=passed,
            reason=reason,
            sql=agent.sql if agent else None,
            assumptions=agent.assumptions if agent else "",
            llm_calls=agent.usage.llm_calls if agent else 0,
            cost_usd=agent.usage.cost_usd if agent else 0.0,
            elapsed_s=time.perf_counter() - started,
            error=error,
        )

    try:
        gold = run_query(dataset_path, case.sql)
    except QueryError as e:
        return done(False, "gold SQL failed", None, error=str(e))

    agent: AgentResult | None = None
    try:
        events = run_agent(case.question, dataset_path, profile, client=client, model=model)
        while True:
            next(events)
    except StopIteration as stop:
        agent = stop.value
    except Exception as e:  # network / provider errors: record and move on
        return done(False, "agent crashed", None, error=f"{type(e).__name__}: {e}")

    if agent is None or agent.result is None:
        return done(False, "no answer", agent, error=agent.assumptions if agent else None)
    comparison = compare_results(gold, agent.result, ordered=case.ordered)
    return done(comparison.passed, comparison.reason, agent)
