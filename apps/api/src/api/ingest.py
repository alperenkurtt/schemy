"""Convert source files into a dataset's DuckDB file.

Supported: CSV/TSV, Excel (.xlsx), Parquet and SQLite. Every file becomes one
or more tables (one per Excel sheet, one per SQLite table) in a single DuckDB
file. The file type is detected from the file's first bytes, not its name.

Column and table names are kept close to the original (Turkish letters, spaces
and capitals stay, since the agent always quotes identifiers); only names that
would break or confuse queries are fixed: empty, duplicated (DuckDB compares
names case-insensitively), multi-line or very long names.
"""

import re
import sqlite3
import tempfile
from dataclasses import dataclass
from pathlib import Path

import duckdb
import pandas as pd

MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_DATASET_BYTES = 50 * 1024 * 1024
MAX_FILES = 10
MAX_TABLES = 30
MAX_COLUMNS = 500
MAX_NAME_CHARS = 64

# The conversion itself runs with a memory cap too (the free server has 512 MB).
INGEST_CONFIG = {"memory_limit": "256MB", "threads": 2}

SQLITE_MAGIC = b"SQLite format 3\x00"
ZIP_MAGIC = b"PK\x03\x04"  # .xlsx is a zip file
OLE_MAGIC = b"\xd0\xcf\x11\xe0"  # legacy .xls
PARQUET_MAGIC = b"PAR1"


class IngestError(Exception):
    """A file could not be imported. The message is safe to show to the user."""


@dataclass
class SourceFile:
    name: str  # original file name, used for the table name
    path: Path


# --- names -------------------------------------------------------------------


def clean_name(raw: object, fallback: str) -> str:
    """Make one table/column name safe while keeping it recognisable."""
    name = re.sub(r"\s+", " ", str(raw if raw is not None else "")).strip()
    name = name.replace("\x00", "")
    if not name or re.fullmatch(r"Unnamed: \d+(_level_\d+)?", name) or name.lower() == "nan":
        name = fallback
    return name[:MAX_NAME_CHARS].strip() or fallback


def unique_names(names: list[str]) -> list[str]:
    """Add _2, _3, ... to repeats (case-insensitive, like DuckDB)."""
    seen: set[str] = set()
    out = []
    for name in names:
        candidate, n = name, 1
        while candidate.lower() in seen:
            n += 1
            suffix = f"_{n}"
            candidate = name[: MAX_NAME_CHARS - len(suffix)] + suffix
        seen.add(candidate.lower())
        out.append(candidate)
    return out


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


# --- detection ---------------------------------------------------------------


def detect_kind(path: Path) -> str:
    """'sqlite' | 'excel' | 'parquet' | 'csv', from the file's content."""
    with open(path, "rb") as f:
        head = f.read(65536)
    if head.startswith(SQLITE_MAGIC):
        return "sqlite"
    if head.startswith(PARQUET_MAGIC):
        return "parquet"
    if head.startswith(OLE_MAGIC):
        raise IngestError("Old .xls files are not supported. Save the file as .xlsx and try again.")
    if head.startswith(ZIP_MAGIC):
        return "excel"
    if not head.strip():
        raise IngestError("The file is empty.")
    if b"\x00" in head:
        raise IngestError("Unrecognised file type. Use CSV, TSV, Excel (.xlsx), Parquet or SQLite.")
    return "csv"


# --- loaders -----------------------------------------------------------------


class _Builder:
    """Collects tables into one DuckDB connection, keeping table names unique."""

    def __init__(self, con: duckdb.DuckDBPyConnection) -> None:
        self.con = con
        self.tables: list[str] = []

    def table_name(self, raw: str) -> str:
        name = unique_names([*self.tables, clean_name(raw, f"table_{len(self.tables) + 1}")])[-1]
        if len(self.tables) >= MAX_TABLES:
            raise IngestError(f"A dataset can have at most {MAX_TABLES} tables.")
        self.tables.append(name)
        return name

    def fix_columns(self, table: str) -> None:
        """Rename columns whose names need cleaning; reject absurdly wide tables."""
        current = [r[0] for r in self.con.execute(f"DESCRIBE {_q(table)}").fetchall()]
        if len(current) > MAX_COLUMNS:
            raise IngestError(f"Table {table!r} has {len(current)} columns (max {MAX_COLUMNS}).")
        cleaned = unique_names([clean_name(c, f"column_{i + 1}") for i, c in enumerate(current)])
        for old, new in zip(current, cleaned, strict=True):
            if old != new:
                self.con.execute(f"ALTER TABLE {_q(table)} RENAME COLUMN {_q(old)} TO {_q(new)}")


def _to_utf8(path: Path, work_dir: Path) -> Path:
    """DuckDB reads UTF-8; re-encode Windows-1254 (Turkish Excel) files and drop a BOM."""
    data = path.read_bytes()
    try:
        text = data.decode("utf-8-sig")
        if not data.startswith(b"\xef\xbb\xbf"):
            return path
    except UnicodeDecodeError:
        text = data.decode("cp1254", errors="replace")
    out = work_dir / (path.name + ".utf8.csv")
    # Bytes, not write_text: text mode on Windows would turn CRLF line ends into CR CR LF.
    out.write_bytes(text.encode("utf-8"))
    return out


def _load_csv(b: _Builder, src: SourceFile, work_dir: Path) -> None:
    path = _to_utf8(src.path, work_dir)
    try:
        sniff = b.con.execute("SELECT Delimiter FROM sniff_csv(?)", [str(path)]).fetchone()
        delimiter = sniff[0] if sniff else ","
        options = "header = true, sample_size = -1"
        # Semicolon CSVs come from locales that write decimals with a comma (1,5).
        if delimiter == ";":
            options += ", decimal_separator = ','"
        table = b.table_name(Path(src.name).stem)
        b.con.execute(
            f"CREATE TABLE {_q(table)} AS SELECT * FROM read_csv(?, {options})", [str(path)]
        )
    except duckdb.Error:
        # DuckDB's message names our temp file; keep server paths out of user-facing errors.
        raise IngestError(
            f"Could not read {src.name} as CSV. Check that it is a comma-, semicolon- "
            "or tab-separated text file with a header row."
        ) from None
    b.fix_columns(table)


def _load_parquet(b: _Builder, src: SourceFile) -> None:
    table = b.table_name(Path(src.name).stem)
    try:
        b.con.execute(f"CREATE TABLE {_q(table)} AS SELECT * FROM read_parquet(?)", [str(src.path)])
    except duckdb.Error:
        raise IngestError(f"Could not read {src.name} as a Parquet file.") from None
    b.fix_columns(table)


def _excel_frame(df: pd.DataFrame) -> pd.DataFrame:
    df = df.dropna(how="all").dropna(axis=1, how="all")
    df.columns = [str(c) for c in df.columns]
    for col in df.columns:
        if df[col].dtype == object:
            values = df[col].dropna()
            # Mixed cells (numbers and text in one column) become text.
            if not values.map(lambda v: isinstance(v, str)).all():
                df[col] = df[col].map(lambda v: None if pd.isna(v) else str(v))
    return df


def _load_excel(b: _Builder, src: SourceFile) -> None:
    try:
        sheets = pd.read_excel(src.path, sheet_name=None, engine="openpyxl")
    except Exception as e:  # openpyxl raises many different types for broken files
        raise IngestError(f"Could not read {src.name} as Excel: {_short(e)}") from None
    sheets = {name: _excel_frame(df) for name, df in sheets.items()}
    sheets = {name: df for name, df in sheets.items() if len(df.columns)}
    if not sheets:
        raise IngestError(f"{src.name} has no data.")
    stem = Path(src.name).stem
    for sheet, df in sheets.items():
        table = b.table_name(stem if len(sheets) == 1 else str(sheet))
        b.con.register("_frame", df)
        try:
            b.con.execute(f"CREATE TABLE {_q(table)} AS SELECT * FROM _frame")
        finally:
            b.con.unregister("_frame")
        b.fix_columns(table)


def _load_sqlite(b: _Builder, src: SourceFile) -> None:
    try:
        db = sqlite3.connect(f"file:{src.path}?mode=ro", uri=True)
    except sqlite3.Error as e:
        raise IngestError(f"Could not open {src.name}: {e}") from None
    try:
        names = [
            row[0]
            for row in db.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            )
        ]
        for name in names:
            df = pd.read_sql_query(f"SELECT * FROM {_q(name)}", db)
            table = b.table_name(name)
            b.con.register("_frame", df)
            try:
                columns = ", ".join(
                    _select_expr(col, declared)
                    for col, declared in _declared_types(db, name).items()
                )
                b.con.execute(f"CREATE TABLE {_q(table)} AS SELECT {columns} FROM _frame")
            finally:
                b.con.unregister("_frame")
            b.fix_columns(table)
    except sqlite3.DatabaseError as e:
        raise IngestError(f"Could not read {src.name}: {e}") from None
    finally:
        db.close()


def _declared_types(src: sqlite3.Connection, table: str) -> dict[str, str]:
    """Column name -> declared SQLite type (e.g. 'DATETIME'), in column order."""
    rows = src.execute(f"PRAGMA table_info({_q(table)})")
    return {row[1]: (row[2] or "").upper() for row in rows}


def _select_expr(column: str, declared: str) -> str:
    """SQLite stores dates as text; turn columns declared as DATE/DATETIME into real dates."""
    quoted = _q(column)
    if "DATE" in declared or "TIME" in declared:
        target = "DATE" if declared == "DATE" else "TIMESTAMP"
        return f"TRY_CAST({quoted} AS {target}) AS {quoted}"
    return quoted


def _short(e: Exception) -> str:
    return str(e).strip().splitlines()[0][:200] if str(e).strip() else type(e).__name__


# --- entry points ------------------------------------------------------------


def check_limits(files: list[SourceFile]) -> None:
    if not files:
        raise IngestError("No files were uploaded.")
    if len(files) > MAX_FILES:
        raise IngestError(f"Upload at most {MAX_FILES} files at once.")
    total = 0
    for f in files:
        size = f.path.stat().st_size
        if size > MAX_FILE_BYTES:
            raise IngestError(f"{f.name} is larger than {MAX_FILE_BYTES // 1024 // 1024} MB.")
        total += size
    if total > MAX_DATASET_BYTES:
        raise IngestError(f"A dataset can be at most {MAX_DATASET_BYTES // 1024 // 1024} MB.")


def build_dataset(
    files: list[SourceFile], target: str | Path, *, enforce_limits: bool = True
) -> list[str]:
    """Import every file into a new DuckDB file at `target`. Returns the table names."""
    target = Path(target)
    if enforce_limits:
        check_limits(files)
    target.parent.mkdir(parents=True, exist_ok=True)

    # Build into a temp file and rename at the end, so a failed build never
    # leaves a half-written dataset behind.
    tmp = target.with_suffix(".tmp.duckdb")
    tmp.unlink(missing_ok=True)
    con = duckdb.connect(str(tmp), config=INGEST_CONFIG)
    builder = _Builder(con)
    try:
        with tempfile.TemporaryDirectory(prefix="schemy-ingest-") as work_dir:
            for f in files:
                kind = detect_kind(f.path)
                if kind == "csv":
                    _load_csv(builder, f, Path(work_dir))
                elif kind == "parquet":
                    _load_parquet(builder, f)
                elif kind == "excel":
                    _load_excel(builder, f)
                else:
                    _load_sqlite(builder, f)
        if not builder.tables:
            raise IngestError("No tables were found in the uploaded files.")
    except BaseException as e:
        con.close()
        for leftover in tmp.parent.glob(f"{tmp.name}*"):
            leftover.unlink(missing_ok=True)
        if isinstance(e, duckdb.OutOfMemoryException):
            raise IngestError("The files are too large to convert on this server.") from None
        raise
    con.close()
    tmp.replace(target)
    return builder.tables


def sqlite_to_duckdb(source: str | Path, target: str | Path) -> list[str]:
    """Copy every table of a SQLite file into a new DuckDB file (used for the samples)."""
    source = Path(source)
    return build_dataset([SourceFile(source.name, source)], target, enforce_limits=False)
