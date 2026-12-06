"""Where datasets live on disk.

- Sample datasets: data/datasets/<name>.duckdb, built from data/samples/ (read-only, shared).
- Uploaded datasets: data/uploads/<id>.duckdb plus <id>.json with their metadata.

An upload's id is 16 random hex characters. Until accounts exist (stage 4) the
id is the only key to an upload, so it must be unguessable and is never listed.
"""

import json
import re
import secrets
import tempfile
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import BinaryIO

from api.ingest import MAX_FILE_BYTES, IngestError, SourceFile, build_dataset

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
SAMPLES_DIR = DATA_DIR / "datasets"
UPLOADS_DIR = DATA_DIR / "uploads"

SAMPLES = {"northwind": "Northwind", "outdoor": "Outdoor Store"}
UPLOAD_ID = re.compile(r"^[0-9a-f]{16}$")
CHUNK = 1024 * 1024


@dataclass
class DatasetInfo:
    id: str
    name: str
    sample: bool
    created_at: str | None = None
    files: list[str] | None = None


def resolve(dataset_id: str) -> tuple[Path, DatasetInfo]:
    """The DuckDB file and info of a dataset. KeyError if it doesn't exist."""
    if dataset_id in SAMPLES:
        path = SAMPLES_DIR / f"{dataset_id}.duckdb"
        if not path.is_file():
            raise FileNotFoundError(path)
        return path, DatasetInfo(dataset_id, SAMPLES[dataset_id], sample=True)
    if UPLOAD_ID.fullmatch(dataset_id):
        path = UPLOADS_DIR / f"{dataset_id}.duckdb"
        meta = UPLOADS_DIR / f"{dataset_id}.json"
        if path.is_file() and meta.is_file():
            return path, DatasetInfo(**json.loads(meta.read_text(encoding="utf-8")))
    raise KeyError(dataset_id)


def save_upload(name: str, uploads: list[tuple[str, BinaryIO]]) -> DatasetInfo:
    """Store uploaded files as a new dataset. Raises IngestError with a user-safe message."""
    dataset_id = secrets.token_hex(8)
    with tempfile.TemporaryDirectory(prefix="schemy-upload-") as tmp:
        files = []
        for i, (filename, stream) in enumerate(uploads):
            original = Path(filename or f"file_{i + 1}").name
            # Never use the client's file name as a path: write to our own name.
            path = Path(tmp) / f"{i}{Path(original).suffix.lower()[:10]}"
            _copy_limited(stream, path, original)
            files.append(SourceFile(original, path))
        build_dataset(files, UPLOADS_DIR / f"{dataset_id}.duckdb")

    info = DatasetInfo(
        id=dataset_id,
        name=(name.strip() or Path(files[0].name).stem)[:80],
        sample=False,
        created_at=datetime.now(UTC).isoformat(timespec="seconds"),
        files=[f.name for f in files],
    )
    (UPLOADS_DIR / f"{dataset_id}.json").write_text(json.dumps(asdict(info)), encoding="utf-8")
    return info


def delete_upload(dataset_id: str) -> None:
    if not UPLOAD_ID.fullmatch(dataset_id):
        raise KeyError(dataset_id)
    found = False
    for suffix in (".duckdb", ".json"):
        path = UPLOADS_DIR / f"{dataset_id}{suffix}"
        if path.exists():
            path.unlink()
            found = True
    if not found:
        raise KeyError(dataset_id)


def _copy_limited(stream: BinaryIO, path: Path, name: str) -> None:
    """Copy an upload to disk, stopping as soon as it exceeds the per-file limit."""
    written = 0
    with open(path, "wb") as out:
        while chunk := stream.read(CHUNK):
            written += len(chunk)
            if written > MAX_FILE_BYTES:
                raise IngestError(f"{name} is larger than {MAX_FILE_BYTES // 1024 // 1024} MB.")
            out.write(chunk)
