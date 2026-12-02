// Talking to the FastAPI backend. Everything goes through the same-origin
// /api proxy (see next.config.ts).

export type ChartSpec = {
  type: "bar" | "line" | "number" | "table";
  x: string | null;
  y: string[];
  title: string;
};

export type QueryResult = {
  columns: string[];
  column_types: string[];
  rows: unknown[][];
  truncated: boolean;
  elapsed_ms: number;
};

export type DoneInfo = {
  ok: boolean;
  sql: string | null;
  assumptions: string;
  llm_calls: number;
  cost_usd: number;
  elapsed_ms: number;
};

/** The events of POST /ask, in the order they can arrive. */
export type AskEvent =
  | { event: "start"; data: { model: string } }
  | { event: "sql"; data: { sql: string } }
  | { event: "sql_result"; data: { sql: string; rows: number; truncated: boolean; elapsed_ms: number } }
  | { event: "sql_error"; data: { sql: string; error: string } }
  | { event: "answer"; data: { sql: string | null; assumptions: string } }
  | { event: "result"; data: QueryResult }
  | { event: "report_start"; data: Record<string, never> }
  | { event: "report"; data: { summary: string; chart: ChartSpec; chart_source: string } }
  | { event: "error"; data: { message: string } }
  | { event: "done"; data: DoneInfo };

export type DatasetSchema = {
  name: string;
  tables: {
    name: string;
    row_count: number;
    columns: { name: string; type: string }[];
  }[];
};

export async function getDatasetSchema(name: string, signal?: AbortSignal): Promise<DatasetSchema> {
  const res = await fetch(`/api/datasets/${encodeURIComponent(name)}`, { signal });
  if (!res.ok) throw new Error(`Could not load the dataset (${res.status}).`);
  return res.json();
}

/**
 * POST a question and read the Server-Sent Events stream
 * (EventSource only supports GET, so the stream is parsed by hand).
 */
export async function streamAsk(
  question: string,
  dataset: string,
  onEvent: (e: AskEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, dataset }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    const detail = typeof body?.detail === "string" ? body.detail : null;
    throw new Error(detail ?? `The request failed (${res.status}).`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let end;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = block.match(/^data: (.*)$/m)?.[1];
      if (event && data) onEvent({ event, data: JSON.parse(data) } as AskEvent);
    }
  }
}
