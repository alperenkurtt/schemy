"""Build the sample datasets' DuckDB files from data/samples/.

- data/samples/<name>.sqlite  -> data/datasets/<name>.duckdb
- data/samples/<name>/        -> data/datasets/<name>.duckdb (every file in the folder
                                 becomes a table, e.g. one Parquet file per table)

Usage (from apps/api):  uv run python scripts/build_samples.py
"""

from pathlib import Path

from api.ingest import SourceFile, build_dataset, sqlite_to_duckdb

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "data" / "samples"
DATASETS = ROOT / "data" / "datasets"


def main() -> None:
    for source in sorted(SAMPLES.iterdir()):
        target = DATASETS / f"{source.stem}.duckdb"
        if source.is_dir():
            files = [SourceFile(f.name, f) for f in sorted(source.iterdir()) if f.is_file()]
            tables = build_dataset(files, target, enforce_limits=False)
        elif source.suffix == ".sqlite":
            tables = sqlite_to_duckdb(source, target)
        else:
            continue
        size_mb = target.stat().st_size / 1_000_000
        print(
            f"{source.name} -> {target.relative_to(ROOT)} ({len(tables)} tables, {size_mb:.1f} MB)"
        )


if __name__ == "__main__":
    main()
