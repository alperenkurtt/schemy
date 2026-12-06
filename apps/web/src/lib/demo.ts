// Pre-recorded demo answers (built by apps/api/scripts/build_demo.py).
// Asking one of these questions replays the saved events instead of calling the
// API: no LLM cost, and it works while asking is switched off on the server.

import type { AskEvent } from "./api";
import recorded from "./demo-answers.json";

type DemoAnswer = { dataset: string; question: string; events: AskEvent[] };

const answers = recorded.answers as unknown as DemoAnswer[];

const normalize = (q: string) =>
  q
    .trim()
    .toLowerCase()
    .replace(/[\s?.!]+$/, "")
    .replace(/\s+/g, " ");

export function findDemo(dataset: string, question: string): AskEvent[] | null {
  const q = normalize(question);
  return answers.find((a) => a.dataset === dataset && normalize(a.question) === q)?.events ?? null;
}

// Short pauses so the agent's steps are still visible, without the real wait.
const PAUSE_MS: Partial<Record<AskEvent["event"], number>> = {
  sql: 350,
  sql_result: 250,
  sql_error: 250,
  answer: 300,
  report_start: 150,
  report: 600,
};

export async function replayDemo(events: AskEvent[], onEvent: (e: AskEvent) => void, signal?: AbortSignal) {
  for (const e of events) {
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS[e.event] ?? 0));
    if (signal?.aborted) throw new DOMException("Stopped.", "AbortError");
    onEvent(e);
  }
}
