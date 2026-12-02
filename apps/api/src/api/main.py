import json
import logging
import os
from collections.abc import Iterator
from typing import Annotated, Any

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from openai import OpenAI
from pydantic import BaseModel, Field

from api.config import llm_client, model_name
from api.pipeline import ask, cached_profile, sample_path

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


def dataset_path(name: str):
    try:
        path = sample_path(name)
    except KeyError:
        raise HTTPException(404, f"Unknown dataset: {name}") from None
    if not path.is_file():
        raise HTTPException(503, "Dataset is not built yet.")
    return path


@app.get("/datasets/{name}")
def dataset_schema(name: str) -> dict[str, Any]:
    """Tables and columns of a dataset, for the data panel in the UI."""
    path = dataset_path(name)
    profile = cached_profile(path, path.stat().st_mtime)
    return {
        "name": name,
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


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    dataset: str = "northwind"


def get_llm() -> OpenAI:
    # No key = asking is switched off. Until sign-in and daily limits exist
    # (stage 4), the key is only set locally, never on the public server.
    if not os.getenv("OPENROUTER_API_KEY"):
        raise HTTPException(503, "Asking questions is not enabled on this server yet.")
    return llm_client()


def sse(events: Iterator[dict[str, Any]]) -> Iterator[str]:
    try:
        for e in events:
            yield f"event: {e['event']}\ndata: {json.dumps(e['data'], ensure_ascii=False)}\n\n"
    except Exception:
        logger.exception("ask pipeline failed")
        data = json.dumps({"message": "Something went wrong while answering. Please try again."})
        yield f"event: error\ndata: {data}\n\n"


@app.post("/ask")
def ask_question(
    body: AskRequest, client: Annotated[OpenAI, Depends(get_llm)]
) -> StreamingResponse:
    path = dataset_path(body.dataset)
    events = ask(body.question.strip(), path, client=client, model=model_name())
    return StreamingResponse(
        sse(events),
        media_type="text/event-stream",
        # no-transform stops proxies (Next.js, Vercel) from compressing the response,
        # which would buffer the whole stream.
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
