"use client";

import { AlertTriangle, CalendarClock, CalendarRange, Database, Gauge, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarViz, ChartCard, Kpi, LineViz } from "@/components/charts";
import { ComingSoonInline } from "@/components/coming-soon";
import { CountrySelect, DateCell, DateRangeFields, OrganiserSelect, SavedViews, SectorSelect } from "@/components/domain";
import { Card, CardHeader, EmptyState, FilterBar, Notice, PageHeader, QueryState, Skeleton, StatusBadge, Table, Td, Th } from "@/components/ui";
import { countryName } from "@/lib/countries";
import { num, pct, relTime, titleCase } from "@/lib/format";
import { adaptDashboard } from "@/lib/adapters";
import { useFeature } from "@/lib/features";
import { useUrlFilters, useWsQuery } from "@/lib/hooks";

type Dashboard = {
  kpis: {
    verified_events: number; tracked_events: number; monitored_organisers: number; upcoming_events: number;
    open_alerts: number; coverage: number | null;
  };
  trend: { period: string; verified: number; tracked: number }[];
  by_sector: { sector_id: string; sector: string; count: number }[];
  by_country: { country: string; count: number }[];
  portfolio: { organiser_id: string; organiser: string; events: number; upcoming: number; countries: number; sectors: number }[];
  upcoming: { edition_id: string; event_id: string; event: string; organiser: string; start_date: string; end_date: string; country: string; city?: string }[];
  recent_changes: { id: string; entity_type: string; entity_id: string; title: string; summary: string; created_at: string; href?: string }[];
  recent_alerts: { id: string; title: string; severity: string; created_at: string }[];
};

const DEFAULTS = { from: "", to: "", sector: "", country: "", organiser: "" };

function KpiSkeleton() {
  return <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[104px] rounded-card" />)}</div>;
}

export default function DashboardPage() {
  const router = useRouter();
  const [f, setF, reset] = useUrlFilters(DEFAULTS);
  const full = useFeature("dashboard.full");
  const q = useWsQuery<Dashboard>("/dashboard", full ? f : undefined);
  const params = (extra: Record<string, string> = {}) =>
    new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v) as [string, string][]).toString();
  const drill = (extra: Record<string, string>) => router.push(`/events?${params(extra)}`);
  const drillHref = (extra: Record<string, string> = {}) => `/events?${params(extra)}`;

  return (
    <>
      <PageHeader title="Executive dashboard" subtitle="Portfolio, market coverage and recent change across tracked exhibitions." crumbs={[{ label: "Dashboard" }]} />
      {!full && <div className="mb-4"><ComingSoonInline label="Date, sector, country and organiser filters with saved views" /></div>}
      {full && <FilterBar onReset={reset}>
        <DateRangeFields from={f.from} to={f.to} onChange={setF} />
        <SectorSelect value={f.sector} onChange={(sector) => setF({ sector })} />
        <CountrySelect value={f.country} onChange={(country) => setF({ country })} />
        <OrganiserSelect value={f.organiser} onChange={(organiser) => setF({ organiser })} />
        <SavedViews module="dashboard" current={f} onApply={(v) => setF({ ...DEFAULTS, ...v })} />
      </FilterBar>}

      <QueryState q={q} skeleton={<KpiSkeleton />}>
        {({ data: raw }) => { const d = adaptDashboard(raw) as Dashboard; return (
          <div className="space-y-4">
            <div className={full ? "grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6" : "grid grid-cols-2 gap-4 xl:grid-cols-4"}>
              {full && <Kpi label="Verified events" value={num(d.kpis.verified_events)} icon={<CalendarRange className="h-4 w-4" />} tone="teal"
                hint={`of ${num(d.kpis.tracked_events)} tracked`} href={drillHref({ verification: "verified" })} />}
              <Kpi label="Tracked events" value={num(d.kpis.tracked_events)} icon={<Database className="h-4 w-4" />}
                hint="Events Eventra monitors, not total market size" href={drillHref()} />
              <Kpi label="Monitored organisers" value={num(d.kpis.monitored_organisers)} icon={<Users className="h-4 w-4" />} href="/competitors" />
              <Kpi label="Upcoming (90 days)" value={num(d.kpis.upcoming_events)} icon={<CalendarClock className="h-4 w-4" />} href={drillHref({ status: "upcoming" })} />
              <Kpi label="Open alerts" value={num(d.kpis.open_alerts)} icon={<AlertTriangle className="h-4 w-4" />} tone={d.kpis.open_alerts ? "warn" : "neutral"} href="/alerts" />
              {full && <Kpi label="Data coverage" value={pct(d.kpis.coverage)} icon={<Gauge className="h-4 w-4" />} hint="Verified records with all required fields" />}
            </div>

            <div className="grid gap-4 xl:grid-cols-12">
              <ChartCard className="xl:col-span-8" title="Tracked editions by month" subtitle="Verified vs all tracked editions, by start month"
                rows={d.trend} columns={[{ key: "period", label: "Month" }, { key: "verified", label: "Verified", fmt: num }, { key: "tracked", label: "Tracked", fmt: num }]}>
                <LineViz data={d.trend} x="period" series={full ? [{ key: "verified", label: "Verified" }, { key: "tracked", label: "All tracked" }] : [{ key: "tracked", label: "Tracked editions" }]} />
              </ChartCard>
              {!full ? <div className="xl:col-span-4"><ComingSoonInline label="Sector breakdown" /></div> : <ChartCard className="xl:col-span-4" title="By sector" subtitle="Click a bar to drill down" rows={d.by_sector}
                columns={[{ key: "sector", label: "Sector" }, { key: "count", label: "Editions", fmt: num }]}>
                <BarViz horizontal data={d.by_sector} x="sector" series={[{ key: "count", label: "Editions" }]} onSelect={(r) => drill({ sector: r.sector_id })} />
              </ChartCard>}
            </div>

            <div className="grid gap-4 xl:grid-cols-12">
              <ChartCard className="xl:col-span-5" title="By country" subtitle="Top countries by tracked editions · click to drill down"
                rows={d.by_country.map((r) => ({ ...r, name: countryName(r.country) }))}
                columns={[{ key: "name", label: "Country" }, { key: "count", label: "Editions", fmt: num }]}>
                <BarViz horizontal data={d.by_country.slice(0, 12).map((r) => ({ ...r, name: countryName(r.country) }))} x="name"
                  series={[{ key: "count", label: "Editions", color: "#2563EB" }]} onSelect={(r) => drill({ country: r.country })} />
              </ChartCard>
              {!full ? <div className="xl:col-span-7"><ComingSoonInline label="Portfolio comparison" /></div> : <Card className="xl:col-span-7">
                <CardHeader title="Portfolio comparison" subtitle="Tracked portfolio per organiser for the current filters" actions={<Link href="/competitors/compare" className="link text-label">Compare in detail</Link>} />
                {d.portfolio.length === 0 ? <EmptyState compact title="No organisers match" body="Clear filters to see the full portfolio." /> : (
                  <Table caption="Portfolio comparison">
                    <thead><tr><Th>Organiser</Th><Th className="text-right">Editions</Th><Th className="text-right">Upcoming</Th><Th className="text-right">Countries</Th><Th className="text-right">Sectors</Th></tr></thead>
                    <tbody>
                      {d.portfolio.slice(0, 10).map((p) => (
                        <tr key={p.organiser_id} className="hover:bg-canvas/60">
                          <Td><Link className="link" href={`/competitors/${p.organiser_id}`}>{p.organiser}</Link></Td>
                          <Td className="text-right tabular"><Link className="link" href={drillHref({ organiser: p.organiser_id })}>{num(p.events)}</Link></Td>
                          <Td className="text-right tabular">{num(p.upcoming)}</Td>
                          <Td className="text-right tabular">{num(p.countries)}</Td>
                          <Td className="text-right tabular">{num(p.sectors)}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>}
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <Card>
                <CardHeader title="Upcoming editions" actions={<Link href="/conflicts" className="link text-label">Calendar</Link>} />
                {d.upcoming.length === 0 ? <EmptyState compact title="Nothing upcoming" body="No editions start in the next 90 days for these filters." /> : (
                  <ul className="divide-y divide-line">
                    {d.upcoming.slice(0, 8).map((u) => (
                      <li key={u.edition_id} className="px-4 py-2.5">
                        <Link href={`/events/${u.event_id}?edition=${u.edition_id}`} className="block rounded focus-ring">
                          <p className="truncate text-body font-medium text-ink hover:underline">{u.event}</p>
                          <p className="text-label text-muted"><DateCell start={u.start_date} end={u.end_date} /> · {u.city ? `${u.city}, ` : ""}{countryName(u.country)} · {u.organiser}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              {!full ? <ComingSoonInline label="Recent changes" /> : <Card>
                <CardHeader title="Recent changes" actions={<Link href="/review" className="link text-label">Review queue</Link>} />
                {d.recent_changes.length === 0 ? <EmptyState compact title="No recent changes" body="Approved changes from sources and imports appear here." /> : (
                  <ul className="divide-y divide-line">
                    {d.recent_changes.slice(0, 8).map((c) => (
                      <li key={c.id} className="px-4 py-2.5">
                        <p className="text-body font-medium text-ink">{c.href ? <Link className="hover:underline focus-ring rounded" href={c.href}>{c.title}</Link> : c.title}</p>
                        <p className="text-label text-muted">{titleCase(c.entity_type)} · {c.summary} · {relTime(c.created_at)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>}
              {!full ? <ComingSoonInline label="Recent alerts summary" /> : <Card>
                <CardHeader title="Recent alerts" actions={<Link href="/alerts" className="link text-label">All alerts</Link>} />
                {d.recent_alerts.length === 0 ? <EmptyState compact title="No alerts" body="Create a watchlist to get alerted on material changes." action={<Link href="/alerts?tab=watchlists" className="link">Create watchlist</Link>} /> : (
                  <ul className="divide-y divide-line">
                    {d.recent_alerts.slice(0, 8).map((a) => (
                      <li key={a.id} className="flex items-start gap-2 px-4 py-2.5">
                        <StatusBadge status={a.severity} />
                        <Link href={`/alerts?focus=${a.id}`} className="min-w-0 flex-1 rounded focus-ring">
                          <p className="truncate text-body text-ink hover:underline">{a.title}</p>
                          <p className="text-label text-muted">{relTime(a.created_at)}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>}
            </div>
            <Notice tone="blue">Counts are computed from published records in this workspace only. Unknown metrics are shown as “Unknown”, never zero.</Notice>
          </div>
        ); }}
      </QueryState>
    </>
  );
}
