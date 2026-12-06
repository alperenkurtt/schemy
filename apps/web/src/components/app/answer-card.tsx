"use client";

import { AlertCircle, Check, ChevronRight, Info, LoaderCircle, X } from "lucide-react";
import { useState } from "react";

import type { Step, Turn } from "@/lib/turn";
import { ResultChart } from "./result-chart";
import { ResultTable } from "./result-table";
import { SqlBlock } from "./sql-block";

function StepIcon({ status }: { status: "running" | "ok" | "error" }) {
  if (status === "running") return <LoaderCircle size={14} className="animate-spin text-accent" />;
  if (status === "ok") return <Check size={14} className="text-good" />;
  return <X size={14} className="text-bad" />;
}

function StepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  if (step.kind === "report") {
    return (
      <li className="flex items-center gap-2 py-1 text-sm text-muted">
        <StepIcon status={step.status} />
        {step.status === "running" ? "Writing the answer…" : "Wrote the answer"}
      </li>
    );
  }
  const label =
    step.status === "running" ? "Running a query…" : step.status === "ok" ? "Ran a query" : "Query failed";
  const detail =
    step.status === "ok"
      ? `${step.rows?.toLocaleString("en-US")} rows · ${step.ms} ms`
      : step.status === "error"
        ? "the agent reads the error and tries again"
        : "";
  return (
    <li className="py-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 text-left text-sm text-muted hover:text-text"
      >
        <StepIcon status={step.status} />
        <span>{label}</span>
        {detail && <span className="text-xs text-faint">{detail}</span>}
        <ChevronRight size={12} className={`ml-auto text-faint transition ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="mt-2 ml-6 space-y-2">
          <SqlBlock sql={step.sql} />
          {step.error && <p className="font-mono text-xs text-bad">{step.error}</p>}
        </div>
      )}
    </li>
  );
}

function Steps({ turn }: { turn: Turn }) {
  const running = turn.status === "running";
  const [open, setOpen] = useState(false);
  const expanded = running || open;
  if (turn.steps.length === 0 && running) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted">
        <LoaderCircle size={14} className="animate-spin text-accent" /> Reading the data…
      </div>
    );
  }
  const queries = turn.steps.filter((s) => s.kind === "query").length;
  const seconds = turn.done ? ` · ${(turn.done.elapsed_ms / 1000).toFixed(1)}s` : "";
  return (
    <div>
      {!running && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1 text-xs text-faint hover:text-muted"
        >
          <ChevronRight size={12} className={`transition ${expanded ? "rotate-90" : ""}`} />
          {queries === 0 ? "No query needed" : `${queries} ${queries === 1 ? "query" : "queries"}`}
          {seconds}
        </button>
      )}
      {expanded && (
        <ol className={`border-l border-line pl-3 ${running ? "" : "mt-2 ml-1.5"}`}>
          {turn.steps.map((s, i) => (
            <StepRow key={i} step={s} />
          ))}
        </ol>
      )}
    </div>
  );
}

type Tab = "chart" | "table" | "sql";

export function AnswerCard({ turn }: { turn: Turn }) {
  const hasChart = !!turn.chart && turn.chart.type !== "table" && !!turn.result?.rows.length;
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab: Tab = picked ?? (hasChart ? "chart" : "table");
  const tabs: Tab[] = [...(hasChart ? (["chart"] as Tab[]) : []), "table", "sql"];

  return (
    <article className="animate-fade-up space-y-4">
      <h2 className="text-lg font-medium leading-snug text-text">{turn.question}</h2>

      <Steps turn={turn} />

      {turn.error && (
        <div className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad/5 px-3 py-2 text-sm text-bad">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> {turn.error}
        </div>
      )}

      {turn.unanswerable && (
        <div className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-muted">
          <Info size={16} className="mt-0.5 shrink-0" /> {turn.unanswerable}
        </div>
      )}

      {turn.summary && <p className="leading-relaxed text-text">{turn.summary}</p>}

      {turn.result && turn.assumptions && (
        <p className="flex items-start gap-2 text-sm text-faint">
          <Info size={14} className="mt-0.5 shrink-0" /> {turn.assumptions}
        </p>
      )}

      {turn.result && (
        <div className="space-y-3">
          <div role="tablist" className="flex gap-1 border-b border-line">
            {tabs.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                type="button"
                onClick={() => setPicked(t)}
                className={`-mb-px border-b-2 px-3 py-1.5 text-sm capitalize transition ${
                  tab === t ? "border-accent text-text" : "border-transparent text-muted hover:text-text"
                }`}
              >
                {t === "sql" ? "SQL" : t}
              </button>
            ))}
          </div>
          {tab === "chart" && turn.chart && (
            <div className="rounded-lg border border-line bg-surface p-4">
              <ResultChart spec={turn.chart} result={turn.result} />
            </div>
          )}
          {tab === "table" && <ResultTable result={turn.result} fileName="schemy-result" />}
          {tab === "sql" && turn.sql && <SqlBlock sql={turn.sql} />}
        </div>
      )}

      {turn.done && turn.done.llm_calls > 0 && (
        <p className="text-xs text-faint">
          {turn.done.llm_calls} LLM calls · ${turn.done.cost_usd.toFixed(4)} ·{" "}
          {(turn.done.elapsed_ms / 1000).toFixed(1)}s
        </p>
      )}
    </article>
  );
}
