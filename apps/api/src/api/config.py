"""Settings read from environment variables (and apps/api/.env in local development)."""

import os
from functools import lru_cache

from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_MODEL = "anthropic/claude-haiku-5.5"


def model_name() -> str:
    return os.getenv("OPENROUTER_MODEL", DEFAULT_MODEL)


@lru_cache
def llm_client() -> OpenAI:
    api_key = os.getenv("OPENROUTER_API_KEY")
    if not api_key:
        raise RuntimeError("OPENROUTER_API_KEY is not set (see apps/api/.env.example).")
    return OpenAI(
        base_url=OPENROUTER_BASE_URL,
        api_key=api_key,
        default_headers={"X-Title": "Schemy"},
        timeout=60,
        max_retries=2,
    )
