"use client";

// Chart system. Categorical order validated with the dataviz validator (light surface #fff):
// lightness, chroma, adjacent CVD (worst 8.3) and normal-vision (worst 19.9) all PASS.
// Three slots are below 3:1 vs white, so every chart ships a legend + a table view (relief rule).
import { BarChart3, Table2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Area, Bar, CartesianGrid, ComposedChart, Legend, Line, BarChart as RBarChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { num } from "@/lib/format";
import { Card, CardHeader, EmptyState, Table, Td, Th, cx } from "./ui";

export const SERIES = ["#0a9cab", "#2563EB", "#f47230", "#6a4ce2", "#f2a600", "#ec4647", "#008a17", "#ee7fac"];
/** Sequential (magnitude): single teal hue, light -> dark. */
export const SEQ = ["#e0f3f5", "#b3e0e5", "#7fc9d1", "#47adb8", "#16909d", "#087F8C", "#065E67"];
const GRID = "#E8EDF2";
const AXIS = { fontSize: 12, fill: "#64748B" };

/** Stable entity -> colour, so filtering never repaints survivors. */
export function colorFor(key: string, order: string[]): string {
  const i = order.indexOf(key);
  return i >= 0 && i < SERIES.length ? SERIES[i] : "#94A3B8";
}

export type SeriesDef = { key: string; label: string; color?: string };

function ViewToggle({ mode, setMode }: { mode: "chart" | "table"; setMode: (m: "chart" | "table") => void }) {
  return (
    <div role="group" aria-label="View as" className="inline-flex rounded-lg border border-line p-0.5">
      {(["chart", "table"] as const).map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
          className={cx("inline-flex items-center gap-1 rounded-md px-2 py-1 text-label font-medium focus-ring", mode === m ? "bg-canvas text-ink" : "text-muted")}>
          {m === "chart" ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
          {m === "chart" ? "Chart" : "Table"}
        </button>
      ))}
    </div>
  );
}

function TipBox({ active, payload, label, unit, labelFmt }: any) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p: any) => p.dataKey !== "band");
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-label shadow-pop">
      <p className="mb-1 font-semibold text-ink">{labelFmt ? labelFmt(label) : label}</p>
      {rows.map((p: any) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-ink-soft">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color ?? p.fill }} aria-hidden />
          <span>{p.name}:</span><span className="font-semibold text-ink tabular">{num(p.value)}{unit ? ` ${unit}` : ""}</span>
        </p>
      ))}
    </div>
  );
}

export function ChartCard({ title, subtitle, actions, rows, columns, children, empty, height = 280, footnote, className }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; rows: Record<string, any>[];
  columns: { key: string; label: string; fmt?: (v: any) => ReactNode }[]; children: ReactNode;
  empty?: ReactNode; height?: number; footnote?: ReactNode; className?: string;
}) {
  const [mode, setMode] = useState<"chart" | "table">("chart");
  return (
    <Card className={cx("flex flex-col", className)}>
      <CardHeader title={title} subtitle={subtitle} actions={<>{actions}{rows.length > 0 && <ViewToggle mode={mode} setMode={setMode} />}</>} />
      <div className="flex-1 px-2 py-3">
        {rows.length === 0 ? (empty ?? <EmptyState compact illustration="chart" title="No data for these filters" body="Try widening the date range or clearing filters." />)
          : mode === "chart" ? <div style={{ height }} className="w-full">{children}</div>
          : (
            <div className="max-h-[360px] overflow-y-auto px-2">
              <Table caption={typeof title === "string" ? title : "Chart data"}>
                <thead><tr>{columns.map((c) => <Th key={c.key}>{c.label}</Th>)}</tr></thead>
                <tbody>{rows.map((r, i) => <tr key={i}>{columns.map((c) => <Td key={c.key} className="tabular">{c.fmt ? c.fmt(r[c.key]) : r[c.key] ?? "Unknown"}</Td>)}</tr>)}</tbody>
              </Table>
            </div>
          )}
      </div>
      {footnote && <p className="border-t border-line px-4 py-2 text-label text-muted">{footnote}</p>}
    </Card>
  );
}

export function BarViz({ data, x, series, horizontal, stacked, onSelect, unit, xFmt }: {
  data: any[]; x: string; series: SeriesDef[]; horizontal?: boolean; stacked?: boolean;
  onSelect?: (row: any) => void; unit?: string; xFmt?: (v: any) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <RBarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 16, bottom: 4, left: horizontal ? 8 : 0 }} barCategoryGap="22%" barGap={2}>
        <CartesianGrid stroke={GRID} vertical={!!horizontal} horizontal={!horizontal} />
        {horizontal ? (<>
          <XAxis type="number" tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
          <YAxis type="category" dataKey={x} tick={AXIS} axisLine={false} tickLine={false} width={120} tickFormatter={xFmt} />
        </>) : (<>
          <XAxis dataKey={x} tick={AXIS} axisLine={{ stroke: GRID }} tickLine={false} tickFormatter={xFmt} interval="preserveStartEnd" minTickGap={8} />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
        </>)}
        <Tooltip cursor={{ fill: "rgba(16,29,48,.04)" }} content={<TipBox unit={unit} labelFmt={xFmt} />} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#334155" }} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color ?? SERIES[i % SERIES.length]} stackId={stacked ? "s" : undefined}
            radius={stacked && i < series.length - 1 ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36}
            stroke="#fff" strokeWidth={stacked ? 1 : 0}
            cursor={onSelect ? "pointer" : undefined} onClick={onSelect ? (d: any) => onSelect(d?.payload ?? d) : undefined} />
        ))}
      </RBarChart>
    </ResponsiveContainer>
  );
}

/** Line chart with optional uncertainty band (lower/upper) for forecasts. */
export function LineViz({ data, x, series, band, unit, xFmt, dashedKeys = [] }: {
  data: any[]; x: string; series: SeriesDef[]; band?: { lower: string; upper: string; color?: string; label?: string };
  unit?: string; xFmt?: (v: any) => string; dashedKeys?: string[];
}) {
  const rows = band ? data.map((d) => ({ ...d, band: d[band.lower] != null && d[band.upper] != null ? [d[band.lower], d[band.upper]] : null })) : data;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey={x} tick={AXIS} axisLine={{ stroke: GRID }} tickLine={false} tickFormatter={xFmt} minTickGap={16} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} width={52} />
        <Tooltip content={<TipBox unit={unit} labelFmt={xFmt} />} />
        {(series.length > 1 || band) && <Legend iconType="plainline" iconSize={14} wrapperStyle={{ fontSize: 12, color: "#334155" }} />}
        {band && <Area dataKey="band" name={band.label ?? "Prediction interval"} stroke="none" fill={band.color ?? "#2563EB"} fillOpacity={0.12} isAnimationActive={false} />}
        {series.map((s, i) => (
          <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color ?? SERIES[i % SERIES.length]} strokeWidth={2}
            strokeDasharray={dashedKeys.includes(s.key) ? "5 4" : undefined} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} connectNulls={false} isAnimationActive={false} />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function Kpi({ label, value, hint, href, icon, tone = "neutral" }: {
  label: string; value: ReactNode; hint?: ReactNode; href?: string; icon?: ReactNode; tone?: "neutral" | "teal" | "warn";
}) {
  const inner = (
    <div className="flex h-full flex-col justify-between gap-2 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-label font-medium text-muted">{label}</span>
        {icon && <span className={cx("rounded-lg p-1.5", tone === "teal" ? "bg-teal-50 text-teal" : tone === "warn" ? "bg-warn-50 text-warn" : "bg-canvas text-ink-soft")}>{icon}</span>}
      </div>
      <div className="text-[26px] font-semibold leading-none tracking-tight text-ink tabular">{value}</div>
      {hint && <div className="text-label text-muted">{hint}</div>}
    </div>
  );
  return (
    <Card as="div" className="h-full">
      {href ? <a href={href} className="block h-full rounded-card focus-ring hover:bg-canvas/40">{inner}</a> : inner}
    </Card>
  );
}
