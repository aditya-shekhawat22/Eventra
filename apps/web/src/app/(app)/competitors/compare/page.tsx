"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BarViz, ChartCard } from "@/components/charts";
import { useOrganiserOptions } from "@/components/domain";
import { Card, CardHeader, EmptyState, Field, Notice, PageHeader, QueryState, Select, Table, Td, Th } from "@/components/ui";
import { countryName } from "@/lib/countries";
import { num } from "@/lib/format";
import { useWsQuery } from "@/lib/hooks";

type OrgCompare = {
  organisers: { id: string; name: string; events: number; editions: number; upcoming: number; countries: number; sectors: number; approved_claims: number }[];
  by_sector: Record<string, any>[]; by_country: Record<string, any>[]; overlap: { sector: string; organisers: string[] }[];
};

export default function CompareCompetitors() {
  const sp = useSearchParams();
  const router = useRouter();
  const ids = (sp.get("ids") ?? "").split(",").filter(Boolean).slice(0, 4);
  const opts = useOrganiserOptions();
  const q = useWsQuery<OrgCompare>(ids.length >= 2 ? "/organisers/compare" : null, { ids });
  const set = (i: number, v: string) => {
    const next = [...ids];
    if (v) next[i] = v; else next.splice(i, 1);
    router.replace(`/competitors/compare?ids=${Array.from(new Set(next.filter(Boolean))).join(",")}`);
  };
  return (
    <>
      <PageHeader title="Compare portfolios" subtitle="Tracked portfolio coverage only. This is not total company size or revenue."
        crumbs={[{ label: "Competitors", href: "/competitors" }, { label: "Compare" }]} />
      <Card className="mb-4 flex flex-wrap gap-3 p-4">
        {[0, 1, 2, 3].map((i) => (
          <Field key={i} label={`Competitor ${i + 1}`} htmlFor={`cc-${i}`}>
            <Select id={`cc-${i}`} value={ids[i] ?? ""} onChange={(e) => set(i, e.target.value)} disabled={i > ids.length} className="min-w-[200px]">
              <option value="">{i < 2 ? "Choose…" : "Optional"}</option>
              {opts.data?.data.map((o) => <option key={o.id} value={o.id} disabled={ids.includes(o.id) && ids[i] !== o.id}>{o.name}</option>)}
            </Select>
          </Field>
        ))}
      </Card>
      {ids.length < 2 ? <Card><EmptyState illustration="chart" title="Choose two to four competitors" /></Card> : (
        <QueryState q={q}>
          {({ data: d }) => {
            const series = d.organisers.map((o) => ({ key: o.id, label: o.name }));
            return (
              <div className="space-y-4">
                <Card>
                  <CardHeader title="Portfolio summary" />
                  <Table caption="Portfolio summary">
                    <thead><tr><Th>Competitor</Th><Th className="text-right">Events</Th><Th className="text-right">Editions</Th><Th className="text-right">Upcoming</Th><Th className="text-right">Countries</Th><Th className="text-right">Sectors</Th><Th className="text-right">Published claims</Th></tr></thead>
                    <tbody>{d.organisers.map((o) => (
                      <tr key={o.id}><Td><Link className="link" href={`/competitors/${o.id}`}>{o.name}</Link></Td>
                        {[o.events, o.editions, o.upcoming, o.countries, o.sectors, o.approved_claims].map((v, i) => <Td key={i} className="text-right tabular">{num(v)}</Td>)}</tr>
                    ))}</tbody>
                  </Table>
                </Card>
                <div className="grid gap-4 xl:grid-cols-2">
                  <ChartCard title="Editions by sector" rows={d.by_sector} columns={[{ key: "sector", label: "Sector" }, ...series.map((s) => ({ key: s.key, label: s.label, fmt: num }))]}>
                    <BarViz data={d.by_sector} x="sector" series={series} />
                  </ChartCard>
                  <ChartCard title="Editions by country" rows={d.by_country.map((r) => ({ ...r, name: countryName(r.country) }))} columns={[{ key: "name", label: "Country" }, ...series.map((s) => ({ key: s.key, label: s.label, fmt: num }))]}>
                    <BarViz data={d.by_country.map((r) => ({ ...r, name: countryName(r.country) }))} x="name" series={series} />
                  </ChartCard>
                </div>
                {d.overlap.length > 0 && <Notice tone="blue" title="Shared sectors">{d.overlap.map((o) => `${o.sector}: ${o.organisers.join(", ")}`).join(" · ")}</Notice>}
              </div>
            );
          }}
        </QueryState>
      )}
    </>
  );
}
