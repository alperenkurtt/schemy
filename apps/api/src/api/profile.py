"""Dataset profile: what the agent knows about a dataset before writing SQL.

Everything here is computed from the data itself, so the agent works on any
dataset without dataset-specific rules in the prompt.
"""

from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from api.engine import open_dataset

LOW_CARDINALITY = 25  # text columns with at most this many distinct values list them all
SAMPLE_ROWS = 3
MAX_VALUE_CHARS = 60

NUMERIC_TYPES = (
    "TINYINT",
    "SMALLINT",
    "INTEGER",
    "BIGINT",
    "HUGEINT",
    "FLOAT",
    "DOUBLE",
    "DECIMAL",
)
TEMPORAL_TYPES = ("DATE", "TIMESTAMP")


@dataclass
class ColumnProfile:
    name: str
    type: str
    null_ratio: float
    distinct: int
    values: list[str] | None = None  # every distinct value, for low-cardinality text columns
    min: Any = None
    max: Any = None


@dataclass
class TableProfile:
    name: str
    row_count: int
    columns: list[ColumnProfile]
    sample_rows: list[tuple[Any, ...]] = field(default_factory=list)


@dataclass
class DatasetProfile:
    tables: list[TableProfile]


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def build_profile(path: str | Path) -> DatasetProfile:
    con = open_dataset(path)
    try:
        tables: list[TableProfile] = []
        names = [
            r[0]
            for r in con.execute(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'main' ORDER BY table_name"
            ).fetchall()
        ]
        for table in names:
            t = _q(table)
            row_count = con.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
            columns: list[ColumnProfile] = []
            for col_name, col_type in con.execute(
                "SELECT column_name, data_type FROM information_schema.columns "
                "WHERE table_schema = 'main' AND table_name = ? ORDER BY ordinal_position",
                [table],
            ).fetchall():
                c = _q(col_name)
                nulls, distinct = con.execute(
                    f"SELECT count(*) FILTER (WHERE {c} IS NULL), count(DISTINCT {c}) FROM {t}"
                ).fetchone()
                col = ColumnProfile(
                    name=col_name,
                    type=col_type,
                    null_ratio=round(nulls / row_count, 3) if row_count else 0.0,
                    distinct=distinct,
                )
                if col_type.startswith(NUMERIC_TYPES) or col_type.startswith(TEMPORAL_TYPES):
                    col.min, col.max = con.execute(f"SELECT min({c}), max({c}) FROM {t}").fetchone()
                elif col_type == "VARCHAR" and 0 < distinct <= LOW_CARDINALITY:
                    col.values = [
                        r[0]
                        for r in con.execute(
                            f"SELECT DISTINCT {c} FROM {t} "
                            f"WHERE {c} IS NOT NULL ORDER BY 1 LIMIT ?",
                            [LOW_CARDINALITY + 1],
                        ).fetchall()
                    ]
                columns.append(col)
            sample = con.execute(f"SELECT * FROM {t} LIMIT {SAMPLE_ROWS}").fetchall()
            tables.append(TableProfile(table, row_count, columns, sample))
        return DatasetProfile(tables)
    finally:
        con.close()


def _short(value: Any) -> str:
    if isinstance(value, bytes | bytearray):
        return f"<binary {len(value):,} bytes>"
    if isinstance(value, datetime) and value.time() == datetime.min.time():
        value = value.date()
    text = str(value).replace("\n", " ")
    return text if len(text) <= MAX_VALUE_CHARS else text[: MAX_VALUE_CHARS - 1] + "…"


def profile_to_text(profile: DatasetProfile) -> str:
    """Compact, prompt-friendly description of the dataset."""
    lines: list[str] = []
    for table in profile.tables:
        lines.append(f"TABLE {_q(table.name)} ({table.row_count:,} rows)")
        for col in table.columns:
            parts = [f"  - {_q(col.name)} {col.type}"]
            if col.null_ratio:
                parts.append(
                    "nulls <1%" if col.null_ratio < 0.01 else f"nulls {col.null_ratio:.0%}"
                )
            if col.min is not None:
                parts.append(f"range {_short(col.min)} .. {_short(col.max)}")
            if col.values is not None:
                parts.append("values: " + ", ".join(repr(_short(v)) for v in col.values))
            elif col.type == "VARCHAR":
                parts.append(f"{col.distinct:,} distinct")
            lines.append(" | ".join(parts))
        if table.sample_rows:
            lines.append("  sample rows:")
            for row in table.sample_rows:
                lines.append("    (" + ", ".join(_short(v) for v in row) + ")")
        lines.append("")
    return "\n".join(lines).rstrip()
