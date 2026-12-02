"use client";

import { ChevronRight, Database, Plus, Table2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ApiStatus } from "@/components/api-status";
import { Logo } from "@/components/logo";
import type { DatasetSchema } from "@/lib/api";
import { formatRowCount } from "@/lib/format";
import type { DatasetRef } from "@/lib/my-datasets";

function TableItem({ table }: { table: DatasetSchema["tables"][number] }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm text-muted hover:bg-hover hover:text-text"
      >
        <ChevronRight size={12} className={`shrink-0 text-faint transition ${open ? "rotate-90" : ""}`} />
        <Table2 size={14} className="shrink-0 text-faint" />
        <span className="truncate">{table.name}</span>
        <span className="ml-auto text-xs tabular-nums text-faint">{formatRowCount(table.row_count)}</span>
      </button>
      {open && (
        <ul className="mb-1 ml-[22px] border-l border-line pl-3">
          {table.columns.map((c) => (
            <li key={c.name} className="flex items-center gap-2 py-0.5 text-xs">
              <span className="truncate text-muted">{c.name}</span>
              <span className="ml-auto font-mono text-[10px] uppercase text-faint">{c.type.split("(")[0]}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function DatasetItem({
  dataset,
  active,
  onSelect,
  onDelete,
}: {
  dataset: DatasetRef;
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);

  // A pending "Delete?" quietly cancels itself.
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(t);
  }, [confirming]);

  return (
    <li
      className={`group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
        active ? "bg-hover text-text" : "text-muted hover:bg-hover hover:text-text"
      }`}
    >
      <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <Database size={14} className={`shrink-0 ${active ? "text-accent" : "text-faint"}`} />
        <span className="truncate">{dataset.name}</span>
      </button>
      {dataset.sample ? (
        <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">SAMPLE</span>
      ) : confirming ? (
        <button
          type="button"
          onClick={onDelete}
          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-bad hover:bg-bad/10"
        >
          Delete?
        </button>
      ) : (
        <button
          type="button"
          aria-label={`Delete ${dataset.name}`}
          onClick={() => setConfirming(true)}
          className="rounded p-0.5 text-faint opacity-0 transition hover:text-bad focus:opacity-100 group-hover:opacity-100"
        >
          <Trash2 size={13} />
        </button>
      )}
    </li>
  );
}

export function Sidebar({
  datasets,
  activeId,
  schema,
  schemaError,
  onSelect,
  onDelete,
  onUpload,
}: {
  datasets: DatasetRef[];
  activeId: string;
  schema: DatasetSchema | null;
  schemaError: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onUpload: () => void;
}) {
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface md:flex">
      <div className="flex h-14 items-center px-4">
        <Link href="/">
          <Logo />
        </Link>
      </div>

      <div className="px-3">
        <div className="flex items-center px-2 pb-1">
          <span className="text-xs font-medium text-faint">Datasets</span>
          <button
            type="button"
            onClick={onUpload}
            aria-label="Upload your data"
            className="ml-auto rounded p-0.5 text-faint hover:bg-hover hover:text-text"
          >
            <Plus size={14} />
          </button>
        </div>
        <ul className="space-y-0.5">
          {datasets.map((d) => (
            <DatasetItem
              key={d.id}
              dataset={d}
              active={d.id === activeId}
              onSelect={() => onSelect(d.id)}
              onDelete={() => onDelete(d.id)}
            />
          ))}
        </ul>
        <button
          type="button"
          onClick={onUpload}
          className="mt-1 flex w-full items-center gap-2 rounded-md border border-dashed border-line-strong px-2 py-1.5 text-sm text-muted transition hover:border-accent/60 hover:text-text"
        >
          <Plus size={14} /> Upload your data
        </button>
      </div>

      <div className="mt-5 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="px-2 pb-1 text-xs font-medium text-faint">Tables</div>
        {schemaError && <p className="px-2 text-xs text-bad">{schemaError}</p>}
        {!schema && !schemaError && (
          <div className="space-y-1.5 px-2 pt-1">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-4 animate-pulse rounded bg-hover" />
            ))}
          </div>
        )}
        {schema && (
          <ul>
            {schema.tables.map((t) => (
              <TableItem key={t.name} table={t} />
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-line p-3">
        <ApiStatus />
      </div>
    </aside>
  );
}
