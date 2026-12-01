# Schemy API

FastAPI backend for Schemy.

```bash
uv sync
uv run uvicorn api.main:app --reload   # http://localhost:8000/health
uv run pytest
uv run ruff check . && uv run ruff format --check .
```
