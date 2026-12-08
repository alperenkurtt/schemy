from api.engine import QueryResult
from api.evals import compare_results


def result(columns, rows, truncated=False):
    return QueryResult(
        columns=columns, column_types=[], rows=rows, truncated=truncated, elapsed_ms=0
    )


GOLD_TOP = result(["reason"], [("wrong_size",)])
RANKING = result(["reason", "n"], [("wrong_size", 30), ("changed_mind", 20), ("damaged", 10)])


def test_full_ranking_fails_without_top():
    assert not compare_results(GOLD_TOP, RANKING).passed


def test_full_ranking_passes_with_top_when_answer_is_first():
    assert compare_results(GOLD_TOP, RANKING, top=True).passed


def test_top_fails_when_answer_is_not_first():
    wrong_order = result(["reason", "n"], [("changed_mind", 20), ("wrong_size", 30)])
    assert not compare_results(GOLD_TOP, wrong_order, top=True).passed


def test_top_n_compares_first_n_rows_as_a_set():
    gold = result(["brand"], [("A",), ("B",)])
    pred = result(["brand", "profit"], [("B", 9.0), ("A", 10.0), ("C", 1.0)])
    assert compare_results(gold, pred, top=True).passed


def test_top_ignores_truncation_past_the_answer():
    pred = result(["reason", "n"], RANKING.rows, truncated=True)
    assert compare_results(GOLD_TOP, pred, top=True).passed


def test_percent_accepts_a_fraction():
    gold = result(["country", "pct"], [("SE", 12.3), ("NO", 50.0)])
    pred = result(["country", "share"], [("SE", 0.123), ("NO", 0.5)])
    assert not compare_results(gold, pred).passed
    assert compare_results(gold, pred, percent=True).passed


def test_percent_does_not_scale_text_or_break_an_exact_match():
    gold = result(["pct"], [(12.3,)])
    assert compare_results(gold, result(["p"], [(12.3,)]), percent=True).passed
    assert not compare_results(gold, result(["p"], [(0.5,)]), percent=True).passed


def test_tolerance_allows_coarser_rounding():
    gold = result(["days"], [(5.524,)])
    pred = result(["days"], [(5.5,)])
    assert not compare_results(gold, pred).passed
    assert compare_results(gold, pred, tolerance=0.05).passed
