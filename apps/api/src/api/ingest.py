"""Convert source files into a dataset's DuckDB file.

Stage 1 only needs SQLite (for the sample datasets). CSV, Excel and Parquet,
column-name cleaning and validation are added in stage 2.
"""

import sqlite3
from pathlib import Path

import duckdb
import pandas as pd


def sqlite_to_duckdb(source: str | Path, target: str | Path) -> list[str]:
    """Copy every table of a SQLite file into a new DuckDB file. Returns the table names."""
    source, target = Path(source), Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)

    # Build into a temp file and rename at the end, so a failed build never
    # leaves a half-written dataset behind.
    tmp = target.with_suffix(".tmp.duckdb")
    tmp.unlink(missing_ok=True)

    src = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
    dst = duckdb.connect(str(tmp))
    tables: list[str] = []
    try:
        names = [
            row[0]
            for row in src.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            )
        ]
        for name in names:
            df = pd.read_sql_query(f'SELECT * FROM "{name}"', src)
            dst.register("_frame", df)
            columns = ", ".join(
                _select_expr(col, declared) for col, declared in _declared_types(src, name).items()
            )
            dst.execute(f'CREATE TABLE "{name}" AS SELECT {columns} FROM _frame')
            dst.unregister("_frame")
            tables.append(name)
    finally:
        src.close()
        dst.close()

    tmp.replace(target)
    return tables


def _declared_types(src: sqlite3.Connection, table: str) -> dict[str, str]:
    """Column name -> declared SQLite type (e.g. 'DATETIME'), in column order."""
    return {row[1]: (row[2] or "").upper() for row in src.execute(f'PRAGMA table_info("{table}")')}


def _select_expr(column: str, declared: str) -> str:
    """SQLite stores dates as text; turn columns declared as DATE/DATETIME into real dates."""
    quoted = '"' + column.replace('"', '""') + '"'
    if "DATE" in declared or "TIME" in declared:
        target = "DATE" if declared == "DATE" else "TIMESTAMP"
        return f"TRY_CAST({quoted} AS {target}) AS {quoted}"
    return quoted
