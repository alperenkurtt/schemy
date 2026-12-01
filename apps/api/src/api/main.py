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
from api.pipeline import ask, sample_path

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


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    dataset: str = "northwind"


def get_llm() -> OpenAI:
    # Asking spends LLM credit, so it is off unless ASK_ENABLED=true. Until sign-in
    # and daily limits exist (stage 4), it is only switched on locally.
    enabled = os.getenv("ASK_ENABLED", "").strip().lower() == "true"
    if not enabled or not os.getenv("OPENROUTER_API_KEY"):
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
    try:
        path = sample_path(body.dataset)
    except KeyError:
        raise HTTPException(404, f"Unknown dataset: {body.dataset}") from None
    if not path.is_file():
        raise HTTPException(503, "Dataset is not built yet.")

    events = ask(body.question.strip(), path, client=client, model=model_name())
    return StreamingResponse(
        sse(events),
        media_type="text/event-stream",
        # no-transform stops proxies (Next.js, Vercel) from compressing the response,
        # which would buffer the whole stream.
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
