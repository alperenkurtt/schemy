import json
from pathlib import Path

import duckdb
import httpx
import pytest
from fastapi.testclient import TestClient
from openai import APIStatusError

from api import datasets, main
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
    monkeypatch.setattr(datasets, "SAMPLES_DIR", tmp_path)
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
    ("status", "words"),
    [(402, "budget"), (429, "Too many"), (500, "Something went wrong")],
)
def test_provider_errors_get_a_clear_message(
    client: TestClient, sample: Path, monkeypatch: pytest.MonkeyPatch, status: int, words: str
) -> None:
    request = httpx.Request("POST", "https://openrouter.ai/api/v1/chat/completions")
    error = APIStatusError(
        "provider said no", response=httpx.Response(status, request=request), body=None
    )

    def refuse(*_, **__):
        yield {"event": "start", "data": {}}
        raise error

    monkeypatch.setattr(main, "ask", refuse)
    app.dependency_overrides[get_llm] = lambda: FakeClient([])

    events = parse_sse(client.post("/ask", json={"question": "q"}).text)
    assert events[-1][0] == "error"
    assert words in events[-1][1]["message"]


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


@pytest.fixture
def uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "uploads"
    monkeypatch.setattr(datasets, "UPLOADS_DIR", folder)
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    return folder


def test_upload_query_and_delete_a_dataset(client: TestClient, uploads: Path) -> None:
    csv = "Ülke;Satış\nTürkiye;1,5\nAlmanya;2\n".encode("cp1254")
    response = client.post(
        "/datasets",
        files=[("files", ("satışlar.csv", csv, "text/csv"))],
        data={"name": "Satışlarım"},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["name"] == "Satışlarım" and body["sample"] is False
    assert body["tables"][0]["name"] == "satışlar"
    dataset_id = body["id"]
    assert len(dataset_id) == 16

    assert client.get(f"/datasets/{dataset_id}").json()["tables"] == body["tables"]

    fake = FakeClient(
        [
            [
                tool_call(
                    "submit_answer", sql='SELECT sum("Satış") AS s FROM "satışlar"', assumptions=""
                )
            ],
            '{"summary": "3.5", "chart": {"type": "number", "x": null, "y": ["s"], "title": ""}}',
        ]
    )
    app.dependency_overrides[get_llm] = lambda: fake
    events = parse_sse(client.post("/ask", json={"question": "q", "dataset": dataset_id}).text)
    result = next(data for name, data in events if name == "result")
    assert result["rows"] == [[3.5]]

    assert client.delete(f"/datasets/{dataset_id}").status_code == 204
    assert client.get(f"/datasets/{dataset_id}").status_code == 404
    assert list(uploads.iterdir()) == []


def test_upload_name_defaults_to_first_file(client: TestClient, uploads: Path) -> None:
    response = client.post("/datasets", files=[("files", ("orders.csv", b"a\n1\n", "text/csv"))])
    assert response.json()["name"] == "orders"


def test_bad_upload_is_422_and_leaves_nothing(client: TestClient, uploads: Path) -> None:
    response = client.post("/datasets", files=[("files", ("old.xls", b"\xd0\xcf\x11\xe0x", "x"))])
    assert response.status_code == 422
    assert "xlsx" in response.json()["detail"]
    assert not uploads.exists() or list(uploads.iterdir()) == []


def test_upload_is_disabled_without_api_key(
    client: TestClient, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("OPENROUTER_API_KEY")
    response = client.post("/datasets", files=[("files", ("a.csv", b"a\n1\n", "text/csv"))])
    assert response.status_code == 503


def test_delete_rules(client: TestClient, uploads: Path) -> None:
    assert client.delete("/datasets/northwind").status_code == 403
    assert client.delete("/datasets/0123456789abcdef").status_code == 404
    assert client.delete("/datasets/..%2F..%2Fsecret").status_code == 404
    assert client.get("/datasets/../../etc").status_code == 404
