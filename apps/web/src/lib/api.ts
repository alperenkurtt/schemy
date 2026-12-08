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
  | { event: "answer"; data: { sql: string | null; assumptions: string; answer?: string | null } }
  | { event: "result"; data: QueryResult }
  | { event: "report_start"; data: Record<string, never> }
  | { event: "report"; data: { summary: string; chart: ChartSpec; chart_source: string } }
  | { event: "error"; data: { message: string } }
  | { event: "done"; data: DoneInfo };

export type DatasetSchema = {
  id: string;
  name: string;
  sample: boolean;
  tables: {
    name: string;
    row_count: number;
    columns: { name: string; type: string }[];
  }[];
};

/** Shown when the backend does not answer: the free Render plan sleeps when idle. */
export const SERVER_DOWN =
  "The server is not responding. On the free plan it sleeps when idle and needs up to a minute to wake up. Please try again shortly.";

export const UPLOAD_GONE =
  "This dataset is no longer on the server: uploads on the free server are cleared when it restarts. Upload the file again to keep asking.";

async function errorMessage(res: Response) {
  const body = await res.json().catch(() => null);
  if (typeof body?.detail === "string") return body.detail;
  // No message from the backend: the proxy could not reach it (asleep, restarting or down).
  return res.status >= 500 ? SERVER_DOWN : `The request failed (${res.status}).`;
}

/** fetch() itself rejects when the network or the proxy is unreachable. */
async function send(input: string, init?: RequestInit) {
  try {
    return await fetch(input, init);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new Error(SERVER_DOWN);
  }
}

export class NotFoundError extends Error {}

export async function getDatasetSchema(id: string, signal?: AbortSignal) {
  const res = await send(`/api/datasets/${encodeURIComponent(id)}`, { signal });
  if (res.status === 404) throw new NotFoundError("Dataset not found.");
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as DatasetSchema;
}

/**
 * Upload files as a new dataset. Uses XMLHttpRequest because fetch can't report
 * upload progress. `onProgress` gets 0..1 while bytes are sent; after that the
 * server is still converting the files until the promise resolves.
 */
export function uploadDataset(
  files: File[],
  name: string,
  onProgress: (fraction: number) => void,
): { promise: Promise<DatasetSchema>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<DatasetSchema>((resolve, reject) => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    form.append("name", name);
    xhr.open("POST", "/api/datasets");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status === 201) return resolve(xhr.response as DatasetSchema);
      const detail = xhr.response?.detail;
      if (typeof detail === "string") return reject(new Error(detail));
      reject(new Error(xhr.status >= 500 || xhr.status === 0 ? SERVER_DOWN : `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error(SERVER_DOWN));
    xhr.onabort = () => reject(new DOMException("Upload cancelled.", "AbortError"));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

export async function deleteDataset(id: string): Promise<void> {
  const res = await send(`/api/datasets/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(await errorMessage(res));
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
  const res = await send("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, dataset }),
    signal,
  });
  if (res.status === 404) throw new NotFoundError(UPLOAD_GONE);
  if (!res.ok || !res.body) throw new Error(await errorMessage(res));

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
