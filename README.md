# Schemy

Ask questions about your own data (CSV, Excel, SQLite, Parquet) in any language — get the answer, the chart and the SQL.

## Structure

```
apps/web   Next.js frontend (Vercel)
apps/api   FastAPI backend (Render)
docs/      Plan and architecture notes
```

## Local development

Requirements: Node.js 20+, [uv](https://docs.astral.sh/uv/).

```bash
# Backend — http://localhost:8000/health
cd apps/api
uv sync
uv run uvicorn api.main:app --reload

# Frontend — http://localhost:3000
cd apps/web
npm install
npm run dev
```
