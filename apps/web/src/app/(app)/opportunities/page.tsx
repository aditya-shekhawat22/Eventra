"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CountrySelect, SectorSelect, useSectors } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, CardHeader, EmptyState, FilterBar, Notice, PageHeader, ProgressBar, QueryState, Table, Tabs, Td, Th } from "@/components/ui";
import { request, wsPath, type ApiError } from "@/lib/api";
import { countryName } from "@/lib/countries";
import { num, pct, relTime } from "@/lib/format";
import { useUrlFilters, useWsQuery } from "@/lib/hooks";
import { COMPONENTS, type Component } from "@/lib/opportunity";
import { useSession } from "@/lib/session";

type Signal = { value: number | null; evidence_count: number };
type ScreenRow = { country: string; sector_id: string; sector: string; components: Record<Component, Signal>; coverage: number; score: number | null; missing: string[]; existing_id?: string | null };
type PipeRow = { id: string; title: string; country: string; sector: string; score: number | null; coverage: number; status: string; owner_name: string; updated_at: string };

type Tab = "screen" | "pipeline";

export default function OpportunitiesPage() {
  const [f, setF, reset] = useUrlFilters({ tab: "screen", sector: "", country: "", status: "" });
  const tab = (f.tab || "screen") as Tab;
  return (
    <>
      <PageHeader title="Market opportunity finder" subtitle="Score = 0.35 × demand + 0.25 × low competition + 0.25 × growth + 0.15 × feasibility. Every input needs evidence; any missing input means no score."
        crumbs={[{ label: "Market" }, { label: "Opportunities" }]} />
      <Tabs<Tab> className="mb-4" value={tab} onChange={(t) => setF({ tab: t })} tabs={[{ id: "screen", label: "Market screening" }, { id: "pipeline", label: "Pipeline & review" }]} />
      {tab === "screen" ? <Screen f={f} setF={setF} reset={reset} /> : <Pipeline status={f.status} setStatus={(status) => setF({ status })} />}
    </>
  );
}

function Screen({ f, setF, reset }: { f: Record<string, string>; setF: (p: any) => void; reset: () => void }) {
  const { slug, can } = useSession();
  const router = useRouter();
  const toast = useToast();
  const sectors = useSectors();
  const q = useWsQuery<ScreenRow[]>(f.sector || f.country ? "/opportunities/screen" : null, { sector: f.sector, country: f.country });
  const [busy, setBusy] = useState<string | null>(null);
  const save = async (r: ScreenRow) => {
    setBusy(r.country + r.sector_id);
    try {
      const res = await request<{ data: { id: string } }>(wsPath(slug, "/opportunities"), { body: { country: r.country, sector_id: r.sector_id, title: `${r.sector} in ${countryName(r.country)}` } });
      toast.ok("Hypothesis saved"); router.push(`/opportunities/${res.data.id}`);
    } catch (e) { toast.error("Couldn't save", (e as ApiError).message); } finally { setBusy(null); }
  };
  return (
    <>
      <FilterBar onReset={reset}>
        <SectorSelect value={f.sector} onChange={(sector) => setF({ sector })} allLabel="Choose a sector…" />
        <CountrySelect value={f.country} onChange={(country) => setF({ country })} allLabel="All countries" />
      </FilterBar>
      {!f.sector && !f.country ? <Card><EmptyState illustration="map" title="Pick a sector or country to screen" body="Compare countries for one sector, or sectors within one country." /></Card> : (
        <Card>
          <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No markets to compare" />}>
            {(d) => (
              <Table caption="Market screening">
                <thead><tr><Th>Market</Th>{COMPONENTS.map((c) => <Th key={c.key} className="text-right" title={c.help}>{c.label}</Th>)}<Th>Evidence coverage</Th><Th className="text-right">Score</Th><Th /></tr></thead>
                <tbody>{d.data.map((r) => (
                  <tr key={r.country + r.sector_id}>
                    <Td><span className="font-medium">{countryName(r.country)}</span><p className="text-label text-muted">{r.sector}</p></Td>
                    {COMPONENTS.map((c) => {
                      const s = r.components[c.key];
                      return <Td key={c.key} className="text-right tabular">{s.value == null ? <span className="text-warn">Missing</span> : num(s.value)}<p className="text-[11px] text-muted">{s.evidence_count} source{s.evidence_count === 1 ? "" : "s"}</p></Td>;
                    })}
                    <Td className="w-36"><ProgressBar value={r.coverage} label="Evidence coverage" /><span className="text-[11px] text-muted">{pct(r.coverage)}</span></Td>
                    <Td className="text-right">{r.score == null ? <Badge tone="warn" title={`Missing: ${r.missing.join(", ")}`}>Insufficient evidence</Badge> : <span className="text-[16px] font-semibold tabular">{num(r.score)}</span>}</Td>
                    <Td className="whitespace-nowrap">{r.existing_id ? <Link className="link text-label" href={`/opportunities/${r.existing_id}`}>Open</Link>
                      : can("write") && <Button size="sm" loading={busy === r.country + r.sector_id} onClick={() => save(r)} icon={<Plus className="h-3.5 w-3.5" />}>Save hypothesis</Button>}</Td>
                  </tr>
                ))}</tbody>
              </Table>
            )}
          </QueryState>
        </Card>
      )}
      {sectors.data && <p className="mt-3 text-label text-muted">Scores are hypotheses for investigation, not recommendations. Demo inputs are synthetic.</p>}
    </>
  );
}

function Pipeline({ status, setStatus }: { status: string; setStatus: (s: string) => void }) {
  const q = useWsQuery<PipeRow[]>("/opportunities", { status, limit: 100 });
  const cols = ["draft", "submitted", "approved", "rejected"];
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        {["", ...cols].map((s) => <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s} className={`rounded-full border px-3 py-1 text-label focus-ring ${status === s ? "border-teal bg-teal-50 text-teal-700" : "border-line bg-white"}`}>{s ? s[0].toUpperCase() + s.slice(1) : "All"}</button>)}
      </div>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<Card><EmptyState title="No opportunities yet" body="Screen a market and save a hypothesis to start the pipeline." /></Card>}>
        {(d) => (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {cols.filter((c) => !status || c === status).map((c) => (
              <Card key={c}>
                <CardHeader title={c[0].toUpperCase() + c.slice(1)} subtitle={`${d.data.filter((x) => x.status === c).length} items`} />
                <ul className="divide-y divide-line">
                  {d.data.filter((x) => x.status === c).map((o) => (
                    <li key={o.id} className="px-4 py-3">
                      <Link href={`/opportunities/${o.id}`} className="font-medium hover:underline focus-ring rounded">{o.title}</Link>
                      <div className="mt-1 flex items-center justify-between text-label text-muted">
                        <span>{o.owner_name} · {relTime(o.updated_at)}</span>
                        {o.score == null ? <Badge tone="warn">No score</Badge> : <span className="font-semibold text-ink tabular">{num(o.score)}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </QueryState>
      <Notice tone="blue">Analysts submit hypotheses; managers approve or reject them. Viewers can read but not decide.</Notice>
    </>
  );
}
