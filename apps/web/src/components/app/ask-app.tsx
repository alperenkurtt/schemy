"use client";

import { ArrowLeft, CircleHelp, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Logo } from "@/components/logo";
import {
  deleteDataset,
  getDatasetSchema,
  NotFoundError,
  SERVER_DOWN,
  streamAsk,
  UPLOAD_GONE,
  type DatasetSchema,
} from "@/lib/api";
import { loadUploads, SAMPLE_DATASETS, saveUploads, type DatasetRef } from "@/lib/my-datasets";
import { applyEvent, newTurn, type Turn } from "@/lib/turn";
import { AnswerCard } from "./answer-card";
import { Composer } from "./composer";
import { Home } from "./home";
import { Sidebar } from "./sidebar";
import { UploadDialog } from "./upload-dialog";

const DEFAULT_DATASET = SAMPLE_DATASETS[0].id;
// The free backend sleeps when idle: keep retrying the first request for about a minute.
const WAKE_RETRY_MS = 5000;
const WAKE_RETRIES = 12;

/** One chat: the first question starts it, follow-ups are added to it. */
type Chat = { id: string; datasetId: string; turns: Turn[] };

export function AskApp() {
  const [uploads, setUploads] = useState<DatasetRef[]>([]);
  const [activeId, setActiveId] = useState(DEFAULT_DATASET);
  // null = the start screen; asking there opens a new chat.
  const [chatId, setChatId] = useState<string | null>(null);
  const [schemas, setSchemas] = useState<Record<string, DatasetSchema>>({});
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [waking, setWaking] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const retries = useRef(0);
  // A message about an upload that was dropped from the list.
  const [notice, setNotice] = useState<string | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [showUpload, setShowUpload] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const requested = useRef(new Set<string>());
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const datasets = useMemo(() => [...SAMPLE_DATASETS, ...uploads], [uploads]);
  const active = datasets.find((d) => d.id === activeId) ?? SAMPLE_DATASETS[0];
  const chat = chats.find((c) => c.id === chatId) ?? null;
  const turns = chat?.turns ?? [];
  const busy = chats.some((c) => c.turns.at(-1)?.status === "running");

  // localStorage only exists in the browser, so the list is read after mounting.
  useEffect(() => setUploads(loadUploads()), []);

  const forget = useCallback((id: string) => {
    setUploads((list) => {
      const next = list.filter((d) => d.id !== id);
      saveUploads(next);
      return next;
    });
    setChats((all) => all.filter((c) => c.datasetId !== id));
    setSchemas((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
    setActiveId((current) => (current === id ? DEFAULT_DATASET : current));
  }, []);

  // Load the active dataset's tables once (an upload's example question uses the first table).
  useEffect(() => {
    if (requested.current.has(active.id)) return;
    requested.current.add(active.id);
    setSchemaError(null);
    getDatasetSchema(active.id)
      .then((s) => {
        retries.current = 0;
        setWaking(false);
        setSchemas((all) => ({ ...all, [s.id]: s }));
      })
      .catch((e) => {
        requested.current.delete(active.id);
        // An upload the server no longer has (deleted or expired): drop it from the list and say why.
        if (e instanceof NotFoundError && !active.sample) {
          setWaking(false);
          setNotice(`“${active.name}” was removed. ${UPLOAD_GONE}`);
          forget(active.id);
        } else if (retries.current < WAKE_RETRIES) {
          retries.current += 1;
          setWaking(true);
          setTimeout(() => setRetryTick((t) => t + 1), WAKE_RETRY_MS);
        } else {
          setWaking(false);
          setSchemaError(SERVER_DOWN);
        }
      });
  }, [active.id, active.sample, active.name, forget, retryTick]);

  // Follow the newest answer as it streams in.
  const last = turns.at(-1);
  useEffect(() => {
    if (chatId) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chatId, turns.length, last?.steps.length, last?.result, last?.summary]);

  async function ask(question: string) {
    if (busy) return;
    const datasetId = chat?.datasetId ?? active.id;
    const id = chat?.id ?? crypto.randomUUID();
    const turn = newTurn(question);
    const update = (fn: (t: Turn) => Turn) =>
      setChats((all) =>
        all.map((c) => (c.id === id ? { ...c, turns: c.turns.map((t) => (t.id === turn.id ? fn(t) : t)) } : c)),
      );
    setChats((all) =>
      all.some((c) => c.id === id)
        ? all.map((c) => (c.id === id ? { ...c, turns: [...c.turns, turn] } : c))
        : [...all, { id, datasetId, turns: [turn] }],
    );
    setChatId(id);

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
    requested.current.add(s.id);
    setUploads((list) => {
      const next = [...list, ref];
      saveUploads(next);
      return next;
    });
    setSchemas((all) => ({ ...all, [s.id]: s }));
    setActiveId(s.id);
    setChatId(null);
    setNotice(null);
    setShowUpload(false);
  }

  function goHome() {
    setChatId(null);
    scrollRef.current?.scrollTo({ top: 0 });
  }

  function select(id: string) {
    setActiveId(id);
    setChatId(null);
    setNotice(null);
  }

  function open(c: Chat) {
    setActiveId(c.datasetId);
    setChatId(c.id);
  }

  const stop = () => abortRef.current?.abort();
  const showingAnswers = turns.length > 0;

  // Newest chats first, across all datasets; each is named after its first question.
  const recent = chats
    .slice(-12)
    .reverse()
    .map((c) => ({ id: c.id, title: c.turns[0].question }));

  return (
    <div className="flex h-dvh bg-elevated">
      <Sidebar
        datasets={datasets}
        activeId={active.id}
        recent={recent}
        currentChat={chatId}
        onHome={goHome}
        onSelect={select}
        onDelete={remove}
        onUpload={() => setShowUpload(true)}
        onRecent={(id) => {
          const c = chats.find((x) => x.id === id);
          if (c) open(c);
        }}
      />

      <main className="flex min-w-0 flex-1 flex-col md:py-3.5 md:pr-3.5">
        {/* Small screens: no sidebar, so the dataset picker sits on top. */}
        <header className="flex h-14 shrink-0 items-center gap-3 px-4 md:hidden">
          <button type="button" onClick={goHome} aria-label="Home">
            <Logo />
          </button>
          <Link href="/how-it-works" aria-label="How it works" className="ml-auto text-muted hover:text-text">
            <CircleHelp size={18} />
          </Link>
          <select
            value={active.id}
            onChange={(e) => select(e.target.value)}
            aria-label="Dataset"
            className="max-w-44 truncate rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-text"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.sample ? `${d.name} (sample)` : d.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Upload your data"
            onClick={() => setShowUpload(true)}
            className="grid h-8 w-8 place-items-center rounded-full bg-ink text-ink-fg"
          >
            <Plus size={15} />
          </button>
        </header>

        <div
          ref={scrollRef}
          className="relative flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface md:rounded-[20px] md:border md:border-line"
        >
          {showingAnswers ? (
            <>
              <div className="mx-auto w-full max-w-4xl flex-1 px-6 pt-6 pb-16 sm:px-10">
                <button
                  type="button"
                  onClick={goHome}
                  className="inline-flex items-center gap-1.5 py-2 text-sm text-muted hover:text-text"
                >
                  <ArrowLeft size={15} /> {active.name}
                </button>
                <div className="mt-6 space-y-20">
                  {turns.map((t) => (
                    <AnswerCard key={t.id} turn={t} />
                  ))}
                </div>
                <div ref={bottomRef} />
              </div>
              <div className="sticky bottom-0 bg-gradient-to-t from-surface from-40% to-transparent px-6 pt-10 pb-6">
                <div className="mx-auto max-w-2xl">
                  <Composer busy={busy} onAsk={ask} onStop={stop} placeholder="Ask a follow-up…" size="compact" />
                </div>
              </div>
            </>
          ) : (
            <Home
              active={active}
              schema={schemas[active.id]}
              schemaError={schemaError}
              waking={waking}
              notice={notice}
              busy={busy}
              onAsk={ask}
              onStop={stop}
            />
          )}
        </div>
      </main>

      {showUpload && <UploadDialog onClose={() => setShowUpload(false)} onUploaded={uploaded} />}
    </div>
  );
}
