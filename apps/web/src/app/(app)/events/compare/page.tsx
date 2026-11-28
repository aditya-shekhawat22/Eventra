"use client";

import { FileText, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { DateCell, RecordFlags, SourceLink } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Button, Card, CardHeader, EmptyState, Input, Notice, PageHeader, QueryState, Spinner, Table, Td, Th } from "@/components/ui";
import { countryName } from "@/lib/countries";
import { num } from "@/lib/format";
import { useDebounced, useWsMutation, useWsQuery } from "@/lib/hooks";

type CompareEvent = {
  id: string; name: string; organiser: string; organiser_id: string; sector?: string | null; canonical_url?: string | null;
  verification_status?: string | null; synthetic?: boolean;
  edition?: { id: string; label?: string | null; start_date?: string | null; end_date?: string | null; city?: string | null; country?: string | null } | null;
  metrics: Record<string, { value: number | null; unit?: string | null; period?: string | null; source_url?: string | null } | undefined>;
};
type Compare = { events: CompareEvent[]; metric_keys: { key: string; label: string; unit?: string | null }[]; warnings: string[] };

export default function ComparePage() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const ids = (sp.get("ids") ?? "").split(",").filter(Boolean).slice(0, 4);
  const setIds = (next: string[]) => router.replace(`/events/compare?ids=${next.join(",")}`);
  const q = useWsQuery<Compare>(ids.length ? "/events/compare" : null, { ids });
  const [search, setSearch] = useState("");
  const dq = useDebounced(search, 250);
  const hits = useWsQuery<{ id: string; name: string; organiser: string }[]>(dq.length >= 2 ? "/events" : null, { q: dq, limit: 8, group: "event" });
  const report = useWsMutation<any, { data: { id: string } }>("POST", "/reports", {
    onSuccess: (r) => { toast.ok("Comparison report drafted"); router.push(`/reports/${r.data.id}`); },
  });

  return (
    <>
      <PageHeader title="Compare events" subtitle="Side-by-side metrics for 2–4 events. Figures are aligned only when unit and period match; no rankings are inferred."
        crumbs={[{ label: "Events", href: "/events" }, { label: "Compare" }]}
        actions={<Button variant="primary" icon={<FileText className="h-4 w-4" />} disabled={ids.length < 2} loading={report.isPending}
          onClick={() => report.mutate({ type: "comparison", title: "Event comparison", params: { event_ids: ids } })}>Export as report</Button>} />

      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(q.data?.data.events ?? []).map((e) => (
            <span key={e.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-3 py-1 text-label font-medium">
              {e.name}
              <button aria-label={`Remove ${e.name}`} className="rounded-full p-0.5 hover:bg-white focus-ring" onClick={() => setIds(ids.filter((x) => x !== e.id))}><X className="h-3 w-3" /></button>
            </span>
          ))}
          {ids.length < 4 && (
            <div className="relative">
              <label htmlFor="cmp-add" className="sr-only">Add an event</label>
              <Input id="cmp-add" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Add an event…" className="w-64" />
              {dq.length >= 2 && (
                <ul className="absolute z-30 mt-1 w-80 rounded-lg border border-line bg-white p-1 shadow-pop">
                  {hits.isLoading ? <li className="p-2"><Spinner /></li> : (hits.data?.data ?? []).filter((h) => !ids.includes(h.id)).map((h) => (
                    <li key={h.id}><button className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-body hover:bg-canvas focus-ring"
                      onClick={() => { setIds([...ids, h.id]); setSearch(""); }}><Plus className="h-3.5 w-3.5 text-muted" />{h.name}<span className="text-label text-muted">· {h.organiser}</span></button></li>
                  ))}
                  {hits.data && hits.data.data.length === 0 && <li className="p-2 text-body text-muted">No matches</li>}
                </ul>
              )}
            </div>
          )}
        </div>
      </Card>

      {ids.length < 2 && !q.data ? (
        <Card><EmptyState illustration="search" title="Pick at least two events" body="Add events above, or select them from the events table." action={<Link href="/events" className="link">Go to events</Link>} /></Card>
      ) : (
        <QueryState q={q}>
          {({ data: d }) => (
            <div className="space-y-4">
              {d.warnings.map((w, i) => <Notice key={i} tone="warn">{w}</Notice>)}
              <Card>
                <CardHeader title="Aligned comparison" subtitle="Latest edition of each event" />
                <Table caption="Event comparison">
                  <thead><tr><Th>Attribute</Th>{d.events.map((e) => <Th key={e.id}><Link href={`/events/${e.id}`} className="link normal-case">{e.name}</Link></Th>)}</tr></thead>
                  <tbody>
                    <Row label="Organiser" cells={d.events.map((e) => <Link key={e.id} className="link" href={`/competitors/${e.organiser_id}`}>{e.organiser}</Link>)} />
                    <Row label="Sector" cells={d.events.map((e) => e.sector ?? "—")} />
                    <Row label="Edition" cells={d.events.map((e) => e.edition?.label ?? "—")} />
                    <Row label="Dates" cells={d.events.map((e) => <DateCell key={e.id} start={e.edition?.start_date} end={e.edition?.end_date} />)} />
                    <Row label="Location" cells={d.events.map((e) => `${e.edition?.city ? e.edition.city + ", " : ""}${countryName(e.edition?.country)}`)} />
                    <Row label="Status" cells={d.events.map((e) => <RecordFlags key={e.id} verification={e.verification_status} synthetic={e.synthetic} />)} />
                    {d.metric_keys.map((m) => (
                      <Row key={m.key} label={`${m.label}${m.unit ? ` (${m.unit})` : ""}`} cells={d.events.map((e) => {
                        const v = e.metrics[m.key];
                        if (!v || v.value === null) return <span key={e.id} className="text-muted">Unknown</span>;
                        return <span key={e.id}><span className="tabular font-medium">{num(v.value)}</span>{v.unit && v.unit !== m.unit && <span className="ml-1 text-label text-warn">{v.unit}</span>}
                          {v.period && <span className="block text-label text-muted">{v.period}</span>}
                          {v.source_url && <span className="block text-label"><SourceLink url={v.source_url}>source</SourceLink></span>}</span>;
                      })} />
                    ))}
                    <Row label="Official site" cells={d.events.map((e) => <SourceLink key={e.id} url={e.canonical_url} />)} />
                  </tbody>
                </Table>
              </Card>
              <Card>
                <CardHeader title="Date timeline" subtitle="Edition dates on a shared axis" />
                <Timeline events={d.events} />
              </Card>
            </div>
          )}
        </QueryState>
      )}
    </>
  );
}

function Row({ label, cells }: { label: string; cells: React.ReactNode[] }) {
  return <tr><Td className="whitespace-nowrap font-medium text-ink-soft">{label}</Td>{cells.map((c, i) => <Td key={i}>{c}</Td>)}</tr>;
}

function Timeline({ events }: { events: CompareEvent[] }) {
  const dated = events.filter((e) => e.edition?.start_date && e.edition?.end_date);
  if (!dated.length) return <EmptyState compact title="No dated editions" />;
  const t = (s: string) => new Date(s + "T00:00:00Z").getTime();
  const min = Math.min(...dated.map((e) => t(e.edition!.start_date!))) - 7 * 864e5;
  const max = Math.max(...dated.map((e) => t(e.edition!.end_date!))) + 7 * 864e5;
  const pos = (s: string) => ((t(s) - min) / (max - min)) * 100;
  return (
    <ul className="space-y-3 p-4">
      {dated.map((e) => (
        <li key={e.id} className="grid grid-cols-[160px_1fr] items-center gap-3">
          <span className="truncate text-label font-medium">{e.name}</span>
          <div className="relative h-6 rounded bg-canvas">
            <div className="absolute top-1 h-4 rounded bg-teal" title={`${e.edition!.start_date} – ${e.edition!.end_date}`}
              style={{ left: `${pos(e.edition!.start_date!)}%`, width: `max(6px, ${pos(e.edition!.end_date!) + (864e5 / (max - min)) * 100 - pos(e.edition!.start_date!)}%)` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
