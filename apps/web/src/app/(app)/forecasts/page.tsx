"use client";

import { LineChart as LineIcon, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BarViz, ChartCard, LineViz, SERIES } from "@/components/charts";
import { JobProgress } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, Checkbox, EmptyState, Field, KeyValue, Notice, PageHeader, QueryState, Select, Spinner, StatusBadge, Table, Td, Th, cx,
} from "@/components/ui";
import { request, wsPath, type ApiError } from "@/lib/api";
import { dateTime, num } from "@/lib/format";
import { useUrlFilters, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type Series = {
  id: string; metric_key: string; label: string; scope_label: string; frequency: "monthly" | "annual"; unit: string;
  observations: number; first_period?: string | null; last_period?: string | null; synthetic?: boolean;
  eligible: { simple: boolean; seasonal: boolean }; reason?: string | null;
};
type Obs = { period: string; value: number | null };
type Run = {
  id: string; series_id: string; status: string; job_id?: string | null; models: string[]; horizon: number; scenario: string; created_at: string;
  model_version?: string | null; best_model?: string | null; error?: string | null; holdout_periods?: number | null;
  metrics: { model: string; mae: number | null; smape: number | null }[];
};
type Point = { model: string; period: string; prediction: number; lower: number | null; upper: number | null };

const MODELS = [
  ["naive", "Naive (last value)", "simple"], ["seasonal_naive", "Seasonal naive", "seasonal"], ["ets", "Exponential smoothing (ETS)", "simple"],
  ["ets_seasonal", "Holt-Winters seasonal ETS", "seasonal"], ["linear_trend", "Linear trend regression", "simple"],
] as const;
const SCENARIOS = [["base", "Base case"], ["optimistic", "Optimistic (+10% level)"], ["pessimistic", "Pessimistic (−10% level)"]];

export default function ForecastsPage() {
  const { can } = useSession();
  const [f, setF] = useUrlFilters({ series: "", run: "" });
  const series = useWsQuery<Series[]>("/forecasts/series");
  useEffect(() => { if (!f.series && series.data?.data[0]) setF({ series: series.data.data[0].id }); }, [series.data, f.series, setF]);
  const s = series.data?.data.find((x) => x.id === f.series);
  return (
    <>
      <PageHeader title="Predictive forecasting" subtitle="Baselines plus statistical models, validated on time-ordered holdouts. No values are forecast without enough history."
        crumbs={[{ label: "Market" }, { label: "Forecasts" }]}
        actions={<Link href="/map?layers=events,forecast" className="inline-flex h-9 items-center rounded-lg border border-line bg-white px-4 text-body font-medium hover:bg-canvas focus-ring">Map overlay</Link>} />
      <div className="grid gap-4 xl:grid-cols-[300px_1fr]">
        <Card className="h-fit">
          <CardHeader title="Series" subtitle="Historical observations per metric and scope" />
          <QueryState q={series} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact illustration="chart" title="No series" body="Series are built from verified metrics over time." />}>
            {(d) => (
              <ul className="divide-y divide-line" role="listbox" aria-label="Forecast series">
                {d.data.map((x) => (
                  <li key={x.id}><button role="option" aria-selected={x.id === f.series} onClick={() => setF({ series: x.id, run: "" })}
                    className={cx("w-full px-4 py-3 text-left hover:bg-canvas focus-ring", x.id === f.series && "bg-teal-50/60")}>
                    <p className="text-body font-medium">{x.label}</p>
                    <p className="text-label text-muted">{x.scope_label} · {x.observations} {x.frequency} obs · {x.unit}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {x.eligible.seasonal ? <Badge tone="ok">Seasonal OK</Badge> : x.eligible.simple ? <Badge tone="blue">Simple only</Badge> : <Badge tone="warn">Insufficient history</Badge>}
                      {x.synthetic && <Badge tone="teal">Synthetic</Badge>}
                    </div>
                  </button></li>
                ))}
              </ul>
            )}
          </QueryState>
        </Card>
        {s ? <SeriesPanel key={s.id} s={s} runId={f.run} setRun={(run) => setF({ run })} canRun={can("import")} /> : <Card><EmptyState compact illustration="chart" title="Select a series" /></Card>}
      </div>
    </>
  );
}

function SeriesPanel({ s, runId, setRun, canRun }: { s: Series; runId: string; setRun: (id: string) => void; canRun: boolean }) {
  const { slug } = useSession();
  const toast = useToast();
  const obs = useWsQuery<Obs[]>(`/forecasts/series/${s.id}/observations`);
  const runs = useWsQuery<Run[]>("/forecasts", { series_id: s.id, limit: 20 });
  useEffect(() => { if (!runId && runs.data?.data[0]) setRun(runs.data.data[0].id); }, [runs.data, runId, setRun]);
  const [models, setModels] = useState<string[]>(s.eligible.seasonal ? ["naive", "seasonal_naive", "ets_seasonal"] : ["naive", "ets"]);
  const [horizon, setHorizon] = useState(s.frequency === "monthly" ? 12 : 3);
  const [scenario, setScenario] = useState("base");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const start = async () => {
    setBusy(true); setErr(null);
    try { const r = await request<{ data: { id: string } }>(wsPath(slug, "/forecasts"), { body: { series_id: s.id, horizon, models, scenario } }); setRun(r.data.id); void runs.refetch(); toast.ok("Forecast queued"); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  const allowed = (kind: string) => (kind === "seasonal" ? s.eligible.seasonal : s.eligible.simple);
  const seasonality = useMemo(() => {
    if (s.frequency !== "monthly" || !obs.data) return [];
    const by: Record<string, number[]> = {};
    obs.data.data.forEach((o) => { if (o.value != null) (by[o.period.slice(5, 7)] ??= []).push(o.value); });
    return Object.entries(by).sort().map(([m, v]) => ({ month: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1], average: v.reduce((a, b) => a + b, 0) / v.length }));
  }, [obs.data, s.frequency]);

  return (
    <div className="space-y-4">
      {!s.eligible.simple && <Notice tone="warn" title="Insufficient history">{s.reason ?? `Forecasting needs at least 12 monthly observations (24 for seasonal models). This series has ${s.observations}.`} No forecast will be produced.</Notice>}
      {s.eligible.simple && !s.eligible.seasonal && <Notice tone="blue">Seasonal models need at least 24 monthly observations; only non-seasonal models are available.</Notice>}

      <Card>
        <CardHeader title="Run a forecast" subtitle="Each run backtests every selected model on the most recent holdout periods before forecasting." />
        <div className="grid gap-4 p-4 lg:grid-cols-[1fr_auto]">
          <fieldset>
            <legend className="mb-1 text-label font-medium text-ink-soft">Models</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {MODELS.map(([id, label, kind]) => (
                <Checkbox key={id} label={<span className={cx(!allowed(kind) && "text-muted")}>{label}{!allowed(kind) && " (not enough history)"}</span>} disabled={!allowed(kind) || !canRun}
                  checked={models.includes(id) && allowed(kind)} onChange={() => setModels((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))} />
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Horizon" htmlFor="fc-h"><Select id="fc-h" value={String(horizon)} onChange={(e) => setHorizon(Number(e.target.value))}>
              {(s.frequency === "monthly" ? [3, 6, 12, 18, 24] : [1, 2, 3, 5]).map((n) => <option key={n} value={n}>{n} {s.frequency === "monthly" ? "months" : "years"}</option>)}</Select></Field>
            <Field label="Scenario" htmlFor="fc-sc"><Select id="fc-sc" value={scenario} onChange={(e) => setScenario(e.target.value)}>{SCENARIOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></Field>
            {canRun && <Button variant="primary" icon={<Play className="h-4 w-4" />} loading={busy} disabled={!s.eligible.simple || !models.some((m) => allowed(MODELS.find((x) => x[0] === m)![2]))} onClick={start}>Run forecast</Button>}
          </div>
        </div>
        {err && <div className="px-4 pb-4"><Notice tone="danger">{err.message}</Notice></div>}
      </Card>

      {runs.data && runs.data.data.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-label font-medium text-muted">Runs:</span>
          {runs.data.data.map((r) => (
            <button key={r.id} onClick={() => setRun(r.id)} aria-pressed={r.id === runId}
              className={cx("rounded-full border px-3 py-1 text-label focus-ring", r.id === runId ? "border-teal bg-teal-50 text-teal-700" : "border-line bg-white hover:bg-canvas")}>
              {dateTime(r.created_at)} · {r.scenario} · <StatusBadge status={r.status} />
            </button>
          ))}
        </div>
      )}

      {runId ? <RunView runId={runId} obs={obs.data?.data ?? []} unit={s.unit} onChange={() => runs.refetch()} /> : (
        <QueryState q={obs} isEmpty={(d) => d.data.length === 0}>
          {(d) => <ChartCard title={`${s.label}: history`} subtitle={s.scope_label} rows={d.data} columns={[{ key: "period", label: "Period" }, { key: "value", label: s.unit, fmt: num }]}>
            <LineViz data={d.data} x="period" series={[{ key: "value", label: "Observed" }]} unit={s.unit} />
          </ChartCard>}
        </QueryState>
      )}

      {seasonality.length > 0 && (
        <ChartCard title="Seasonality" subtitle="Average observed value by calendar month (history only)" rows={seasonality} columns={[{ key: "month", label: "Month" }, { key: "average", label: `Average (${s.unit})`, fmt: num }]} height={220}>
          <BarViz data={seasonality} x="month" series={[{ key: "average", label: "Average" }]} unit={s.unit} />
        </ChartCard>
      )}
    </div>
  );
}

function RunView({ runId, obs, unit, onChange }: { runId: string; obs: Obs[]; unit: string; onChange: () => void }) {
  const run = useWsQuery<Run>(`/forecasts/${runId}`, undefined, { refetchInterval: (q) => (["queued", "running"].includes(q.state.data?.data.status ?? "") ? 2000 : false) });
  const r = run.data?.data;
  const points = useWsQuery<Point[]>(r?.status === "succeeded" ? `/forecasts/${runId}/points` : null);
  const [model, setModel] = useState<string>("");
  useEffect(() => { if (r?.best_model && !model) setModel(r.best_model); }, [r?.best_model, model]);
  if (run.isLoading) return <Spinner />;
  if (run.isError) return <Notice tone="danger">{run.error.message}</Notice>;
  if (!r) return null;
  if (["queued", "running"].includes(r.status)) return <JobProgress jobId={r.job_id} label="Training and backtesting" onDone={() => { void run.refetch(); onChange(); }} />;
  if (r.status === "failed") return <Notice tone="danger" title="Forecast failed">{r.error}</Notice>;
  if (r.status === "cancelled") return <Notice tone="warn">This run was cancelled.</Notice>;
  const pts = (points.data?.data ?? []).filter((p) => p.model === (model || r.best_model));
  const rows = [
    ...obs.map((o) => ({ period: o.period, observed: o.value })),
    ...pts.map((p) => ({ period: p.period, forecast: p.prediction, lower: p.lower, upper: p.upper })),
  ];
  const last = obs[obs.length - 1];
  if (last && pts.length) { const i = obs.length - 1; (rows[i] as any).forecast = last.value; }
  return (
    <div className="space-y-4">
      <ChartCard title="History and forecast" subtitle={<>Model: {model || r.best_model} · scenario {r.scenario} · shaded band = prediction interval</>}
        actions={<><label htmlFor="fc-model" className="sr-only">Model</label><Select id="fc-model" value={model} onChange={(e) => setModel(e.target.value)} className="h-8 w-48">{r.models.map((m) => <option key={m} value={m}>{MODELS.find((x) => x[0] === m)?.[1] ?? m}</option>)}</Select></>}
        rows={rows} columns={[{ key: "period", label: "Period" }, { key: "observed", label: "Observed", fmt: num }, { key: "forecast", label: "Forecast", fmt: num }, { key: "lower", label: "Lower", fmt: num }, { key: "upper", label: "Upper", fmt: num }]}
        footnote="Forecast values are model outputs, not observations. They are labelled as forecasts everywhere they appear." height={320}>
        <LineViz data={rows} x="period" series={[{ key: "observed", label: "Observed", color: SERIES[1] }, { key: "forecast", label: "Forecast", color: "#101D30" }]} dashedKeys={["forecast"]} band={{ lower: "lower", upper: "upper", label: "Prediction interval" }} unit={unit} />
      </ChartCard>
      <Card>
        <CardHeader title="Model comparison (holdout backtest)" subtitle={`Trained on earlier periods, scored on the last ${r.holdout_periods ?? "?"} periods. No future data leaks into training.`} />
        <Table caption="Model comparison">
          <thead><tr><Th>Model</Th><Th className="text-right">MAE</Th><Th className="text-right">sMAPE</Th><Th /></tr></thead>
          <tbody>{r.metrics.map((m) => (
            <tr key={m.model}><Td>{MODELS.find((x) => x[0] === m.model)?.[1] ?? m.model}</Td><Td className="text-right tabular">{num(m.mae, { maximumFractionDigits: 2 })}</Td>
              <Td className="text-right tabular">{m.smape == null ? "Unknown" : `${num(m.smape, { maximumFractionDigits: 1 })}%`}</Td><Td>{m.model === r.best_model && <Badge tone="ok">Best</Badge>}</Td></tr>
          ))}</tbody>
        </Table>
        <div className="border-t border-line p-4"><KeyValue cols={3} items={[{ k: "Model version", v: r.model_version ?? "—" }, { k: "Horizon", v: r.horizon }, { k: "Run at", v: dateTime(r.created_at) }]} /></div>
      </Card>
      <p className="flex items-center gap-2 text-label text-muted"><LineIcon className="h-3.5 w-3.5" />Baselines are always included so you can see whether a model beats “no change”.</p>
    </div>
  );
}
