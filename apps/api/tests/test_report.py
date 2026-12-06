from datetime import date

import pytest

from api.agent import Usage
from api.chart import rule_based_chart, validate_chart
from api.engine import QueryResult
from api.report import write_report
from tests.conftest import FakeClient, tool_call


def result(columns: list[str], types: list[str], rows: list[tuple]) -> QueryResult:
    return QueryResult(columns, types, rows, truncated=False, elapsed_ms=1)


SINGLE = result(["total"], ["BIGINT"], [(42,)])
MONTHLY = result(
    ["month", "revenue"],
    ["DATE", "DOUBLE"],
    [(date(2023, 1, 1), 10.0), (date(2023, 2, 1), 12.5), (date(2023, 3, 1), 9.0)],
)
BY_COUNTRY = result(
    ["country", "orders", "revenue"],
    ["VARCHAR", "BIGINT", "DOUBLE"],
    [("Germany", 3, 15.0), ("France", 1, 7.0)],
)
NAMES = result(["name", "city"], ["VARCHAR", "VARCHAR"], [("Ana", "Lisbon"), ("Bo", "Oslo")])


# --- Rule-based fallback ------------------------------------------------------


@pytest.mark.parametrize(
    ("data", "expected"),
    [(SINGLE, "number"), (MONTHLY, "line"), (BY_COUNTRY, "bar"), (NAMES, "table")],
)
def test_rule_based_chart(data: QueryResult, expected: str) -> None:
    assert rule_based_chart(data)["type"] == expected


def test_too_many_categories_fall_back_to_table() -> None:
    many = result(["k", "v"], ["VARCHAR", "BIGINT"], [(str(i), i) for i in range(31)])
    assert rule_based_chart(many)["type"] == "table"


# --- Validating LLM proposals ---------------------------------------------------


def test_valid_spec_is_kept() -> None:
    spec = {"type": "bar", "x": "country", "y": ["revenue"], "title": "Revenue"}
    assert validate_chart(spec, BY_COUNTRY) == spec


@pytest.mark.parametrize(
    "spec",
    [
        {"type": "pie", "x": "country", "y": ["revenue"]},  # unknown type
        {"type": "bar", "x": "nope", "y": ["revenue"]},  # missing column
        {"type": "bar", "x": "country", "y": ["country"]},  # y not numeric
        {"type": "line", "x": "country", "y": []},  # no y
        {"type": "number", "y": ["revenue"]},  # number needs a single row
        "bar",  # not a dict
    ],
)
def test_invalid_specs_are_rejected(spec: object) -> None:
    assert validate_chart(spec, BY_COUNTRY) is None


# --- Report call -------------------------------------------------------------------


def test_report_uses_llm_summary_and_chart() -> None:
    client = FakeClient(
        [
            [
                tool_call(
                    "write_report",
                    summary="Almanya önde.",
                    chart={"type": "bar", "x": "country", "y": ["revenue"], "title": "Ciro"},
                )
            ]
        ]
    )
    usage = Usage()
    report = write_report("q", "", BY_COUNTRY, client=client, model="fake", usage=usage)

    assert report.summary == "Almanya önde."
    assert report.chart_source == "llm" and report.chart["type"] == "bar"
    assert usage.llm_calls == 1


def test_report_is_told_the_answer_language() -> None:
    # The question's language comes from the agent, so English data questions are
    # never answered in another language the model guessed from the data.
    reply = tool_call("write_report", summary="ok", chart={"type": "table", "x": None, "y": []})
    client = FakeClient([[reply]])
    usage = Usage()
    write_report("q", "", BY_COUNTRY, client=client, model="fake", usage=usage, language="English")

    assert "Answer language: English" in client.requests[0]["messages"][1]["content"]


def test_bad_chart_falls_back_to_rules_but_keeps_summary() -> None:
    client = FakeClient(
        [[tool_call("write_report", summary="Rising.", chart={"type": "pie", "x": "m", "y": []})]]
    )
    report = write_report("q", "", MONTHLY, client=client, model="fake", usage=Usage())

    assert report.summary == "Rising."
    assert report.chart_source == "rules" and report.chart["type"] == "line"


def test_llm_failure_still_returns_a_chart() -> None:
    class Broken:
        chat = completions = None

        def create(self, **_: object) -> None:
            raise RuntimeError("provider down")

    broken = Broken()
    broken.chat = broken.completions = broken
    report = write_report("q", "", SINGLE, client=broken, model="fake", usage=Usage())

    assert report.summary == ""
    assert report.chart["type"] == "number"
