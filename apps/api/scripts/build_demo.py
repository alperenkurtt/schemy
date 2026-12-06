"""Record the demo answers the website replays without calling the LLM.

Each demo question is asked once through the real pipeline; every streamed event
is saved to apps/web/src/lib/demo-answers.json. On the site, clicking one of these
questions replays the saved events, so the demo costs nothing and works even when
asking is switched off on the server.

Usage (from apps/api, needs OPENROUTER_API_KEY):
    uv run python scripts/build_demo.py
Re-run it whenever the agent, the prompts or the sample datasets change.
"""

import json
import sys
from datetime import UTC, datetime
from pathlib import Path

from api.config import llm_client, model_name
from api.pipeline import ask

ROOT = Path(__file__).resolve().parent.parent
DATASETS = ROOT / "data" / "datasets"
OUTPUT = ROOT.parent / "web" / "src" / "lib" / "demo-answers.json"

# Keep in sync with the example questions in apps/web/src/components/app/ask-app.tsx.
DEMO = [
    ("northwind", "What is this data about?"),
    ("northwind", "Which 5 products brought in the most revenue?"),
    ("outdoor", "What is this data about?"),
    ("outdoor", "How did monthly revenue change?"),
]


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    model = model_name()
    answers = []
    for dataset, question in DEMO:
        path = DATASETS / f"{dataset}.duckdb"
        events = list(ask(question, path, client=llm_client(), model=model))
        done = events[-1]["data"]
        if events[-1]["event"] != "done" or not done["ok"]:
            raise SystemExit(f"Not recorded, the answer failed: [{dataset}] {question}")
        answers.append({"dataset": dataset, "question": question, "events": events})
        print(f"[{dataset}] {question}: {done['llm_calls']} calls, ${done['cost_usd']:.4f}")

    recorded = {
        "model": model,
        "recorded_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "answers": answers,
    }
    OUTPUT.write_text(json.dumps(recorded, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"-> {OUTPUT.relative_to(ROOT.parent.parent)}")


if __name__ == "__main__":
    main()
