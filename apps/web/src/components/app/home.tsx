"use client";

import { ArrowRight } from "lucide-react";

import type { DatasetSchema } from "@/lib/api";
import type { DatasetRef } from "@/lib/my-datasets";
import { SAMPLE_INFO, uploadExamples, type Source } from "@/lib/samples";
import { Composer } from "./composer";

function SourceLine({ source }: { source: Source }) {
  const link = "underline decoration-line-strong underline-offset-2 hover:text-muted";
  return (
    <p className="mt-5 text-xs text-faint">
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

/** The start view: headline, question field and example questions for the active dataset. */
export function Home({
  active,
  schema,
  schemaError,
  answers,
  busy,
  onAsk,
  onStop,
  onShowAnswers,
}: {
  active: DatasetRef;
  schema: DatasetSchema | undefined;
  schemaError: string | null;
  answers: number;
  busy: boolean;
  onAsk: (q: string) => void;
  onStop: () => void;
  onShowAnswers: () => void;
}) {
  const info = SAMPLE_INFO[active.id];
  const examples = info ? info.examples : uploadExamples(schema?.tables[0]?.name);

  return (
    <section className="animate-fade-up mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-16 text-center sm:px-8">
      <h1 className="text-5xl leading-[1.05] font-semibold tracking-[-0.045em] text-text sm:text-6xl">
        Ask your data.
        <br />
        <span className="text-faint">Get the answer.</span>
      </h1>
      <div className="mx-auto mt-9 w-full max-w-2xl">
        <Composer
          key={active.id}
          busy={busy}
          onAsk={onAsk}
          onStop={onStop}
          placeholder={`Ask ${active.name} anything…`}
          autoFocus
        />
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {examples.map((ex) => (
          <button
            key={ex.text}
            type="button"
            onClick={() => onAsk(ex.text)}
            className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:border-line-strong hover:text-text"
          >
            {ex.text}
          </button>
        ))}
        {answers > 0 && (
          <button
            type="button"
            onClick={onShowAnswers}
            className="inline-flex items-center gap-1.5 rounded-full bg-elevated px-4 py-2 text-sm text-text transition hover:bg-hover"
          >
            {answers} {answers === 1 ? "answer" : "answers"} <ArrowRight size={14} />
          </button>
        )}
      </div>
      {info?.source && <SourceLine source={info.source} />}
      {schemaError && <p className="mt-4 text-sm text-bad">{schemaError}</p>}
    </section>
  );
}
