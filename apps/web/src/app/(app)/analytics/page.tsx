"use client";

import { Download } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { BarViz, ChartCard, LineViz } from "@/components/charts";
import { CountrySelect, DateRangeFields, SavedViews, SectorSelect, OrganiserSelect } from "@/components/domain";
import { Button, Card, CardHeader, EmptyState, ErrorState, Field, FilterBar, Notice, PageHeader, Select, SkeletonRows, Table, Td, Th } from "@/components/ui";
import { request, wsPath, type ApiError } from "@/lib/api";
import { countryName } from "@/lib/countries";
import { saveText, toCsv } from "@/lib/csv";
import { num, titleCase } from "@/lib/format";
import { useUrlFilters, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type Metric = { key: string; label: string; unit: string; definition: string; aggregation: string; dimensions: string[]; period_basis: string; comparable_group: string };
type Result = { columns: { key: string; label: string }[]; rows: Record<string, any>[]; series_keys: string[]; warnings: string[]; truncated: boolean; generated_at: string };

const DIM_LABEL: Record<string, string> = { country: "Country", sector: "Sector", organiser: "Organiser", year: "Year", month: "Month", quarter: "Quarter", status: "Status", city: "City", verification: "Verification" };
const TIME = ["year", "quarter", "month"];
const DEFAULTS = { metric: "edition_count", rows: "country", split: "", country: "", sector: "", organiser: "", from: "", to: "" };

export default function AnalyticsPage() {
  const { slug } = useSession();
  const [f, setF, reset] = useUrlFilters(DEFAULTS);
  const catalogue = useWsQuery<Metric[]>("/analytics/metrics", undefined, { staleTime: 10 * 60_000 });
  const metric = catalogue.data?.data.find((m) => m.key === f.metric);
  const body = useMemo(() => ({
    metric: f.metric, dimensions: [f.rows, f.split].filter(Boolean),
    filters: Object.fromEntries(Object.entries({ country: f.country, sector: f.sector, organiser: f.organiser }).filter(([, v]) => v)),
    date_range: f.from || f.to ? { from: f.from || null, to: f.to || null } : null, limit: 500,
  }), [f]);
  const q = useQuery<{ data: Result }, ApiError>({
    queryKey: ["ws", slug, "/analytics/query", body],
    queryFn: ({ signal }) => request(wsPath(slug, "/analytics/query"), { method: "POST", body, signal }),
    enabled: !!slug && !!metric,
  });
  const r = q.data?.data;
  const isTime = TIME.includes(f.rows);
  const label = (k: string, v: any) => (k === "country" ? countryName(v) : v ?? "Unknown");
  const rows = (r?.rows ?? []).map((x) => ({ ...x, [f.rows]: label(f.rows, x[f.rows]) }));
  const series = (r?.series_keys ?? []).map((k) => ({ key: k, label: f.split === "country" ? countryName(k) : titleCase(k) || k }));

  return (
    <>
      <PageHeader title="Business analytics" subtitle="Governed metrics from the shared semantic layer. Unlike units or periods are never silently combined."
        crumbs={[{ label: "Market" }, { label: "Analytics" }]}
        actions={<Button icon={<Download className="h-4 w-4" />} disabled={!r?.rows.length} onClick={() => saveText(`${f.metric}-by-${f.rows}${f.split ? `-${f.split}` : ""}.csv`, toCsv(r!.columns, r!.rows))}>Export CSV</Button>} />
      <FilterBar onReset={reset}>
        <Field label="Metric" htmlFor="an-m">
          <Select id="an-m" value={f.metric} onChange={(e) => setF({ metric: e.target.value })} disabled={catalogue.isLoading} className="min-w-[220px]">
            {catalogue.data?.data.map((m) => <option key={m.key} value={m.key}>{m.label} ({m.unit})</option>)}
          </Select>
        </Field>
        <Field label="Group rows by" htmlFor="an-r"><Select id="an-r" value={f.rows} onChange={(e) => setF({ rows: e.target.value, split: e.target.value === f.split ? "" : f.split })}>
          {(metric?.dimensions ?? Object.keys(DIM_LABEL)).map((d) => <option key={d} value={d}>{DIM_LABEL[d] ?? titleCase(d)}</option>)}</Select></Field>
        <Field label="Split series by" htmlFor="an-s"><Select id="an-s" value={f.split} onChange={(e) => setF({ split: e.target.value })}>
          <option value="">None</option>{(metric?.dimensions ?? []).filter((d) => d !== f.rows).map((d) => <option key={d} value={d}>{DIM_LABEL[d] ?? titleCase(d)}</option>)}</Select></Field>
        <CountrySelect value={f.country} onChange={(country) => setF({ country })} />
        <SectorSelect value={f.sector} onChange={(sector) => setF({ sector })} />
        <OrganiserSelect value={f.organiser} onChange={(organiser) => setF({ organiser })} />
        <DateRangeFields from={f.from} to={f.to} onChange={setF} idPrefix="an" />
        <SavedViews module="analytics" current={f} onApply={(v) => setF({ ...DEFAULTS, ...v })} />
      </FilterBar>

      {metric && <Notice tone="blue" title={metric.label}>{metric.definition} · Unit: {metric.unit} · Aggregation: {metric.aggregation} · Period basis: {metric.period_basis}</Notice>}
      <div className="h-4" />
      {catalogue.isError ? <ErrorState error={catalogue.error} onRetry={() => catalogue.refetch()} /> : q.isLoading || catalogue.isLoading ? <SkeletonRows /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && (
        <div className="space-y-4">
          {r.warnings.map((w, i) => <Notice key={i} tone="warn">{w}</Notice>)}
          {r.truncated && <Notice tone="warn">Result limited to 500 rows. Narrow the filters for a complete view.</Notice>}
          {rows.length === 0 ? <Card><EmptyState illustration="chart" title="No data for these filters" /></Card> : <>
            <ChartCard title={`${metric?.label} by ${DIM_LABEL[f.rows] ?? f.rows}${f.split ? ` and ${DIM_LABEL[f.split] ?? f.split}` : ""}`} subtitle={`Unit: ${metric?.unit}`} rows={rows} columns={r.columns} height={340}>
              {isTime ? <LineViz data={rows} x={f.rows} series={series} unit={metric?.unit} /> : <BarViz data={rows.slice(0, 30)} x={f.rows} series={series} stacked={series.length > 1} horizontal={!isTime && rows.length > 8} unit={metric?.unit} />}
            </ChartCard>
            <Card>
              <CardHeader title="Pivot table" subtitle="Exactly the rows exported to CSV" />
              <div className="max-h-[420px] overflow-auto">
                <Table caption="Analytics pivot">
                  <thead><tr>{r.columns.map((c) => <Th key={c.key}>{c.label}</Th>)}</tr></thead>
                  <tbody>{rows.map((x, i) => <tr key={i}>{r.columns.map((c) => <Td key={c.key} className="tabular">{typeof x[c.key] === "number" ? num(x[c.key]) : x[c.key] ?? "Unknown"}</Td>)}</tr>)}</tbody>
                </Table>
              </div>
            </Card>
          </>}
        </div>
      )}
      {catalogue.data && (
        <Card className="mt-6">
          <CardHeader title="Metric catalogue" subtitle="Definitions, units and the dimensions each metric supports" />
          <Table caption="Metric catalogue">
            <thead><tr><Th>Metric</Th><Th>Unit</Th><Th>Definition</Th><Th>Dimensions</Th></tr></thead>
            <tbody>{catalogue.data.data.map((m) => (
              <tr key={m.key} className="cursor-pointer hover:bg-canvas/60" onClick={() => setF({ metric: m.key })}><Td className="font-medium">{m.label}</Td><Td>{m.unit}</Td><Td className="max-w-md text-label text-muted">{m.definition}</Td><Td className="text-label">{m.dimensions.map((d) => DIM_LABEL[d] ?? d).join(", ")}</Td></tr>
            ))}</tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
