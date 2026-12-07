import json
import logging
import os
from collections.abc import Iterator
from pathlib import Path
from typing import Annotated, Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from openai import APIStatusError, OpenAI
from pydantic import BaseModel, Field

from api import datasets
from api.config import llm_client, model_name
from api.datasets import DatasetInfo
from api.ingest import IngestError
from api.pipeline import ask, cached_profile

logger = logging.getLogger("schemy")

app = FastAPI(title="Schemy API", version="0.1.0")

allowed_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in allowed_origins if origin.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def features_enabled() -> bool:
    # No key = asking and uploading are switched off. There is no sign-in: the only
    # spend guard on the public server is the credit limit on its OpenRouter key.
    return bool(os.getenv("OPENROUTER_API_KEY"))


def find_dataset(dataset_id: str) -> tuple[Path, DatasetInfo]:
    try:
        return datasets.resolve(dataset_id)
    except KeyError:
        raise HTTPException(404, "Dataset not found.") from None
    except FileNotFoundError:
        raise HTTPException(503, "Dataset is not built yet.") from None


def schema_payload(path: Path, info: DatasetInfo) -> dict[str, Any]:
    profile = cached_profile(path, path.stat().st_mtime)
    return {
        "id": info.id,
        "name": info.name,
        "sample": info.sample,
        "tables": [
            {
                "name": t.name,
                "row_count": t.row_count,
                "columns": [{"name": c.name, "type": c.type} for c in t.columns],
            }
            for t in profile.tables
            # Empty tables carry no answers and only clutter the panel.
            if t.row_count > 0
        ],
    }


@app.get("/datasets/{dataset_id}")
def dataset_schema(dataset_id: str) -> dict[str, Any]:
    """Name, tables and columns of a dataset, for the data panel in the UI."""
    return schema_payload(*find_dataset(dataset_id))


@app.post("/datasets", status_code=201)
def upload_dataset(
    files: Annotated[list[UploadFile], File()],
    name: Annotated[str, Form(max_length=80)] = "",
) -> dict[str, Any]:
    """Create a dataset from uploaded CSV/TSV, Excel, Parquet or SQLite files."""
    if not features_enabled():
        raise HTTPException(503, "Uploading data is not enabled on this server yet.")
    try:
        info = datasets.save_upload(name, [(f.filename or "", f.file) for f in files])
    except IngestError as e:
        raise HTTPException(422, str(e)) from None
    return schema_payload(*find_dataset(info.id))


@app.delete("/datasets/{dataset_id}", status_code=204)
def delete_dataset(dataset_id: str) -> None:
    if dataset_id in datasets.SAMPLES:
        raise HTTPException(403, "Sample datasets cannot be deleted.")
    try:
        datasets.delete_upload(dataset_id)
    except KeyError:
        raise HTTPException(404, "Dataset not found.") from None


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    dataset: str = Field(default="northwind", max_length=40)


def get_llm() -> OpenAI:
    if not features_enabled():
        raise HTTPException(503, "Asking questions is not enabled on this server yet.")
    return llm_client()


GENERIC_ERROR = "Something went wrong while answering. Please try again."

# OpenRouter answers 402 when the key's credit limit is used up and 429 when
# requests come too fast; both deserve a clearer message than the generic one.
PROVIDER_ERRORS = {
    402: "The demo has used up its question budget for now. Please try again later.",
    429: "Too many questions at once. Please wait a moment and try again.",
}


def error_message(exc: Exception) -> str:
    if isinstance(exc, APIStatusError):
        return PROVIDER_ERRORS.get(exc.status_code, GENERIC_ERROR)
    return GENERIC_ERROR


def sse(events: Iterator[dict[str, Any]]) -> Iterator[str]:
    try:
        for e in events:
            yield f"event: {e['event']}\ndata: {json.dumps(e['data'], ensure_ascii=False)}\n\n"
    except Exception as exc:
        logger.exception("ask pipeline failed")
        data = json.dumps({"message": error_message(exc)})
        yield f"event: error\ndata: {data}\n\n"


@app.post("/ask")
def ask_question(
    body: AskRequest, client: Annotated[OpenAI, Depends(get_llm)]
) -> StreamingResponse:
    path, _ = find_dataset(body.dataset)
    events = ask(body.question.strip(), path, client=client, model=model_name())
    return StreamingResponse(
        sse(events),
        media_type="text/event-stream",
        # no-transform stops proxies (Next.js, Vercel) from compressing the response,
        # which would buffer the whole stream.
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
