"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Logo } from "@/components/logo";
import { streamAsk } from "@/lib/api";
import { applyEvent, newTurn, type Turn } from "@/lib/turn";
import { AnswerCard } from "./answer-card";
import { Composer } from "./composer";
import { Sidebar } from "./sidebar";

const DATASET = "northwind";

const EXAMPLES = [
  { lang: "EN", text: "Which 5 products brought in the most revenue?" },
  { lang: "TR", text: "Bu yıl en çok sipariş veren 3 müşteri kim?" },
  { lang: "DE", text: "Wie hat sich der Umsatz pro Jahr entwickelt?" },
  { lang: "TR", text: "Deniz ürünleri kategorisinde kaç ürün var?" },
];

function EmptyState({ onAsk }: { onAsk: (q: string) => void }) {
  return (
    <div className="animate-fade-up mx-auto flex max-w-2xl flex-col items-center pt-[12vh] text-center">
      <h1 className="text-3xl font-semibold tracking-tight text-text">Ask Northwind anything</h1>
      <p className="mt-3 max-w-md text-muted">
        A sample database of a food trading company — customers, orders, products and employees.
        Ask in any language; you get the answer, a chart and the SQL behind it.
      </p>
      <div className="mt-8 grid w-full gap-2 sm:grid-cols-2">
        {EXAMPLES.map((ex) => (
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
  const [turns, setTurns] = useState<Turn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const busy = turns.at(-1)?.status === "running";

  // Follow the newest answer as it streams in.
  const last = turns.at(-1);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, last?.steps.length, last?.result, last?.summary]);

  async function ask(question: string) {
    if (busy) return;
    const turn = newTurn(question);
    const update = (fn: (t: Turn) => Turn) =>
      setTurns((all) => all.map((t) => (t.id === turn.id ? fn(t) : t)));
    setTurns((all) => [...all, turn]);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await streamAsk(question, DATASET, (e) => update((t) => applyEvent(t, e)), ctrl.signal);
      // A stream that ends without "done" (e.g. the server crashed) must not spin forever.
      update((t) => (t.status === "running" ? { ...t, status: "failed", error: t.error ?? "The answer was cut off." } : t));
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      update((t) => ({ ...t, status: "failed", error: stopped ? "Stopped." : (e as Error).message }));
    } finally {
      abortRef.current = null;
    }
  }

  return (
    <div className="flex h-dvh">
      <Sidebar dataset={DATASET} />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center border-b border-line px-4 md:hidden">
          <Link href="/">
            <Logo />
          </Link>
          <span className="ml-auto text-xs capitalize text-faint">{DATASET} · sample</span>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-8">
            {turns.length === 0 ? (
              <EmptyState onAsk={ask} />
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
    </div>
  );
}
