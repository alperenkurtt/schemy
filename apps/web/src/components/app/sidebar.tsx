"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ApiStatus } from "@/components/api-status";
import { Logo } from "@/components/logo";
import type { DatasetRef } from "@/lib/my-datasets";
import { SAMPLE_INFO, UPLOAD_TONE } from "@/lib/samples";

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
  const tone = SAMPLE_INFO[dataset.id]?.tone ?? UPLOAD_TONE;

  // A pending "Delete?" quietly cancels itself.
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(t);
  }, [confirming]);

  return (
    <li
      className={`group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition ${
        active ? "bg-surface font-medium text-text shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted hover:bg-hover"
      }`}
    >
      <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: tone }} />
        <span className="truncate">{dataset.name}</span>
      </button>
      {dataset.sample ? (
        <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">SAMPLE</span>
      ) : confirming ? (
        <button type="button" onClick={onDelete} className="text-xs font-medium text-bad">
          Delete?
        </button>
      ) : (
        <button
          type="button"
          aria-label={`Delete ${dataset.name}`}
          onClick={() => setConfirming(true)}
          className="text-faint opacity-0 transition group-hover:opacity-100 hover:text-bad focus:opacity-100"
        >
          <Trash2 size={14} />
        </button>
      )}
    </li>
  );
}

export function Sidebar({
  datasets,
  activeId,
  recent,
  currentChat,
  onHome,
  onSelect,
  onDelete,
  onUpload,
  onRecent,
}: {
  datasets: DatasetRef[];
  activeId: string;
  recent: { id: string; title: string }[];
  currentChat: string | null;
  onHome: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onUpload: () => void;
  onRecent: (chatId: string) => void;
}) {
  return (
    <aside className="hidden w-64 shrink-0 flex-col px-3.5 pt-5 pb-4 md:flex">
      <button type="button" onClick={onHome} className="self-start px-2.5 pb-6" aria-label="Home">
        <Logo className="text-[17px]" />
      </button>

      <div className="px-2.5 pb-1.5 text-xs text-faint">Datasets</div>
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
        className="mt-0.5 flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-faint transition hover:bg-hover hover:text-text"
      >
        <Plus size={14} /> Upload
      </button>

      {recent.length > 0 && (
        <>
          <div className="px-2.5 pt-6 pb-1.5 text-xs text-faint">Recent</div>
          <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
            {recent.map(({ id, title }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onRecent(id)}
                  className={`w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] transition hover:bg-hover hover:text-text ${
                    id === currentChat ? "bg-hover text-text" : "text-muted"
                  }`}
                >
                  {title}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="mt-auto space-y-3 px-2.5 pt-4">
        <Link href="/how-it-works" className="block text-[13px] text-muted transition hover:text-text">
          How it works
        </Link>
        <ApiStatus />
      </div>
    </aside>
  );
}
