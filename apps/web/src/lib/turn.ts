import type { AskEvent, ChartSpec, DoneInfo, QueryResult } from "./api";

/** One visible step of the agent's work. */
export type Step =
  | { kind: "query"; sql: string; status: "running" | "ok" | "error"; rows?: number; ms?: number; error?: string }
  | { kind: "report"; status: "running" | "ok" };

/** One question and everything that came back for it. */
export type Turn = {
  id: string;
  question: string;
  status: "running" | "done" | "failed";
  steps: Step[];
  sql: string | null;
  assumptions: string;
  result: QueryResult | null;
  summary: string;
  chart: ChartSpec | null;
  /** Set when the agent decided the data can't answer the question. */
  unanswerable: string | null;
  error: string | null;
  done: DoneInfo | null;
};

export function newTurn(question: string): Turn {
  return {
    id: crypto.randomUUID(),
    question,
    status: "running",
    steps: [],
    sql: null,
    assumptions: "",
    result: null,
    summary: "",
    chart: null,
    unanswerable: null,
    error: null,
    done: null,
  };
}

function lastRunningQuery(steps: Step[], sql: string) {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (s.kind === "query" && s.status === "running" && s.sql === sql) return i;
  }
  return -1;
}

/** Fold one streamed event into the turn (pure: returns a new turn). */
export function applyEvent(turn: Turn, e: AskEvent): Turn {
  switch (e.event) {
    case "start":
      return turn;
    case "sql":
      return { ...turn, steps: [...turn.steps, { kind: "query", sql: e.data.sql, status: "running" }] };
    case "sql_result": {
      const i = lastRunningQuery(turn.steps, e.data.sql);
      if (i < 0) return turn;
      const steps = [...turn.steps];
      steps[i] = { kind: "query", sql: e.data.sql, status: "ok", rows: e.data.rows, ms: e.data.elapsed_ms };
      return { ...turn, steps };
    }
    case "sql_error": {
      // A failed *final* query has no preceding "sql" event, so it becomes a new step.
      const i = lastRunningQuery(turn.steps, e.data.sql);
      const step: Step = { kind: "query", sql: e.data.sql, status: "error", error: e.data.error };
      const steps = [...turn.steps];
      if (i >= 0) steps[i] = step;
      else steps.push(step);
      return { ...turn, steps };
    }
    case "answer":
      // No SQL + a text answer: a question about the dataset itself, answered in words.
      // No SQL and no answer: the data can't answer the question.
      return {
        ...turn,
        sql: e.data.sql,
        assumptions: e.data.assumptions,
        summary: e.data.answer ?? turn.summary,
        unanswerable: e.data.sql === null && !e.data.answer ? e.data.assumptions : null,
      };
    case "result":
      return { ...turn, result: e.data };
    case "report_start":
      return { ...turn, steps: [...turn.steps, { kind: "report", status: "running" }] };
    case "report":
      return {
        ...turn,
        summary: e.data.summary,
        chart: e.data.chart,
        steps: turn.steps.map((s) => (s.kind === "report" ? { kind: "report", status: "ok" } : s)),
      };
    case "error":
      return { ...turn, error: e.data.message };
    case "done":
      return { ...turn, done: e.data, status: e.data.ok || turn.unanswerable ? "done" : "failed" };
  }
}
