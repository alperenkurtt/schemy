"""Sandboxed, read-only SQL execution on a single dataset's DuckDB file.

Two independent layers of protection:
1. `validate_sql` accepts exactly one SELECT statement (CTEs included).
2. The DuckDB connection itself is read-only, has file system / network /
   extension access disabled, and its configuration is locked so a query
   cannot turn those settings back on.
"""

import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import duckdb

DEFAULT_TIMEOUT_S = 10.0
DEFAULT_MAX_ROWS = 1000
MEMORY_LIMIT = "256MB"
THREADS = 2

SANDBOX_CONFIG = {
    "enable_external_access": False,
    "autoinstall_known_extensions": False,
    "autoload_known_extensions": False,
    "memory_limit": MEMORY_LIMIT,
    "threads": THREADS,
    "lock_configuration": True,  # must come last: freezes everything above
}


class QueryError(Exception):
    """A query was rejected or failed. The message is safe to show to the user and the LLM."""


@dataclass
class QueryResult:
    columns: list[str]
    column_types: list[str]
    rows: list[tuple[Any, ...]]
    truncated: bool  # True if the query returned more than max_rows rows
    elapsed_ms: int


def validate_sql(sql: str) -> str:
    """Return the single SELECT statement in `sql`, or raise QueryError."""
    try:
        statements = duckdb.extract_statements(sql)
    except duckdb.Error as e:
        raise QueryError(f"Syntax error: {e}") from None

    if not statements:
        raise QueryError("The query is empty.")
    if len(statements) > 1:
        raise QueryError("Only one statement per query is allowed.")

    statement = statements[0]
    if statement.type != duckdb.StatementType.SELECT:
        raise QueryError(f"Only SELECT queries are allowed (got {statement.type.name}).")
    return statement.query


def open_dataset(path: str | Path) -> duckdb.DuckDBPyConnection:
    """Open a dataset's DuckDB file in sandboxed, read-only mode."""
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(path)
    return duckdb.connect(str(path), read_only=True, config=SANDBOX_CONFIG)


def run_query(
    path: str | Path,
    sql: str,
    *,
    timeout_s: float = DEFAULT_TIMEOUT_S,
    max_rows: int = DEFAULT_MAX_ROWS,
) -> QueryResult:
    """Validate and run `sql` against the dataset at `path`."""
    query = validate_sql(sql)

    con = open_dataset(path)
    # DuckDB has no statement timeout, so a timer interrupts the query from another thread.
    timer = threading.Timer(timeout_s, con.interrupt)
    started = time.perf_counter()
    timer.start()
    try:
        cursor = con.execute(query)
        rows = cursor.fetchmany(max_rows + 1)
        description = cursor.description or []
    except duckdb.InterruptException:
        raise QueryError(f"Query timed out after {timeout_s:g} seconds.") from None
    except duckdb.OutOfMemoryException:
        raise QueryError(f"Query exceeded the {MEMORY_LIMIT} memory limit.") from None
    except duckdb.Error as e:
        raise QueryError(str(e)) from None
    finally:
        timer.cancel()
        con.close()

    return QueryResult(
        columns=[col[0] for col in description],
        column_types=[str(col[1]) for col in description],
        rows=rows[:max_rows],
        truncated=len(rows) > max_rows,
        elapsed_ms=round((time.perf_counter() - started) * 1000),
    )
