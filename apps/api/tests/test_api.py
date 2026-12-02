import json
from pathlib import Path

import duckdb
import pytest
from fastapi.testclient import TestClient

from api import main, pipeline
from api.main import app, get_llm
from tests.conftest import FakeClient, tool_call


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        events.append((lines["event"], json.loads(lines["data"])))
    return events


@pytest.fixture
def sample(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "northwind.duckdb"
    con = duckdb.connect(str(path))
    con.execute("CREATE TABLE sales (country VARCHAR, amount DOUBLE)")
    con.execute("INSERT INTO sales VALUES ('Germany', 10), ('France', 7)")
    con.close()
    monkeypatch.setattr(pipeline, "DATASETS_DIR", tmp_path)
    return path


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_ask_is_disabled_without_api_key(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    response = client.post("/ask", json={"question": "hi"})
    assert response.status_code == 503


def test_ask_streams_the_whole_pipeline(client: TestClient, sample: Path) -> None:
    fake = FakeClient(
        [
            [tool_call("run_sql", sql="SELECT DISTINCT country FROM sales")],
            [
                tool_call(
                    "submit_answer",
                    sql="SELECT country, sum(amount) AS total FROM sales GROUP BY 1 ORDER BY 2 DESC",  # noqa: E501
                    assumptions="All rows.",
                )
            ],
            [
                tool_call(
                    "write_report",
                    summary="Germany leads.",
                    chart={"type": "bar", "x": "country", "y": ["total"], "title": "Sales"},
                )
            ],
        ]
    )
    app.dependency_overrides[get_llm] = lambda: fake

    response = client.post("/ask", json={"question": "Sales by country?"})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    # Without no-transform, the Next.js/Vercel proxy buffers the whole stream.
    assert "no-transform" in response.headers["cache-control"]
    events = parse_sse(response.text)
    names = [name for name, _ in events]
    assert names == [
        "start",
        "sql",
        "sql_result",
        "answer",
        "result",
        "report_start",
        "report",
        "done",
    ]
    data = dict(events)
    assert data["result"]["rows"] == [["Germany", 10.0], ["France", 7.0]]
    assert data["report"]["summary"] == "Germany leads."
    assert data["done"]["ok"] is True and data["done"]["llm_calls"] == 3


def test_pipeline_crash_becomes_an_error_event(
    client: TestClient, sample: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def boom(*_, **__):
        yield {"event": "start", "data": {}}
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(main, "ask", boom)
    app.dependency_overrides[get_llm] = lambda: FakeClient([])

    events = parse_sse(client.post("/ask", json={"question": "q"}).text)
    assert events[-1][0] == "error"
    assert "secret" not in events[-1][1]["message"]


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ({"question": ""}, 422),
        ({"question": "x" * 501}, 422),
        ({"question": "q", "dataset": "someone-elses-data"}, 404),
    ],
)
def test_bad_requests(client: TestClient, body: dict, status: int) -> None:
    app.dependency_overrides[get_llm] = lambda: FakeClient([])
    assert client.post("/ask", json=body).status_code == status


def test_dataset_schema_lists_non_empty_tables(client: TestClient, sample: Path) -> None:
    con = duckdb.connect(str(sample))
    con.execute("CREATE TABLE empty_table (x INTEGER)")
    con.close()

    response = client.get("/datasets/northwind")
    assert response.status_code == 200
    body = response.json()
    assert [t["name"] for t in body["tables"]] == ["sales"]
    assert body["tables"][0]["row_count"] == 2
    assert body["tables"][0]["columns"] == [
        {"name": "country", "type": "VARCHAR"},
        {"name": "amount", "type": "DOUBLE"},
    ]


def test_unknown_dataset_schema_is_404(client: TestClient) -> None:
    assert client.get("/datasets/nope").status_code == 404
