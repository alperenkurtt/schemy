"use client";

import { ChevronRight, Database, Table2, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ApiStatus } from "@/components/api-status";
import { Logo } from "@/components/logo";
import { getDatasetSchema, type DatasetSchema } from "@/lib/api";
import { formatRowCount } from "@/lib/format";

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

export function Sidebar({ dataset }: { dataset: string }) {
  const [schema, setSchema] = useState<DatasetSchema | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    getDatasetSchema(dataset, ctrl.signal)
      .then(setSchema)
      .catch((e) => {
        if (e.name !== "AbortError") setError(true);
      });
    return () => ctrl.abort();
  }, [dataset]);

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface md:flex">
      <div className="flex h-14 items-center px-4">
        <Link href="/">
          <Logo />
        </Link>
      </div>

      <div className="px-3">
        <div className="px-2 pb-1 text-xs font-medium text-faint">Dataset</div>
        <div className="flex items-center gap-2 rounded-md bg-hover px-2 py-1.5 text-sm text-text">
          <Database size={14} className="text-accent" />
          <span className="capitalize">{dataset}</span>
          <span className="ml-auto rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
            SAMPLE
          </span>
        </div>
        <button
          type="button"
          disabled
          title="Coming soon"
          className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-faint"
        >
          <Upload size={14} /> Upload your data
          <span className="ml-auto text-[10px]">soon</span>
        </button>
      </div>

      <div className="mt-5 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="px-2 pb-1 text-xs font-medium text-faint">Tables</div>
        {error && <p className="px-2 text-xs text-bad">Could not load the tables.</p>}
        {!schema && !error && (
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
