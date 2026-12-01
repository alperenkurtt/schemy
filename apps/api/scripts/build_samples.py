"""Build the sample datasets' DuckDB files from data/samples/.

Usage (from apps/api):  uv run python scripts/build_samples.py
"""

from pathlib import Path

from api.ingest import sqlite_to_duckdb

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "data" / "samples"
DATASETS = ROOT / "data" / "datasets"


def main() -> None:
    for source in sorted(SAMPLES.glob("*.sqlite")):
        target = DATASETS / f"{source.stem}.duckdb"
        tables = sqlite_to_duckdb(source, target)
        size_mb = target.stat().st_size / 1_000_000
        print(
            f"{source.name} -> {target.relative_to(ROOT)} ({len(tables)} tables, {size_mb:.1f} MB)"
        )


if __name__ == "__main__":
    main()
