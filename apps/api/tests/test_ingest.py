import sqlite3
from pathlib import Path

import duckdb
import pandas as pd
import pytest

from api import ingest
from api.ingest import IngestError, SourceFile, build_dataset, clean_name, unique_names


def write(tmp_path: Path, name: str, content: bytes | str, encoding: str = "utf-8") -> SourceFile:
    path = tmp_path / name
    path.write_bytes(content.encode(encoding) if isinstance(content, str) else content)
    return SourceFile(name, path)


def tables_of(path: Path) -> dict[str, list[tuple[str, str]]]:
    con = duckdb.connect(str(path), read_only=True)
    try:
        names = [r[0] for r in con.execute("SHOW TABLES").fetchall()]
        return {n: [(r[0], r[1]) for r in con.execute(f'DESCRIBE "{n}"').fetchall()] for n in names}
    finally:
        con.close()


def rows_of(path: Path, sql: str) -> list[tuple]:
    con = duckdb.connect(str(path), read_only=True)
    try:
        return con.execute(sql).fetchall()
    finally:
        con.close()


def test_clean_and_unique_names() -> None:
    assert clean_name("  Müşteri\n Adı ", "x") == "Müşteri Adı"
    assert clean_name("", "column_3") == "column_3"
    assert clean_name("Unnamed: 2", "column_3") == "column_3"
    assert clean_name(None, "column_1") == "column_1"
    assert len(clean_name("a" * 200, "x")) == ingest.MAX_NAME_CHARS
    assert unique_names(["id", "ID", "name", "id"]) == ["id", "ID_2", "name", "id_3"]


def test_csv_keeps_types_and_names(tmp_path: Path) -> None:
    src = write(
        tmp_path,
        "sales 2024.csv",
        "Ülke,Tutar,Tarih\nTürkiye,10.5,2024-01-02\nAlmanya,7,2024-02-03\n",
    )
    target = tmp_path / "out.duckdb"
    assert build_dataset([src], target) == ["sales 2024"]
    cols = dict(tables_of(target)["sales 2024"])
    assert cols == {"Ülke": "VARCHAR", "Tutar": "DOUBLE", "Tarih": "DATE"}


def test_turkish_excel_csv_semicolon_cp1254_decimal_comma(tmp_path: Path) -> None:
    content = "Şehir;Satış\nİstanbul;1,5\nÇorum;2,25\n"
    src = write(tmp_path, "satislar.csv", content, encoding="cp1254")
    target = tmp_path / "out.duckdb"
    build_dataset([src], target)
    assert rows_of(target, 'SELECT "Şehir", "Satış" FROM satislar ORDER BY 1') == [
        ("Çorum", 2.25),
        ("İstanbul", 1.5),
    ]


def test_windows_line_endings_survive_re_encoding(tmp_path: Path) -> None:
    # Regression: re-encoding cp1254 in text mode on Windows produced CR CR LF line ends.
    content = "Şehir;Tutar\r\nÇorum;1,5\r\nİzmir;2\r\n"
    src = write(tmp_path, "s.csv", content, encoding="cp1254")
    target = tmp_path / "out.duckdb"
    build_dataset([src], target)
    assert rows_of(target, 'SELECT count(*), sum("Tutar") FROM s') == [(2, 3.5)]


def test_unreadable_csv_error_hides_server_paths(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # DuckDB reads almost any text, so force a read error: its message would name the file path.
    src = write(tmp_path, "weird.csv", "a,b\n1,2\n")
    monkeypatch.setattr(ingest, "_to_utf8", lambda path, work_dir: tmp_path / "missing.csv")
    with pytest.raises(IngestError) as info:
        build_dataset([src], tmp_path / "o.duckdb")
    assert "weird.csv" in str(info.value)
    assert str(tmp_path) not in str(info.value) and "Temp" not in str(info.value)


def test_utf8_bom_and_tsv(tmp_path: Path) -> None:
    src = write(tmp_path, "data.tsv", "\ufeffname\tcount\na\t1\nb\t2\n")
    target = tmp_path / "out.duckdb"
    build_dataset([src], target)
    assert dict(tables_of(target)["data"]) == {"name": "VARCHAR", "count": "BIGINT"}


def test_blank_and_duplicate_csv_headers(tmp_path: Path) -> None:
    src = write(tmp_path, "d.csv", "id,,id\n1,x,2\n")
    target = tmp_path / "out.duckdb"
    build_dataset([src], target)
    names = [c for c, _ in tables_of(target)["d"]]
    assert len(names) == 3 and len({n.lower() for n in names}) == 3
    assert names[0] == "id"


def test_excel_sheets_become_tables(tmp_path: Path) -> None:
    path = tmp_path / "book.xlsx"
    with pd.ExcelWriter(path) as writer:
        pd.DataFrame({"Ürün": ["A", "B"], "Fiyat": [1.5, 2]}).to_excel(
            writer, sheet_name="Ürünler", index=False
        )
        pd.DataFrame({"x": [1, "two", None]}).to_excel(writer, sheet_name="Karışık", index=False)
        pd.DataFrame().to_excel(writer, sheet_name="Boş", index=False)
    target = tmp_path / "out.duckdb"
    assert build_dataset([SourceFile("book.xlsx", path)], target) == ["Ürünler", "Karışık"]
    assert dict(tables_of(target)["Ürünler"]) == {"Ürün": "VARCHAR", "Fiyat": "DOUBLE"}
    # A column mixing numbers and text becomes text instead of failing; empty rows are dropped.
    assert rows_of(target, 'SELECT x FROM "Karışık" ORDER BY x') == [("1",), ("two",)]


def test_single_sheet_excel_uses_file_name(tmp_path: Path) -> None:
    path = tmp_path / "budget.xlsx"
    pd.DataFrame({"a": [1]}).to_excel(path, sheet_name="Sheet1", index=False)
    assert build_dataset([SourceFile("budget.xlsx", path)], tmp_path / "o.duckdb") == ["budget"]


def test_parquet(tmp_path: Path) -> None:
    path = tmp_path / "events.parquet"
    con = duckdb.connect()
    con.execute(f"COPY (SELECT 1 AS id, 'a' AS kind) TO '{path.as_posix()}' (FORMAT parquet)")
    con.close()
    target = tmp_path / "out.duckdb"
    assert build_dataset([SourceFile("events.parquet", path)], target) == ["events"]
    assert rows_of(target, "SELECT * FROM events") == [(1, "a")]


def test_sqlite_dates_become_timestamps(tmp_path: Path) -> None:
    path = tmp_path / "shop.db"
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE orders (id INTEGER, placed DATETIME)")
    db.execute("INSERT INTO orders VALUES (1, '2024-05-01 10:00:00')")
    db.commit()
    db.close()
    target = tmp_path / "out.duckdb"
    assert build_dataset([SourceFile("shop.db", path)], target) == ["orders"]
    assert dict(tables_of(target)["orders"])["placed"] == "TIMESTAMP"


def test_same_file_name_twice_gets_unique_tables(tmp_path: Path) -> None:
    a = write(tmp_path, "a.csv", "x\n1\n")
    b = SourceFile("A.csv", write(tmp_path, "b.csv", "y\n2\n").path)
    assert build_dataset([a, b], tmp_path / "o.duckdb") == ["a", "A_2"]


@pytest.mark.parametrize(
    ("content", "message"),
    [
        (b"\xd0\xcf\x11\xe0rest", "xlsx"),
        (b"\x00\x01\x02binary", "Unrecognised"),
        (b"   ", "empty"),
        (b"PK\x03\x04not really a zip", "Excel"),
    ],
)
def test_bad_files_are_rejected_and_leave_nothing(
    tmp_path: Path, content: bytes, message: str
) -> None:
    src = write(tmp_path, "upload.bin", content)
    target = tmp_path / "out" / "x.duckdb"
    with pytest.raises(IngestError, match=message):
        build_dataset([src], target)
    assert list(target.parent.iterdir()) == []


def test_limits(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(IngestError, match="No files"):
        build_dataset([], tmp_path / "o.duckdb")
    monkeypatch.setattr(ingest, "MAX_FILE_BYTES", 10)
    with pytest.raises(IngestError, match="larger than"):
        build_dataset([write(tmp_path, "big.csv", "a\n" + "1\n" * 20)], tmp_path / "o.duckdb")
