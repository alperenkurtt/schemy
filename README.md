# Schemy

Ask questions about your own data in plain language — in any language — and get the answer, the SQL behind it, a chart and a short report.

**Live:** https://schemy.alperenkurt.dev

> **Status:** early development. Works end to end: upload your own files or use a sample dataset (Outdoor Store, Northwind), ask in any language, get the answer, chart, table and SQL. No sign-in: anyone can ask. Live on the site.

## How it works

0. **Import.** CSV/TSV, Excel (.xlsx), Parquet or SQLite files are converted into one DuckDB file per dataset. Each file — and each Excel sheet — becomes a table.
1. **Profile the data.** Schemy reads the tables and builds a compact summary: column types, null rates, min/max, sample rows and the distinct values of low-cardinality text columns.
2. **SQL agent.** An LLM gets the question and the summary. It can run exploratory queries, read errors and fix its own SQL, then submits a final query (max 10 steps).
3. **Report + chart.** One more LLM call turns the result table into a short report and a chart suggestion, written in the language of the question. If the suggestion is invalid, simple rules pick the chart instead.
4. **Live steps.** Every step is streamed to the browser as it happens (Server-Sent Events).

Nothing in the prompts or code is specific to one dataset: everything the agent knows comes from the data profile.

## Progress log

| Date | Step |
| --- | --- |
| 2026-12-01 | Monorepo scaffold (Next.js + FastAPI), deployed to Vercel and Render |
| 2026-12-01 | Sandboxed DuckDB query engine, SQLite import, Northwind sample dataset |
| 2026-12-01 | Data profiling and the tool-calling SQL agent (via OpenRouter) |
| 2026-12-01 | Report + chart step, streaming `/ask` endpoint, same-origin API proxy |
| 2026-12-01 | Temporary playground page for local testing |
| 2026-12-02 | Eval tool: scores the agent by comparing result sets with hand-written SQL |
| 2026-12-02 | Real-question check on Northwind (below) |
| 2026-12-02 | Question screen: live agent steps, answer, chart / table / SQL tabs, CSV download |
| 2026-12-02 | File upload: CSV/TSV, Excel, Parquet, SQLite → DuckDB; switch between datasets |
| 2026-12-06 | Answer-language fix, text-only answers for questions about the dataset, second sample dataset (Outdoor Store) |
| 2026-12-06 | Light redesign: one start screen with a large question field, datasets in a sidebar; sign-in dropped from the plan |
| 2026-12-07 | Asking opened on the live site; follow-up questions grouped into chats; own domain: schemy.alperenkurt.dev |
| 2026-12-08 | 50 eval questions for Outdoor Store; four cheap models compared (below) |
| 2026-12-08 | Switched to GPT-6 Luna; "How it works" page (`/how-it-works`); share card image, Schemy favicon |

## Measurements and the decisions they led to

**Accuracy and cost — 2026-12-02, Northwind, model `anthropic/claude-haiku-5.5`**

| Question | Language | Result |
| --- | --- | --- |
| How many orders were shipped to Germany? | Turkish | ✅ 2193 (verified by hand-written SQL) |
| Top 5 products by revenue | English | ✅ uses price × quantity × (1 − discount) |
| Revenue per year | German | ✅ notes that 2023 is a partial year |
| Top 3 customers *this year* | Turkish | ✅ "this year" = 2023, the latest year in the data (see ties below) |
| Seafood: product count and average price | Turkish | ✅ 12 products, 20.68 (verified) |

- Each question took **2 LLM calls**, **~15.6k input / ~0.4k output tokens**, **~$0.0018** and **4–5 s** for the SQL step. With the report step, a full answer costs about **$0.002** and takes **5–8 s**.
- → **Decision:** a cheap, fast model is good enough for now. The model will be finalised by comparing 3–4 models with the eval tool.
- → **Observation:** almost all input tokens are the data profile, which is the same for every question about a dataset. Prompt caching is the obvious next cost cut.

**Decisions from earlier testing**

- **"Today" means the latest date in the data, not the real calendar.** Sample data ends in October 2023; "this year" or "last month" would otherwise return nothing. The agent states the date it used in its assumptions.
- **SQLite date-time columns are converted to real timestamps on import.** SQLite stores them as text, so date functions failed until they were converted.
- **The LLM never sees more than 50 result rows.** This keeps cost flat and limits how much user data leaves the server.
- **One agent plus one structured call, not multi-agent.** Only SQL writing needs a loop. Making report and chart separate agents would add LLM calls, cost, latency and failure points.
- **The browser calls the API on the same origin (`/api/*` proxied by Vercel).** Direct calls to the Render URL ran into CORS issues and were blocked by ad blockers.
- **Streaming responses send `Cache-Control: no-transform`.** Without it the proxy buffered the stream and the live steps arrived all at once.
- **Every query runs in a sandbox.** Only a single `SELECT`/`WITH` statement is accepted. The database is opened read-only, with file, network and extension access off. Each query is limited to a 10 s timeout, 1000 rows and 256 MB of memory.
- ~~**Questions are off on the live site for now.**~~ Replaced on 2026-12-06 by "no sign-in" (below).

**File upload — 2026-12-02**

- A Turkish-Excel-style CSV (semicolon separated, Windows-1254, decimal comma, CRLF) and a two-sheet Excel file uploaded together became 3 tables with the right types (numbers, dates, Turkish column names). A Turkish question on them returned the same result as a hand-written query.
- A 15 MB CSV (600,000 rows) uploads and converts in about 2 seconds locally.
- → **Decision: keep column names as they are** (Turkish letters, spaces, capitals). The agent always quotes names, so they work in SQL, and users see their own column names. Only empty, duplicate (case-insensitive), multi-line or very long names are fixed.
- → **Decision: detect the file type from its first bytes**, not its extension. Old `.xls` files get a clear "save as .xlsx" message.
- → **Fix found by real testing:** re-encoding a Windows-1254 CSV in text mode on Windows turned line ends into `\r\r\n` and the CSV could not be read. Unit tests had missed it because their files had no Windows line ends; a regression test now covers it.
- → **Fix found by real testing:** the Next.js proxy cuts request bodies at 10 MB by default, so larger uploads failed. Raised to 55 MB (50 MB dataset limit + form overhead) with a 2-minute timeout.
- Limits: 25 MB per file, 50 MB per dataset, 10 files, 30 tables. Uploads are stored under an unguessable 16-character id and the server never lists them; until accounts exist, the browser remembers its own uploads.

**Fixes and decisions — 2026-12-06**

- **The agent names the question's language; the report is written in it.** Before, the model guessed the language itself: an English question about Indian e-commerce data was answered in Russian, every time (temperature 0). Now `submit_answer` starts with a `language` field, judged only from the question, and the report step is told that language.
- **Questions about the dataset itself need no SQL.** "What is this data about?" used to produce an unrelated query just to have one. The agent can now reply in words from the data profile (`answer`); the UI then shows text only, with no chart, table or SQL tab. One LLM call, about $0.0005.
- **No invented currencies.** A Turkish question got "1.13 million TL" on USD data. The agent now states the data's currency in its assumptions when there is one, and the report may only name a currency or unit that the result or assumptions contain.
- **Second sample dataset: Outdoor Store** — a synthetic online outdoor-gear shop (2024–2026, 7 tables, 90k orders) by GenerateRealData on Kaggle (https://www.kaggle.com/datasets/generaterealdata/synthetic-ecommerce-database), licensed CC BY 4.0 (credited on the dataset screen, with the Parquet conversion noted). Chosen over a smaller Indian e-commerce set (unknown original author, 11 % empty rows) and a SaaS set (unrealistic invoice timing). Checked before use: every money total adds up, statuses agree across tables, no orphan rows. Stored as Parquet (6 MB instead of 28 MB of CSV); the SQLite copy was skipped because its dates are text.
- **No saved demo answers.** Pre-recording the example questions was tried and dropped: a question costs about $0.002, so visitors see the model answer live instead.
- **No sign-in, no per-user limits.** The plan had GitHub/Google sign-in and 10 questions a day per user. Dropped: a question costs about $0.002, and accounts would add a database, an auth provider and a login wall in front of a portfolio demo. The only spend guard is a credit limit on the OpenRouter key used on Render. Per-IP and daily totals were considered and left out for now; they can be added if the key limit is ever hit. When the limit is reached, the answer area says the demo's question budget is used up instead of showing a generic error.
- **Light, minimal design.** One light theme instead of dark-first. The start screen is just a headline, a large question field and two example questions; datasets, uploads and recent questions sit in a sidebar (hidden on phones, replaced by a picker). Answers show the question, small pills (queries, time, cost), the text answer and a Chart / Table / SQL panel. The table/column panel was removed to cut text; "What is this data about?" answers that need instead.
- **The report may only quote numbers from the rows.** A test answer to "How did monthly revenue change?" said the 2024 and 2025 monthly averages were $1.4M and $1.7M; the real values are $1.25M and $1.47M. The model had computed averages in its head. It is now told never to compute new totals, averages or growth rates itself.

**Model comparison — 2026-12-08, Outdoor Store, 50 questions**

50 questions with hand-written gold SQL (`apps/api/evals/outdoor.toml`), in Turkish, English, German and Spanish:

- **Set 1 (25):** 7 easy, 9 medium, 9 hard — counts, groups, joins, anti-joins, relative dates such as "last month".
- **Set 2 (25), harder:** growth and percentages, window functions (gap between a customer's first and second order, largest month-on-month increase), the winner in every group, wording that must be mapped to values ("Kanada'daki platin üyeler"), and questions where only one reading is right ("distinct products per order" is not "order lines per order"; "margin on sales" is not "margin on list prices").

Set 1 ran three times, set 2 once:

| Model | Set 1 (3 runs) | Set 2 | Cost / question | Median time |
| --- | --- | --- | --- | --- |
| anthropic/claude-haiku-5.5 (current) | 25 · 25 · 25 | 24/25 | $0.0011–0.0012 | 3.0 s |
| openai/gpt-6-luna | 25 · 25 · 25 | 25/25 | $0.0002 | 2.5 s |
| deepseek/deepseek-v4.1-flash | 24 · 25 · 24 | 25/25 | $0.0004–0.0007 | 3.1 s |
| qwen/qwen4-35b-a3b | 25 · 25 · 25 | 25/25 | $0.0002–0.0003 | 2.3–2.6 s |

- → **Fix to the scoring, not the models:** in the first run, 8 of 9 failures were answers to "which X has the most Y?" that returned the whole ranking with the right answer on top — a good answer for a user. Such cases now set `top = true`: only the first rows are compared. The first run above is rescored with that rule. Shares may be written as 12.3 or 0.123 (`percent = true`), and answers rounded to one decimal can use a wider `tolerance`.
- → **Haiku's one miss was the question's fault:** asked for the best-selling product per category, it left out cancelled orders and said so. That is a fair reading, so the question now says "across all orders".
- → **DeepSeek's misses were the same easy question twice** ("average product price per category"): no answer within 10 steps. Eight more tries all worked in 2 calls, so it looks like an occasional provider glitch. Eval reports now keep every step the agent took (`steps`) to catch it next time.
- → **Observation:** writing SQL no longer separates these models; cost does (GPT-6 Luna and Qwen are about 5× cheaper than Haiku). The eval does not score the written report (language, wording, no invented numbers), which the same model also writes.
- → **Decision: switch to `openai/gpt-6-luna`** (default in `apps/api/src/api/config.py`). Same accuracy, about 5× cheaper and a little faster; its written answers were checked by hand on a few questions, Turkish included, and read as well as Haiku's.

**Known limits**

- Ties in "top N" questions: when several rows share the last place, only some of them are shown.
- CSV numbers written with thousands separators (`1.234,56`) stay as text.
- Uploads go through the Vercel proxy, which has its own request size limit.
- Uploads live on the Render server's disk, which the free plan wipes on every restart or deploy: an uploaded dataset can disappear after a few hours. The browser then drops it from its list.
- The answer language and the "no invented numbers" rules are prompt instructions: they fixed every case tested, but the model can still slip.

## Structure

```
apps/web   Next.js frontend (Vercel)
apps/api   FastAPI backend (Render): engine, agent, report, evals
docs/      Notes
```

## Local development

Requirements: Node.js 20+, [uv](https://docs.astral.sh/uv/). Put `OPENROUTER_API_KEY` in `apps/api/.env`.

```bash
# Backend — http://localhost:8000/health
cd apps/api
uv sync
uv run python scripts/build_samples.py   # sample datasets -> data/datasets/*.duckdb (once)
uv run uvicorn api.main:app --reload

# Frontend — http://localhost:3000
cd apps/web
npm install
npm run dev
```

Useful backend commands (from `apps/api`):

```bash
uv run pytest                                     # tests (fake LLM, no API key needed)
uv run python scripts/ask.py "Your question"      # ask from the terminal
```
