"""Agent loop tests with a scripted fake LLM: no network, no API key, no cost."""

import json
from pathlib import Path
from typing import Any

import duckdb
import pytest
from openai.types.chat import ChatCompletion

from api.agent import LLM_ROWS, AgentResult, build_system_prompt, run_agent
from api.profile import build_profile


@pytest.fixture
def db(tmp_path: Path) -> Path:
    path = tmp_path / "shop.duckdb"
    con = duckdb.connect(str(path))
    con.execute("CREATE TABLE sales (country VARCHAR, amount DOUBLE)")
    con.execute("INSERT INTO sales VALUES ('Germany', 10), ('Germany', 5), ('France', 7)")
    con.close()
    return path


def tool_call(name: str, **args: Any) -> dict[str, Any]:
    return {"name": name, "args": args}


class FakeClient:
    """Mimics `OpenAI().chat.completions.create`, replying with scripted tool calls."""

    def __init__(self, script: list[list[dict[str, Any]] | str]) -> None:
        self.script = script
        self.requests: list[dict[str, Any]] = []
        self.chat = self
        self.completions = self

    def create(self, **kwargs: Any) -> ChatCompletion:
        # Snapshot the messages: the agent keeps appending to the same list.
        self.requests.append({**kwargs, "messages": list(kwargs["messages"])})
        step = self.script[len(self.requests) - 1]
        message: dict[str, Any] = {"role": "assistant", "content": None}
        if isinstance(step, str):
            message["content"] = step
        else:
            message["tool_calls"] = [
                {
                    "id": f"call_{len(self.requests)}_{i}",
                    "type": "function",
                    "function": {"name": c["name"], "arguments": json.dumps(c["args"])},
                }
                for i, c in enumerate(step)
            ]
        return ChatCompletion.model_validate(
            {
                "id": "fake",
                "object": "chat.completion",
                "created": 0,
                "model": "fake",
                "choices": [{"index": 0, "finish_reason": "tool_calls", "message": message}],
                "usage": {
                    "prompt_tokens": 100,
                    "completion_tokens": 10,
                    "total_tokens": 110,
                    "cost": 0.001,
                },
            }
        )


def run(client: FakeClient, db: Path, question: str = "q", **kw: Any):
    events = run_agent(question, db, build_profile(db), client=client, model="fake", **kw)
    collected = []
    try:
        while True:
            collected.append(next(events))
    except StopIteration as stop:
        result: AgentResult = stop.value
    return collected, result


def test_explore_then_answer(db: Path) -> None:
    client = FakeClient(
        [
            [tool_call("run_sql", sql="SELECT DISTINCT country FROM sales")],
            [
                tool_call(
                    "submit_answer",
                    sql="SELECT sum(amount) AS total FROM sales WHERE country = 'Germany'",
                    assumptions="Almanya = Germany",
                )
            ],
        ]
    )
    events, result = run(client, db, "Almanya'nın toplam satışı?")

    assert [e.type for e in events] == ["sql", "sql_result", "answer"]
    assert result.result is not None and result.result.rows == [(15.0,)]
    assert result.assumptions == "Almanya = Germany"
    assert result.usage.llm_calls == 2
    assert result.usage.cost_usd == pytest.approx(0.002)


def test_sql_error_is_fed_back_to_the_model(db: Path) -> None:
    client = FakeClient(
        [
            [tool_call("run_sql", sql="SELECT nope FROM sales")],
            [tool_call("submit_answer", sql="SELECT count(*) FROM sales", assumptions="")],
        ]
    )
    events, result = run(client, db)

    assert events[0].type == "sql" and events[1].type == "sql_error"
    tool_reply = client.requests[1]["messages"][-1]
    assert tool_reply["role"] == "tool" and tool_reply["content"].startswith("Error:")
    assert result.result is not None and result.result.rows == [(3,)]


def test_failing_final_query_gets_a_retry(db: Path) -> None:
    client = FakeClient(
        [
            [tool_call("submit_answer", sql="DROP TABLE sales", assumptions="")],
            [tool_call("submit_answer", sql="SELECT 1 AS ok", assumptions="")],
        ]
    )
    events, result = run(client, db)

    assert [e.type for e in events] == ["sql_error", "answer"]
    assert result.sql == "SELECT 1 AS ok"


def test_unanswerable_question(db: Path) -> None:
    client = FakeClient([[tool_call("submit_answer", sql=None, assumptions="No weather data.")]])
    events, result = run(client, db)

    assert events[-1].type == "answer"
    assert result.sql is None and result.result is None


def test_gives_up_after_max_steps(db: Path) -> None:
    client = FakeClient([[tool_call("run_sql", sql="SELECT 1")]] * 3)
    events, result = run(client, db, max_steps=3)

    assert events[-1].type == "error"
    assert result.sql is None
    assert len(client.requests) == 3


def test_plain_text_reply_gets_one_nudge(db: Path) -> None:
    client = FakeClient(
        ["Let me think...", [tool_call("submit_answer", sql="SELECT 1", assumptions="")]]
    )
    _, result = run(client, db)
    assert result.sql == "SELECT 1"


def test_llm_never_sees_more_than_the_row_limit(db: Path) -> None:
    client = FakeClient(
        [
            [tool_call("run_sql", sql="SELECT * FROM range(500)")],
            [tool_call("submit_answer", sql="SELECT 1", assumptions="")],
        ]
    )
    run(client, db)
    tool_reply = client.requests[1]["messages"][-1]["content"]
    # header + LLM_ROWS data rows + footer
    assert len(tool_reply.splitlines()) == LLM_ROWS + 2


def test_system_prompt_is_dataset_agnostic(db: Path) -> None:
    prompt = build_system_prompt(build_profile(db))
    assert "Northwind" not in prompt
    assert '"sales"' in prompt and "'Germany'" in prompt
    assert "<dataset_notes>" not in prompt
    assert "<dataset_notes>" in build_system_prompt(build_profile(db), notes="Amounts are EUR.")
