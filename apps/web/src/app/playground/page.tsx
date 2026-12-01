"use client";

// Temporary developer page to watch the agent pipeline end to end.
// The real question screen comes in stage 3.

import { useState } from "react";

type Step = { kind: "sql" | "ok" | "error" | "info"; text: string };
type Result = { columns: string[]; rows: unknown[][]; truncated: boolean };
type Chart = { type: string; x: string | null; y: string[]; title: string };
type Done = { ok: boolean; llm_calls: number; cost_usd: number; elapsed_ms: number };

const EXAMPLES = [
  "Which product category brought in the most revenue?",
  "Geçen yıl Almanya'ya kaç sipariş gönderildi?",
  "Welche 5 Kunden haben am meisten bestellt?",
  "Son 6 ayda aylık ciro nasıl değişti?",
];

/** POST + read a Server-Sent Events stream (EventSource only supports GET). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- temporary page; typed in stage 3
async function streamAsk(question: string, onEvent: (event: string, data: any) => void) {
  const res = await fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  if (!res.ok || !res.body) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.detail ?? `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = block.match(/^event: (.*)$/m)?.[1] ?? "message";
      const data = block.match(/^data: (.*)$/m)?.[1];
      if (data) onEvent(event, JSON.parse(data));
    }
  }
}

function formatCell(value: unknown) {
  if (value === null) return "—";
  if (typeof value === "number") return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return String(value);
}

export default function Playground() {
  const [question, setQuestion] = useState(EXAMPLES[1]);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [sql, setSql] = useState<string | null>(null);
  const [assumptions, setAssumptions] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [summary, setSummary] = useState("");
  const [chart, setChart] = useState<Chart | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  async function ask(q: string) {
    setBusy(true);
    setSteps([]);
    setSql(null);
    setAssumptions("");
    setResult(null);
    setSummary("");
    setChart(null);
    setDone(null);
    const add = (step: Step) => setSteps((s) => [...s, step]);
    try {
      await streamAsk(q, (event, data) => {
        if (event === "start") add({ kind: "info", text: `Model: ${data.model}` });
        if (event === "sql") add({ kind: "sql", text: data.sql });
        if (event === "sql_result") add({ kind: "ok", text: `${data.rows} rows · ${data.elapsed_ms} ms` });
        if (event === "sql_error") add({ kind: "error", text: data.error });
        if (event === "answer") {
          setSql(data.sql);
          setAssumptions(data.assumptions);
        }
        if (event === "result") setResult(data);
        if (event === "report_start") add({ kind: "info", text: "Writing the report…" });
        if (event === "report") {
          setSummary(data.summary);
          setChart(data.chart);
        }
        if (event === "error") add({ kind: "error", text: data.message });
        if (event === "done") setDone(data);
      });
    } catch (e) {
      add({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const stepStyle = {
    sql: "border-white/10 bg-white/5 font-mono text-neutral-300 whitespace-pre-wrap",
    ok: "border-emerald-500/20 text-emerald-400",
    error: "border-red-500/30 text-red-400",
    info: "border-white/10 text-neutral-500",
  };

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 bg-neutral-950 px-4 py-10 text-neutral-200">
      <div>
        <h1 className="text-2xl font-semibold text-white">Playground</h1>
        <p className="text-sm text-neutral-500">Temporary page · Northwind · works locally only</p>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim() && !busy) ask(question.trim());
        }}
      >
        <input
          className="flex-1 rounded-md border border-white/10 bg-white/5 px-3 py-2 outline-none focus:border-white/30"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={500}
        />
        <button
          className="rounded-md bg-white px-4 py-2 font-medium text-black disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Asking…" : "Ask"}
        </button>
      </form>

      <div className="flex flex-wrap gap-2">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            className="rounded-full border border-white/10 px-3 py-1 text-xs text-neutral-400 hover:border-white/30 disabled:opacity-50"
            disabled={busy}
            onClick={() => {
              setQuestion(ex);
              ask(ex);
            }}
          >
            {ex}
          </button>
        ))}
      </div>

      {steps.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-neutral-400">Agent steps</h2>
          {steps.map((s, i) => (
            <div key={i} className={`rounded-md border px-3 py-2 text-sm ${stepStyle[s.kind]}`}>
              {s.text}
            </div>
          ))}
        </section>
      )}

      {summary && (
        <section className="rounded-md border border-white/10 p-4">
          <h2 className="mb-2 text-sm font-medium text-neutral-400">Answer</h2>
          <p className="text-white">{summary}</p>
          {assumptions && <p className="mt-2 text-sm text-neutral-500">{assumptions}</p>}
          {chart && (
            <p className="mt-3 font-mono text-xs text-neutral-500">
              chart: {chart.type}
              {chart.x ? ` · x=${chart.x}` : ""}
              {chart.y.length ? ` · y=${chart.y.join(", ")}` : ""} · “{chart.title}”
            </p>
          )}
        </section>
      )}

      {result && (
        <section className="overflow-x-auto rounded-md border border-white/10">
          <table className="w-full text-left text-sm">
            <thead className="bg-white/5 text-neutral-400">
              <tr>
                {result.columns.map((c) => (
                  <th key={c} className="px-3 py-2 font-medium">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.slice(0, 50).map((row, i) => (
                <tr key={i} className="border-t border-white/5">
                  {row.map((v, j) => (
                    <td key={j} className="px-3 py-1.5 tabular-nums">{formatCell(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {sql && (
        <details className="rounded-md border border-white/10 p-3 text-sm">
          <summary className="cursor-pointer text-neutral-400">Final SQL</summary>
          <pre className="mt-2 whitespace-pre-wrap font-mono text-neutral-300">{sql}</pre>
        </details>
      )}

      {done && (
        <p className="text-xs text-neutral-500">
          {done.llm_calls} LLM calls · ${done.cost_usd.toFixed(4)} · {(done.elapsed_ms / 1000).toFixed(1)}s
        </p>
      )}
    </main>
  );
}
