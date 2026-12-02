"use client";

import { FileSpreadsheet, LoaderCircle, UploadCloud, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { uploadDataset, type DatasetSchema } from "@/lib/api";

// Mirrors the server limits (apps/api/src/api/ingest.py); the server checks again.
const MAX_FILE_MB = 25;
const MAX_TOTAL_MB = 50;
const MAX_FILES = 10;
const ACCEPT = ".csv,.tsv,.txt,.xlsx,.parquet,.sqlite,.sqlite3,.db";
const MB = 1024 * 1024;

function formatSize(bytes: number) {
  return bytes < MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / MB).toFixed(1)} MB`;
}

function checkFiles(files: File[]): string | null {
  if (files.length > MAX_FILES) return `Upload at most ${MAX_FILES} files at once.`;
  const old = files.find((f) => f.name.toLowerCase().endsWith(".xls"));
  if (old) return `${old.name}: old .xls files are not supported. Save it as .xlsx and try again.`;
  const big = files.find((f) => f.size > MAX_FILE_MB * MB);
  if (big) return `${big.name} is larger than ${MAX_FILE_MB} MB.`;
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_MB * MB)
    return `A dataset can be at most ${MAX_TOTAL_MB} MB in total.`;
  return null;
}

type Phase = { kind: "idle" } | { kind: "uploading"; progress: number } | { kind: "converting" };

export function UploadDialog({
  onClose,
  onUploaded,
}: {
  onClose: () => void;
  onUploaded: (dataset: DatasetSchema) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<(() => void) | null>(null);
  const busy = phase.kind !== "idle";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const merged = [...files];
    for (const f of Array.from(list)) {
      if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
    }
    setFiles(merged);
    setError(checkFiles(merged));
    if (!nameTouched && merged[0]) setName(merged[0].name.replace(/\.[^.]+$/, ""));
  }

  function removeFile(i: number) {
    const next = files.filter((_, j) => j !== i);
    setFiles(next);
    setError(checkFiles(next));
    if (!nameTouched) setName(next[0]?.name.replace(/\.[^.]+$/, "") ?? "");
  }

  async function submit() {
    const problem = checkFiles(files);
    if (problem || files.length === 0) return setError(problem);
    setError(null);
    setPhase({ kind: "uploading", progress: 0 });
    const { promise, abort } = uploadDataset(files, name.trim(), (p) =>
      setPhase(p >= 1 ? { kind: "converting" } : { kind: "uploading", progress: p }),
    );
    abortRef.current = abort;
    try {
      onUploaded(await promise);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
      setPhase({ kind: "idle" });
    } finally {
      abortRef.current = null;
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-title"
        className="animate-fade-up w-full max-w-lg rounded-xl border border-line-strong bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="upload-title" className="font-medium text-text">
            Upload your data
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
            className="rounded p-1 text-faint hover:bg-hover hover:text-text disabled:opacity-30"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (!busy) addFiles(e.dataTransfer.files);
            }}
            className={`flex w-full flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center transition ${
              dragging ? "border-accent bg-accent-soft" : "border-line-strong hover:border-accent/60 hover:bg-hover"
            } disabled:pointer-events-none disabled:opacity-50`}
          >
            <UploadCloud size={24} className="text-accent" />
            <span className="text-sm text-text">Drop files here or click to choose</span>
            <span className="text-xs text-faint">
              CSV, TSV, Excel (.xlsx), Parquet or SQLite · up to {MAX_FILE_MB} MB per file, {MAX_TOTAL_MB} MB
              in total
            </span>
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />

          {files.length > 0 && (
            <ul className="space-y-1">
              {files.map((f, i) => (
                <li key={`${f.name}-${f.size}`} className="flex items-center gap-2 rounded-md bg-elevated px-3 py-1.5 text-sm">
                  <FileSpreadsheet size={14} className="shrink-0 text-faint" />
                  <span className="truncate text-text">{f.name}</span>
                  <span className="ml-auto shrink-0 text-xs tabular-nums text-faint">{formatSize(f.size)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    disabled={busy}
                    onClick={() => removeFile(i)}
                    className="rounded p-0.5 text-faint hover:text-text disabled:opacity-30"
                  >
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {files.length > 0 && (
            <label className="block">
              <span className="text-xs text-muted">Dataset name</span>
              <input
                value={name}
                maxLength={80}
                disabled={busy}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameTouched(true);
                }}
                className="mt-1 w-full rounded-md border border-line bg-bg px-3 py-1.5 text-sm text-text outline-none focus:border-accent/60"
              />
            </label>
          )}

          {error && <p className="rounded-md border border-bad/30 bg-bad/5 px-3 py-2 text-sm text-bad">{error}</p>}

          {phase.kind !== "idle" && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-muted">
                <LoaderCircle size={12} className="animate-spin text-accent" />
                {phase.kind === "uploading"
                  ? `Uploading… ${Math.round(phase.progress * 100)}%`
                  : "Reading and converting your files…"}
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-elevated">
                <div
                  className={`h-full bg-accent transition-all ${phase.kind === "converting" ? "animate-pulse" : ""}`}
                  style={{ width: `${phase.kind === "uploading" ? Math.round(phase.progress * 100) : 100}%` }}
                />
              </div>
            </div>
          )}

          <p className="text-xs text-faint">
            Each file becomes a table (each Excel sheet too). Only the schema, a data profile and at most
            50 result rows are sent to the language model.
          </p>
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={() => (busy ? abortRef.current?.() : onClose())}
            className="rounded-md px-3 py-1.5 text-sm text-muted hover:bg-hover hover:text-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy || files.length === 0 || !!checkFiles(files)}
            className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg transition hover:opacity-90 disabled:opacity-30"
          >
            Upload
          </button>
        </div>
      </div>
    </div>
  );
}
