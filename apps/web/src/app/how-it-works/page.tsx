import { ArrowLeft, ArrowRight, Check, Database, FileUp, MessageSquareText, Sparkles, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/logo";

const TITLE = "How it works · Schemy";
const DESCRIPTION = "How Schemy turns a question in any language into SQL, a chart and a short answer.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { type: "article", siteName: "Schemy", title: TITLE, description: DESCRIPTION, url: "/how-it-works" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const REPO = "https://github.com/alperenkurtt/schemy";

const PIPELINE = [
  {
    icon: FileUp,
    title: "Import",
    text: "CSV, Excel, Parquet or SQLite files become one DuckDB database. Every file and every sheet is a table.",
  },
  {
    icon: Database,
    title: "Profile",
    text: "Schemy reads the tables once: column types, value ranges, sample rows and the values of short text columns.",
  },
  {
    icon: Sparkles,
    title: "Write SQL",
    text: "A language model gets the question and the profile. It can run test queries, read errors and fix its own SQL.",
  },
  {
    icon: MessageSquareText,
    title: "Answer",
    text: "The result becomes a short answer in the question's language, a chart, a table and the SQL behind it.",
  },
];

// A real run on the Outdoor Store sample with GPT-6 Luna (2026-12-08); only line breaks added to the SQL.
const TRACE: { kind: "question" | "assumption" | "query" | "answer"; text: string; note?: string }[] = [
  { kind: "question", text: "Geçen yıl en çok sipariş hangi ayda geldi?", note: "“Which month had the most orders last year?”" },
  {
    kind: "assumption",
    text: "“Geçen yıl”ı, sipariş tarihindeki en güncel yıl olan 2026’ya göre bir önceki takvim yılı (2025) olarak yorumladım.",
    note: "The data ends in September 2026, so “last year” means 2025, not the calendar year.",
  },
  {
    kind: "query",
    text: `SELECT strftime("order_date", '%B') AS "ay", COUNT(*) AS "sipariş_sayısı"
FROM "orders"
WHERE "order_date" >= TIMESTAMP '2025-01-01' AND "order_date" < TIMESTAMP '2026-01-01'
GROUP BY date_trunc('month', "order_date"), strftime("order_date", '%B')
ORDER BY "sipariş_sayısı" DESC LIMIT 1`,
    note: "1 row · November | 4904",
  },
  { kind: "answer", text: "2025’te en çok sipariş Kasım ayında geldi; bu ay için 4.904 sipariş kaydedildi." },
];

const SAFETY = [
  "Only one read-only SELECT per query; files, network and extensions are switched off.",
  "Each query stops after 10 seconds, 1,000 rows or 256 MB of memory.",
  "The model sees at most 50 result rows, never the whole table.",
  "Uploads are stored under a random id and are never listed to anyone.",
];

// 50-question eval on Outdoor Store, 2026-12-08 (see the README for every run).
const MODELS = [
  { name: "GPT-6 Luna", id: "openai/gpt-6-luna", score: 50, cost: "$0.0002", time: "2.5 s", used: true },
  { name: "Qwen4 35B", id: "qwen/qwen4-35b-a3b", score: 50, cost: "$0.0003", time: "2.6 s" },
  { name: "DeepSeek V4.1 Flash", id: "deepseek/deepseek-v4.1-flash", score: 49, cost: "$0.0004", time: "3.1 s" },
  { name: "Claude Haiku 5.5", id: "anthropic/claude-haiku-5.5", score: 49, cost: "$0.0012", time: "3.0 s" },
];

const LIMITS = [
  "When several rows tie for the last place in a “top 10”, only some of them are shown.",
  "The answer language and “never invent numbers” are instructions to the model: they held in every test, but it can still slip.",
  "On the free server, uploaded files can disappear after a few hours.",
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-20">
      <h2 className="text-2xl font-semibold tracking-[-0.03em] text-text">{title}</h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Trace() {
  return (
    <ol className="space-y-3 rounded-2xl border border-line bg-elevated p-5 text-sm">
      {TRACE.map((step, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-0.5 w-20 shrink-0 text-xs text-faint">
            {{ question: "Question", assumption: "Assumption", query: "Query", answer: "Answer" }[step.kind]}
          </span>
          <div className="min-w-0 flex-1">
            {step.kind === "query" ? (
              <pre className="overflow-x-auto rounded-lg bg-surface px-3 py-2 font-mono text-[12.5px] leading-relaxed text-text">
                {step.text}
              </pre>
            ) : (
              <p className={step.kind === "answer" ? "font-medium text-text" : "text-text"}>{step.text}</p>
            )}
            {step.note && <p className="mt-1 text-xs text-muted">{step.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function HowItWorks() {
  return (
    <div className="min-h-dvh bg-surface">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 pt-6 sm:px-8">
        <Link href="/" aria-label="Schemy home">
          <Logo className="text-[17px]" />
        </Link>
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft size={15} /> Back to the app
        </Link>
      </header>

      <main className="animate-fade-up mx-auto max-w-3xl px-6 pt-16 pb-24 sm:px-8">
        <h1 className="text-4xl leading-[1.08] font-semibold tracking-[-0.045em] text-text sm:text-5xl">
          How Schemy works
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-muted">
          You ask a question about your data in any language. Schemy writes the SQL, runs it in a sandbox and explains
          the result. Nothing in it is built for one dataset: all it knows comes from reading your tables.
        </p>

        <Section title="From file to answer">
          <ol className="grid gap-3 sm:grid-cols-4">
            {PIPELINE.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="relative rounded-2xl border border-line p-4">
                <div className="flex items-center gap-2 text-sm font-medium text-text">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent-soft text-accent">
                    <Icon size={15} />
                  </span>
                  {title}
                </div>
                <p className="mt-3 text-[13px] leading-relaxed text-muted">{text}</p>
                {i < PIPELINE.length - 1 && (
                  <ArrowRight
                    size={14}
                    className="absolute top-1/2 -right-[11px] hidden -translate-y-1/2 text-faint sm:block"
                    aria-hidden
                  />
                )}
              </li>
            ))}
          </ol>
        </Section>

        <Section title="The agent at work">
          <p className="mb-5 text-muted">
            One real question, start to finish, with its cost: $0.0002 and about 5 seconds. Here one query was enough.
            For harder questions the model runs test queries first, and when a query fails, the error goes back to it
            so it can fix the SQL — up to 10 steps.
          </p>
          <Trace />
        </Section>

        <Section title="How accurate is it?">
          <p className="text-muted">
            50 questions with hand-checked answers, in Turkish, English, German and Spanish: counts and totals, joins
            across tables, “last month”, growth in percent, the top product in every category. A question passes when
            the model’s result has the same values as the hand-written query.
          </p>
          <div className="mt-6 overflow-x-auto rounded-2xl border border-line">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-faint">
                <tr className="border-b border-line">
                  <th className="px-3 py-3 sm:px-4 font-normal">Model</th>
                  <th className="px-3 py-3 sm:px-4 font-normal">Correct</th>
                  <th className="px-3 py-3 sm:px-4 font-normal">Cost / question</th>
                  <th className="hidden px-3 py-3 sm:px-4 font-normal sm:table-cell">Median time</th>
                </tr>
              </thead>
              <tbody>
                {MODELS.map((m) => (
                  <tr key={m.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-3 sm:px-4 whitespace-nowrap text-text">
                      {m.name}
                      {m.used && (
                        <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">in use</span>
                      )}
                    </td>
                    <td className="px-3 py-3 sm:px-4 text-text tabular-nums">{m.score}/50</td>
                    <td className="px-3 py-3 sm:px-4 text-muted tabular-nums">{m.cost}</td>
                    <td className="hidden px-3 py-3 sm:px-4 text-muted tabular-nums sm:table-cell">{m.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-sm text-muted">
            All four models got almost everything right, so Schemy uses the cheapest and fastest one. Its answers were
            also read by hand, since the test checks the numbers, not the wording.
          </p>
        </Section>

        <Section title="Safe by design">
          <ul className="space-y-2.5">
            {SAFETY.map((item) => (
              <li key={item} className="flex gap-2.5 text-muted">
                <Check size={16} className="mt-0.5 shrink-0 text-good" />
                {item}
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Known limits">
          <ul className="space-y-2.5">
            {LIMITS.map((item) => (
              <li key={item} className="flex gap-2.5 text-muted">
                <X size={16} className="mt-0.5 shrink-0 text-faint" />
                {item}
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Built with">
          <p className="text-muted">
            Next.js on Vercel · FastAPI on Render · DuckDB · models via OpenRouter. The code, the test questions and
            every decision behind them are on{" "}
            <a href={REPO} target="_blank" rel="noreferrer" className="text-text underline underline-offset-2">
              GitHub
            </a>
            .
          </p>
        </Section>

        <div className="mt-20 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full bg-ink px-6 py-3 text-sm font-medium text-ink-fg transition hover:opacity-90"
          >
            Ask your data <ArrowRight size={15} />
          </Link>
        </div>
      </main>
    </div>
  );
}
