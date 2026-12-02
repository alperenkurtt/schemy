"use client";

import { Download } from "lucide-react";

import type { QueryResult } from "@/lib/api";
import { formatCell, isNumericType, toCsv } from "@/lib/format";

const SHOWN_ROWS = 200;

function download(result: QueryResult, name: string) {
  const blob = new Blob(["﻿" + toCsv(result.columns, result.rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ResultTable({ result, fileName }: { result: QueryResult; fileName: string }) {
  const numeric = result.column_types.map(isNumericType);
  const rows = result.rows.slice(0, SHOWN_ROWS);
  const total = `${result.rows.length.toLocaleString("en-US")}${result.truncated ? "+" : ""}`;

  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <div className="max-h-96 overflow-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-elevated">
            <tr>
              {result.columns.map((c, i) => (
                <th
                  key={i}
                  className={`whitespace-nowrap border-b border-line px-3 py-2 text-xs font-medium text-muted ${numeric[i] ? "text-right" : ""}`}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className="border-b border-line last:border-0 hover:bg-hover">
                {row.map((v, i) => (
                  <td
                    key={i}
                    className={`whitespace-nowrap px-3 py-1.5 ${numeric[i] ? "text-right tabular-nums" : ""} ${v === null ? "text-faint" : ""}`}
                  >
                    {formatCell(v, result.column_types[i])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-line bg-surface px-3 py-1.5 text-xs text-faint">
        <span>
          {rows.length < result.rows.length ? `Showing ${rows.length} of ${total} rows` : `${total} rows`}
          {result.truncated && " · result capped at 1,000 rows"}
        </span>
        <button
          type="button"
          onClick={() => download(result, fileName)}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted hover:bg-hover hover:text-text"
        >
          <Download size={12} /> CSV
        </button>
      </div>
    </div>
  );
}
