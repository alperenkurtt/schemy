"""Chart specs: validate what the LLM proposes, and fall back to simple rules.

A chart spec is a small dict the frontend can render directly:
    {"type": "bar" | "line" | "number" | "table", "x": str | None, "y": [str], "title": str}
"""

from typing import Any

from api.engine import QueryResult

CHART_TYPES = ("bar", "line", "number", "table")
MAX_BAR_ROWS = 30
NUMERIC = ("TINYINT", "SMALLINT", "INTEGER", "BIGINT", "HUGEINT", "FLOAT", "DOUBLE", "DECIMAL")
UNSIGNED = ("UTINYINT", "USMALLINT", "UINTEGER", "UBIGINT", "UHUGEINT")
TEMPORAL = ("DATE", "TIMESTAMP")


def is_numeric(column_type: str) -> bool:
    return column_type.startswith(NUMERIC + UNSIGNED)


def is_temporal(column_type: str) -> bool:
    return column_type.startswith(TEMPORAL)


def table_spec(title: str = "") -> dict[str, Any]:
    return {"type": "table", "x": None, "y": [], "title": title}


def rule_based_chart(result: QueryResult, title: str = "") -> dict[str, Any]:
    """Pick a chart from column types alone (no LLM)."""
    types = dict(zip(result.columns, result.column_types, strict=True))
    numeric = [c for c in result.columns if is_numeric(types[c])]
    temporal = [c for c in result.columns if is_temporal(types[c])]
    labels = [c for c in result.columns if c not in numeric and c not in temporal]
    rows = len(result.rows)

    if rows == 1 and len(result.columns) == 1 and numeric:
        return {"type": "number", "x": None, "y": numeric, "title": title}
    if temporal and numeric and rows > 1:
        return {"type": "line", "x": temporal[0], "y": numeric[:3], "title": title}
    if labels and numeric and 1 < rows <= MAX_BAR_ROWS:
        return {"type": "bar", "x": labels[0], "y": numeric[:3], "title": title}
    return table_spec(title)


def validate_chart(spec: Any, result: QueryResult) -> dict[str, Any] | None:
    """Return a cleaned spec if it fits the result, else None."""
    if not isinstance(spec, dict) or spec.get("type") not in CHART_TYPES:
        return None
    types = dict(zip(result.columns, result.column_types, strict=True))
    kind = spec["type"]
    title = str(spec.get("title") or "")[:120]
    x = spec.get("x")
    y = spec.get("y") or []
    if isinstance(y, str):
        y = [y]
    if not isinstance(y, list) or not all(isinstance(c, str) for c in y):
        return None
    rows = len(result.rows)

    if kind == "table":
        return table_spec(title)
    if not y or any(c not in types or not is_numeric(types[c]) for c in y):
        return None
    if kind == "number":
        return {"type": "number", "x": None, "y": y[:1], "title": title} if rows == 1 else None
    if x not in types or x in y or rows < 2:
        return None
    if kind == "bar" and rows > MAX_BAR_ROWS:
        return None
    return {"type": kind, "x": x, "y": y[:3], "title": title}
