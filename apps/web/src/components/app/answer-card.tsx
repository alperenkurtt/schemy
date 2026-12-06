"use client";

import { AlertCircle, Check, ChevronRight, Info, LoaderCircle, X } from "lucide-react";
import { useState } from "react";

import type { Step, Turn } from "@/lib/turn";
import { ResultChart } from "./result-chart";
import { ResultTable } from "./result-table";
import { SqlBlock } from "./sql-block";

function StepIcon({ status }: { status: "running" | "ok" | "error" }) {
  if (status === "running") return <LoaderCircle size={14} className="animate-spin text-faint" />;
  if (status === "ok") return <Check size={14} className="text-good" />;
  return <X size={14} className="text-bad" />;
}

function StepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  if (step.kind === "report") {
    return (
      <li className="flex items-center gap-2 py-1 text-sm text-muted">
        <StepIcon status={step.status} />
        {step.status === "running" ? "Writing the answer" : "Wrote the answer"}
      </li>
    );
  }
  const label = step.status === "running" ? "Running a query" : step.status === "ok" ? "Ran a query" : "Query failed";
  const detail = step.status === "ok" ? `${step.rows?.toLocaleString("en-US")} rows · ${step.ms} ms` : "";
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
        <ChevronRight size={12} className={`text-faint transition ${open ? "rotate-90" : ""}`} />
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

function Pill({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  const cls = "inline-flex items-center gap-1 rounded-full bg-elevated px-3 py-1.5 text-[13px] text-muted";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:bg-hover hover:text-text`}>
      {children}
    </button>
  ) : (
    <span className={cls}>{children}</span>
  );
}

type Tab = "chart" | "table" | "sql";
const TAB_LABEL: Record<Tab, string> = { chart: "Chart", table: "Table", sql: "SQL" };

export function AnswerCard({ turn }: { turn: Turn }) {
  const running = turn.status === "running";
  const [showSteps, setShowSteps] = useState(false);
  const hasChart = !!turn.chart && turn.chart.type !== "table" && !!turn.result?.rows.length;
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab: Tab = picked ?? (hasChart ? "chart" : "table");
  const tabs: Tab[] = [...(hasChart ? (["chart"] as Tab[]) : []), "table", "sql"];
  const queries = turn.steps.filter((s) => s.kind === "query").length;

  return (
    <article className="animate-fade-up">
      <h1 className="text-3xl leading-tight font-semibold tracking-[-0.035em] text-text sm:text-4xl">{turn.question}</h1>

      {running ? (
        <div className="mt-6">
          <div className="flex items-center gap-3 text-[15px] text-muted">
            <span className="thinking-dots inline-flex gap-1">
              <i />
              <i />
              <i />
            </span>
            {turn.steps.length === 0 ? "Reading the data" : "Working on it"}
          </div>
          {turn.steps.length > 0 && (
            <ol className="mt-3 ml-1 border-l border-line pl-4">
              {turn.steps.map((s, i) => (
                <StepRow key={i} step={s} />
              ))}
            </ol>
          )}
        </div>
      ) : (
        turn.done && (
          <div className="mt-4 flex flex-wrap gap-2">
            {queries === 0 ? (
              <Pill>No query needed</Pill>
            ) : (
              <Pill onClick={() => setShowSteps((o) => !o)}>
                {queries} {queries === 1 ? "query" : "queries"}
                <ChevronRight size={12} className={`transition ${showSteps ? "rotate-90" : ""}`} />
              </Pill>
            )}
            <Pill>{(turn.done.elapsed_ms / 1000).toFixed(1)}s</Pill>
            {turn.done.llm_calls > 0 && <Pill>${turn.done.cost_usd.toFixed(4)}</Pill>}
          </div>
        )
      )}

      {!running && showSteps && (
        <ol className="mt-4 ml-1 border-l border-line pl-4">
          {turn.steps.map((s, i) => (
            <StepRow key={i} step={s} />
          ))}
        </ol>
      )}

      {turn.error && (
        <div className="mt-6 flex items-start gap-2 rounded-2xl bg-bad/5 px-4 py-3 text-sm text-bad">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> {turn.error}
        </div>
      )}

      {turn.unanswerable && (
        <div className="mt-6 flex items-start gap-2 rounded-2xl bg-elevated px-4 py-3 text-[15px] text-muted">
          <Info size={16} className="mt-1 shrink-0" /> {turn.unanswerable}
        </div>
      )}

      {turn.summary && <p className="mt-7 max-w-3xl text-lg leading-relaxed text-text sm:text-[19px]">{turn.summary}</p>}

      {turn.result && turn.assumptions && (
        <p className="mt-3 flex max-w-3xl items-start gap-2 text-sm text-faint">
          <Info size={14} className="mt-0.5 shrink-0" /> {turn.assumptions}
        </p>
      )}

      {turn.result && (
        <div className="mt-7 rounded-3xl border border-line p-5 sm:p-6">
          <div role="tablist" className="mb-5 inline-flex rounded-full bg-elevated p-1">
            {tabs.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                type="button"
                onClick={() => setPicked(t)}
                className={`rounded-full px-4 py-1.5 text-[13px] transition ${
                  tab === t ? "bg-surface font-medium text-text shadow-sm" : "text-muted hover:text-text"
                }`}
              >
                {TAB_LABEL[t]}
              </button>
            ))}
          </div>
          {tab === "chart" && turn.chart && <ResultChart spec={turn.chart} result={turn.result} />}
          {tab === "table" && <ResultTable result={turn.result} fileName="schemy-result" />}
          {tab === "sql" && turn.sql && <SqlBlock sql={turn.sql} />}
        </div>
      )}
    </article>
  );
}
