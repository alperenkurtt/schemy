"use client";

import { ArrowUpRight, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Logo } from "@/components/logo";
import { deleteDataset, getDatasetSchema, NotFoundError, streamAsk, type DatasetSchema } from "@/lib/api";
import { formatRowCount } from "@/lib/format";
import { loadUploads, SAMPLE_DATASETS, saveUploads, type DatasetRef } from "@/lib/my-datasets";
import { applyEvent, newTurn, type Turn } from "@/lib/turn";
import { AnswerCard } from "./answer-card";
import { Composer } from "./composer";
import { Sidebar } from "./sidebar";
import { UploadDialog } from "./upload-dialog";

const DEFAULT_DATASET = SAMPLE_DATASETS[0].id;

type Example = { lang: string; text: string };

/** Credit line required by the data's license (e.g. CC BY 4.0). */
type Source = { author: string; url?: string; license: string; licenseUrl: string; changes?: string };

const SAMPLE_INFO: Record<string, { description: string; examples: Example[]; source?: Source }> = {
  northwind: {
    description: "A sample database of a food trading company — customers, orders, products and employees.",
    examples: [
      { lang: "EN", text: "Which 5 products brought in the most revenue?" },
      { lang: "TR", text: "Bu yıl en çok sipariş veren 3 müşteri kim?" },
      { lang: "DE", text: "Wie hat sich der Umsatz pro Jahr entwickelt?" },
      { lang: "TR", text: "Deniz ürünleri kategorisinde kaç ürün var?" },
    ],
  },
  outdoor: {
    description:
      "A synthetic online outdoor-gear store, 2024–2026 — customers in 12 countries, orders, payments, shipments and returns.",
    examples: [
      { lang: "EN", text: "What is this data about?" },
      { lang: "TR", text: "Aylık ciro nasıl değişti?" },
      { lang: "EN", text: "Which product categories are returned most often?" },
      { lang: "TR", text: "Hangi satış kanalı en çok gelir getiriyor?" },
    ],
    source: {
      author: "GenerateRealData",
      url: "https://www.kaggle.com/datasets/generaterealdata/synthetic-ecommerce-database",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      changes: "CSV files converted to Parquet",
    },
  },
};

const ASK_HINT = "Ask in any language; you get the answer, a chart and the SQL behind it.";

function uploadExamples(schema: DatasetSchema | null) {
  const first = schema?.tables[0]?.name;
  return [
    { lang: "EN", text: "How many rows does each table have?" },
    ...(first ? [{ lang: "EN", text: `Show 10 example rows from ${first}` }] : []),
  ];
}

function SourceLine({ source }: { source: Source }) {
  const link = "underline decoration-line underline-offset-2 hover:text-muted";
  return (
    <p className="mt-2 text-xs text-faint">
      Data:{" "}
      {source.url ? (
        <a href={source.url} target="_blank" rel="noreferrer" className={link}>
          {source.author}
        </a>
      ) : (
        source.author
      )}{" "}
      ·{" "}
      <a href={source.licenseUrl} target="_blank" rel="noreferrer" className={link}>
        {source.license}
      </a>
      {source.changes && ` · ${source.changes}`}
    </p>
  );
}

function EmptyState({
  dataset,
  schema,
  onAsk,
}: {
  dataset: DatasetRef;
  schema: DatasetSchema | null;
  onAsk: (q: string) => void;
}) {
  const info = SAMPLE_INFO[dataset.id];
  const examples = info ? info.examples : uploadExamples(schema);
  const rows = schema?.tables.reduce((n, t) => n + t.row_count, 0) ?? 0;
  return (
    <div className="animate-fade-up mx-auto flex max-w-2xl flex-col items-center pt-[12vh] text-center">
      <h1 className="text-3xl font-semibold tracking-tight text-text">Ask {dataset.name} anything</h1>
      <p className="mt-3 max-w-md text-muted">
        {info
          ? `${info.description} ${ASK_HINT}`
          : schema
            ? `${schema.tables.length} ${schema.tables.length === 1 ? "table" : "tables"} · ${formatRowCount(rows)} rows. ${ASK_HINT}`
            : ASK_HINT}
      </p>
      {info?.source && <SourceLine source={info.source} />}
      {!dataset.sample && schema && (
        <div className="mt-4 flex max-w-xl flex-wrap justify-center gap-1.5">
          {schema.tables.map((t) => (
            <span key={t.name} className="rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-muted">
              {t.name}
            </span>
          ))}
        </div>
      )}
      <div className="mt-8 grid w-full gap-2 sm:grid-cols-2">
        {examples.map((ex) => (
          <button
            key={ex.text}
            type="button"
            onClick={() => onAsk(ex.text)}
            className="group flex items-start gap-3 rounded-lg border border-line bg-surface p-3 text-left text-sm text-muted transition hover:border-line-strong hover:text-text"
          >
            <span className="mt-0.5 rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-faint">
              {ex.lang}
            </span>
            <span className="flex-1">{ex.text}</span>
            <ArrowUpRight size={14} className="mt-0.5 text-faint opacity-0 transition group-hover:opacity-100" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function AskApp() {
  const [uploads, setUploads] = useState<DatasetRef[]>([]);
  const [activeId, setActiveId] = useState(DEFAULT_DATASET);
  const [schemas, setSchemas] = useState<Record<string, DatasetSchema>>({});
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [turnsBy, setTurnsBy] = useState<Record<string, Turn[]>>({});
  const [showUpload, setShowUpload] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const datasets = [...SAMPLE_DATASETS, ...uploads];
  const active = datasets.find((d) => d.id === activeId) ?? SAMPLE_DATASETS[0];
  const schema = schemas[active.id] ?? null;
  const turns = turnsBy[active.id] ?? [];
  const busy = Object.values(turnsBy).some((ts) => ts.at(-1)?.status === "running");

  // localStorage only exists in the browser, so the list is read after mounting.
  useEffect(() => setUploads(loadUploads()), []);

  const forget = useCallback((id: string) => {
    setUploads((list) => {
      const next = list.filter((d) => d.id !== id);
      saveUploads(next);
      return next;
    });
    const without = <T,>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id));
    setTurnsBy(without);
    setSchemas(without);
    setActiveId((current) => (current === id ? DEFAULT_DATASET : current));
  }, []);

  // Load the active dataset's tables (once per dataset).
  useEffect(() => {
    if (schemas[active.id]) return;
    const ctrl = new AbortController();
    setSchemaError(null);
    getDatasetSchema(active.id, ctrl.signal)
      .then((s) => setSchemas((all) => ({ ...all, [s.id]: s })))
      .catch((e) => {
        if (e.name === "AbortError") return;
        // An upload the server no longer has (deleted or expired): drop it from the list.
        if (e instanceof NotFoundError && !active.sample) forget(active.id);
        else setSchemaError("Could not load the tables.");
      });
    return () => ctrl.abort();
  }, [active.id, active.sample, schemas, forget]);

  // Follow the newest answer as it streams in.
  const last = turns.at(-1);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, last?.steps.length, last?.result, last?.summary]);

  async function ask(question: string) {
    if (busy) return;
    const datasetId = active.id;
    const turn = newTurn(question);
    const update = (fn: (t: Turn) => Turn) =>
      setTurnsBy((all) => ({
        ...all,
        [datasetId]: (all[datasetId] ?? []).map((t) => (t.id === turn.id ? fn(t) : t)),
      }));
    setTurnsBy((all) => ({ ...all, [datasetId]: [...(all[datasetId] ?? []), turn] }));

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await streamAsk(question, datasetId, (e) => update((t) => applyEvent(t, e)), ctrl.signal);
      // A stream that ends without "done" (e.g. the server crashed) must not spin forever.
      update((t) =>
        t.status === "running" ? { ...t, status: "failed", error: t.error ?? "The answer was cut off." } : t,
      );
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      update((t) => ({ ...t, status: "failed", error: stopped ? "Stopped." : (e as Error).message }));
    } finally {
      abortRef.current = null;
    }
  }

  async function remove(id: string) {
    try {
      await deleteDataset(id);
      forget(id);
    } catch (e) {
      setSchemaError((e as Error).message);
    }
  }

  function uploaded(s: DatasetSchema) {
    const ref = { id: s.id, name: s.name, sample: false };
    setUploads((list) => {
      const next = [...list, ref];
      saveUploads(next);
      return next;
    });
    setSchemas((all) => ({ ...all, [s.id]: s }));
    setActiveId(s.id);
    setShowUpload(false);
  }

  return (
    <div className="flex h-dvh">
      <Sidebar
        datasets={datasets}
        activeId={active.id}
        schema={schema}
        schemaError={schemaError}
        onSelect={setActiveId}
        onDelete={remove}
        onUpload={() => setShowUpload(true)}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4 md:hidden">
          <Link href="/">
            <Logo />
          </Link>
          <select
            value={active.id}
            onChange={(e) => setActiveId(e.target.value)}
            aria-label="Dataset"
            className="ml-auto max-w-40 truncate rounded-md border border-line bg-surface px-2 py-1 text-sm text-text"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Upload your data"
            onClick={() => setShowUpload(true)}
            className="rounded-md border border-line p-1.5 text-muted"
          >
            <Plus size={14} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-8">
            {turns.length === 0 ? (
              <EmptyState dataset={active} schema={schema} onAsk={ask} />
            ) : (
              <div className="space-y-12">
                {turns.map((t) => (
                  <AnswerCard key={t.id} turn={t} />
                ))}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        <div className="shrink-0 px-4 pb-4">
          <div className="mx-auto w-full max-w-3xl">
            <Composer busy={busy} onAsk={ask} onStop={() => abortRef.current?.abort()} />
            <p className="mt-2 text-center text-[11px] text-faint">
              Only the schema, a data profile and at most 50 result rows are sent to the language model.
            </p>
          </div>
        </div>
      </main>

      {showUpload && <UploadDialog onClose={() => setShowUpload(false)} onUploaded={uploaded} />}
    </div>
  );
}
