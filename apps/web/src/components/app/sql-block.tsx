"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

const KEYWORDS =
  /\b(SELECT|FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|JOIN|LEFT JOIN|INNER JOIN|ON|AS|AND|OR|NOT|IN|IS|NULL|WITH|DESC|ASC|COUNT|SUM|AVG|MIN|MAX|ROUND|CASE|WHEN|THEN|ELSE|END|DISTINCT|BETWEEN|LIKE|ILIKE|EXTRACT|USING|UNION|ALL|OVER|PARTITION BY|QUALIFY)\b/gi;

/** Tiny highlighter: keywords, strings, numbers. Good enough for read-only display. */
function highlight(sql: string) {
  const parts: React.ReactNode[] = [];
  const token = /('(?:[^']|'')*')|("(?:[^"]|"")*")|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]+(?: BY| JOIN)?)/g;
  let last = 0;
  for (const m of sql.matchAll(token)) {
    const i = m.index ?? 0;
    if (i > last) parts.push(sql.slice(last, i));
    const [text, str, ident, num, word] = m;
    if (str) parts.push(<span key={i} className="text-good">{text}</span>);
    else if (ident) parts.push(<span key={i} className="text-text">{text}</span>);
    else if (num) parts.push(<span key={i} className="text-[var(--series-2)]">{text}</span>);
    else if (word && new RegExp(`^${KEYWORDS.source}$`, "i").test(word))
      parts.push(<span key={i} className="text-accent">{text}</span>);
    else parts.push(text);
    last = i + text.length;
  }
  parts.push(sql.slice(last));
  return parts;
}

/** Light formatting: one line per major clause. */
function pretty(sql: string) {
  return sql
    .replace(/\s+/g, " ")
    .replace(/\s+(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|(?:LEFT |INNER |RIGHT |FULL )?JOIN|UNION)\b/gi, "\n$1")
    .trim();
}

export function SqlBlock({ sql }: { sql: string }) {
  const [copied, setCopied] = useState(false);
  const text = pretty(sql);
  return (
    <div className="group relative rounded-lg border border-line bg-surface">
      <button
        type="button"
        aria-label="Copy SQL"
        onClick={() => {
          navigator.clipboard.writeText(sql).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="absolute right-2 top-2 rounded p-1.5 text-faint opacity-0 transition hover:bg-hover hover:text-text focus:opacity-100 group-hover:opacity-100"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-muted">
        <code>{highlight(text)}</code>
      </pre>
    </div>
  );
}
