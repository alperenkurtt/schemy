import sqlite3
from pathlib import Path

import duckdb
import pytest

from api.engine import QueryError, run_query, validate_sql
from api.ingest import sqlite_to_duckdb


@pytest.fixture
def db(tmp_path: Path) -> Path:
    path = tmp_path / "test.duckdb"
    con = duckdb.connect(str(path))
    con.execute("CREATE TABLE products (id INTEGER, name VARCHAR, price DOUBLE)")
    con.execute("INSERT INTO products VALUES (1, 'Tea', 4.5), (2, 'Coffee', 7.0), (3, 'Milk', 2.0)")
    con.close()
    return path


# --- Normal queries -------------------------------------------------------


def test_select_returns_rows_and_columns(db: Path) -> None:
    result = run_query(db, "SELECT name, price FROM products ORDER BY price DESC")
    assert result.columns == ["name", "price"]
    assert result.column_types == ["VARCHAR", "DOUBLE"]
    assert result.rows == [("Coffee", 7.0), ("Tea", 4.5), ("Milk", 2.0)]
    assert result.truncated is False


def test_cte_is_allowed(db: Path) -> None:
    result = run_query(
        db, "WITH cheap AS (SELECT * FROM products WHERE price < 5) SELECT count(*) FROM cheap"
    )
    assert result.rows == [(2,)]


def test_trailing_semicolon_and_comments_are_fine(db: Path) -> None:
    result = run_query(db, "-- top product\nSELECT name FROM products WHERE id = 1;")
    assert result.rows == [("Tea",)]


def test_row_limit_truncates(db: Path) -> None:
    result = run_query(db, "SELECT * FROM range(50)", max_rows=10)
    assert len(result.rows) == 10
    assert result.truncated is True


# --- Rejected by the validator ---------------------------------------------


@pytest.mark.parametrize(
    "sql",
    [
        "DROP TABLE products",
        "DELETE FROM products",
        "UPDATE products SET price = 0",
        "INSERT INTO products VALUES (4, 'x', 1)",
        "CREATE TABLE x AS SELECT 1",
        "ATTACH 'other.duckdb'",
        "COPY products TO 'out.csv'",
        "INSTALL httpfs",
        "LOAD httpfs",
        "SET enable_external_access = true",
        "PRAGMA database_list",
        "EXPLAIN SELECT 1",
    ],
)
def test_non_select_statements_are_rejected(db: Path, sql: str) -> None:
    with pytest.raises(QueryError, match="Only SELECT"):
        run_query(db, sql)


def test_multiple_statements_are_rejected(db: Path) -> None:
    with pytest.raises(QueryError, match="one statement"):
        run_query(db, "SELECT 1; DROP TABLE products")


@pytest.mark.parametrize("sql", ["", "   ", "-- just a comment"])
def test_empty_query_is_rejected(sql: str) -> None:
    with pytest.raises(QueryError, match="empty"):
        validate_sql(sql)


def test_syntax_error_is_reported(db: Path) -> None:
    with pytest.raises(QueryError):
        run_query(db, "SELEC name FROM products")


# --- Blocked by the DuckDB sandbox (valid SELECTs that touch the outside) ---


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM read_csv('/etc/passwd')",
        "SELECT * FROM read_text('C:/Windows/win.ini')",
        "SELECT * FROM glob('*')",
        "SELECT * FROM read_parquet('https://example.com/x.parquet')",
    ],
)
def test_file_and_network_access_is_blocked(db: Path, sql: str) -> None:
    with pytest.raises(QueryError, match="(?i)permission|access"):
        run_query(db, sql)


def test_dataset_file_is_not_modified(db: Path) -> None:
    before = db.read_bytes()
    for sql in ["DROP TABLE products", "SELECT * FROM products"]:
        try:
            run_query(db, sql)
        except QueryError:
            pass
    assert db.read_bytes() == before


# --- Resource limits --------------------------------------------------------


def test_slow_query_times_out(db: Path) -> None:
    with pytest.raises(QueryError, match="timed out"):
        run_query(db, "SELECT count(*) FROM range(10_000_000_000_000)", timeout_s=0.5)


def test_missing_dataset_raises(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        run_query(tmp_path / "nope.duckdb", "SELECT 1")


# --- SQLite ingestion --------------------------------------------------------


def test_sqlite_to_duckdb_copies_tables_and_parses_dates(tmp_path: Path) -> None:
    source = tmp_path / "shop.sqlite"
    con = sqlite3.connect(source)
    con.execute('CREATE TABLE "Order Items" (id INTEGER, qty INTEGER, created DATETIME)')
    con.execute("INSERT INTO \"Order Items\" VALUES (1, 3, '2023-05-01 10:00:00')")
    con.commit()
    con.close()

    target = tmp_path / "shop.duckdb"
    assert sqlite_to_duckdb(source, target) == ["Order Items"]

    result = run_query(target, 'SELECT qty, created FROM "Order Items"')
    assert result.rows[0][0] == 3
    assert result.column_types == ["BIGINT", "TIMESTAMP"]
