"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import type { NameType, ValueType } from "recharts/types/component/DefaultTooltipContent";

import type { ChartSpec, QueryResult } from "@/lib/api";
import { formatCompact, formatNumber, formatTemporal, isTemporalType } from "@/lib/format";

// Validated categorical order (see globals.css); at most three series are ever drawn.
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
const AXIS_TICK = { fill: "var(--muted)", fontSize: 12 };

type Row = { label: string } & Record<string, number | string | null>;

/** Turn the result into chart rows, or null if the spec doesn't fit the data. */
function toRows(spec: ChartSpec, result: QueryResult) {
  const xi = spec.x ? result.columns.indexOf(spec.x) : -1;
  const ys = spec.y
    .map((name) => ({ name, i: result.columns.indexOf(name) }))
    .filter((c) => c.i >= 0)
    .slice(0, SERIES.length);
  if (xi < 0 || ys.length === 0) return null;
  const temporal = isTemporalType(result.column_types[xi] ?? "");

  const rows: Row[] = result.rows.map((r) => {
    const raw = r[xi];
    const label = raw === null ? "—" : temporal ? formatTemporal(String(raw)) : String(raw);
    const row: Row = { label };
    ys.forEach((c, k) => {
      const v = r[c.i];
      row[`s${k}`] = typeof v === "number" ? v : null;
    });
    return row;
  });
  return { rows, series: ys.map((c, k) => ({ key: `s${k}`, name: c.name, color: SERIES[k] })) };
}

function ChartTooltip({ active, payload, label }: TooltipContentProps<ValueType, NameType>) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line-strong bg-elevated px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-medium text-text">{label}</div>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center gap-2 text-muted">
          <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
          <span>{p.name}</span>
          <span className="ml-auto pl-4 tabular-nums text-text">
            {typeof p.value === "number" ? formatNumber(p.value) : "—"}
          </span>
        </div>
      ))}
    </div>
  );
}

function Legend({ series }: { series: { name: string; color: string }[] }) {
  if (series.length < 2) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {series.map((s) => (
        <span key={s.name} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

function BigNumber({ spec, result }: { spec: ChartSpec; result: QueryResult }) {
  const name = spec.y[0] ?? result.columns[0];
  const value = result.rows[0]?.[result.columns.indexOf(name)];
  if (typeof value !== "number") return null;
  return (
    <div className="py-2">
      <div className="text-4xl font-semibold tracking-tight text-text tabular-nums">
        {formatNumber(value)}
      </div>
      <div className="mt-1 text-sm text-muted">{spec.title || name}</div>
    </div>
  );
}

export function ResultChart({ spec, result }: { spec: ChartSpec; result: QueryResult }) {
  if (spec.type === "table" || result.rows.length === 0) return null;
  if (spec.type === "number") return <BigNumber spec={spec} result={result} />;

  const data = toRows(spec, result);
  if (!data) return null;
  const { rows, series } = data;

  if (spec.type === "line") {
    return (
      <figure>
        {spec.title && <figcaption className="mb-3 text-sm font-medium text-text">{spec.title}</figcaption>}
        <Legend series={series} />
        <div className="h-64 w-full">
          <ResponsiveContainer>
            <LineChart data={rows} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: "var(--line)" }} minTickGap={24} />
              <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={56} tickFormatter={formatCompact} />
              <Tooltip content={ChartTooltip} cursor={{ stroke: "var(--line-strong)" }} />
              {series.map((s) => (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  name={s.name}
                  stroke={s.color}
                  strokeWidth={2}
                  dot={rows.length <= 24 ? { r: 3, strokeWidth: 0, fill: s.color } : false}
                  activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </figure>
    );
  }

  // Bars run horizontally so category names stay readable.
  const barSize = Math.min(20, Math.floor(24 / series.length) + 6);
  const height = Math.max(140, rows.length * (series.length * barSize + 12) + 32);
  const longest = Math.max(...rows.map((r) => r.label.length));
  return (
    <figure>
      {spec.title && <figcaption className="mb-3 text-sm font-medium text-text">{spec.title}</figcaption>}
      <Legend series={series} />
      <div className="w-full" style={{ height }}>
        <ResponsiveContainer>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barGap={2}>
            <CartesianGrid stroke="var(--grid)" horizontal={false} />
            <XAxis type="number" tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={formatCompact} />
            <YAxis
              type="category"
              dataKey="label"
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={{ stroke: "var(--line)" }}
              width={Math.min(180, Math.max(60, longest * 7))}
              interval={0}
            />
            <Tooltip content={ChartTooltip} cursor={{ fill: "var(--hover)" }} />
            {series.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.name}
                fill={s.color}
                barSize={barSize}
                radius={[0, 4, 4, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
