"use client";

import { CalendarDays, List, Settings2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CountrySelect, DateCell, DateRangeFields, EvidenceList, SectorSelect, type EvidenceRef } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, Checkbox, Dialog, Drawer, EmptyState, Field, FilterBar, KeyValue, Notice, PageHeader, QueryState, Select, Spinner,
  StatusBadge, Table, Td, Textarea, Th, cx, useDisclosure,
} from "@/components/ui";
import { countryName } from "@/lib/countries";
import { dateOnly } from "@/lib/format";
import { useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type Side = { event_id: string; event: string; edition_id: string; start_date: string; end_date: string; city?: string | null; country?: string | null; organiser: string; sector?: string | null };
type Conflict = {
  id: string; a: Side; b: Side; overlap_days: number; severity: "high" | "medium" | "low"; audience_overlap: "confirmed" | "possible" | "none";
  shared_exhibitors?: number | null; rationale: string; status: "open" | "dismissed"; dismissed_note?: string | null;
};
type ConflictDetail = Conflict & {
  evidence: EvidenceRef[];
  alternatives: { start_date: string; end_date: string; conflicts: number; note: string }[];
};

const DEFAULTS = { sector: "", country: "", from: "", to: "", severity: "", status: "open", audience: "", view: "" };

export default function ConflictsPage() {
  const { can } = useSession();
  const [f, setF, reset] = useUrlFilters(DEFAULTS);
  const { view, ...filters } = f;
  const q = useWsQuery<Conflict[]>("/conflicts", { ...filters, limit: 500 });
  const [focus, setFocus] = useState<string | null>(null);
  const settings = useDisclosure();
  return (
    <>
      <PageHeader title="Event conflict detector" subtitle="Overlapping editions in the same sector and region. Overlap days are inclusive."
        crumbs={[{ label: "Market" }, { label: "Conflicts" }]}
        actions={can("admin") && <Button icon={<Settings2 className="h-4 w-4" />} onClick={settings.onOpen}>Detection rules</Button>} />
      <FilterBar onReset={reset}>
        <SectorSelect value={f.sector} onChange={(sector) => setF({ sector })} />
        <CountrySelect value={f.country} onChange={(country) => setF({ country })} />
        <DateRangeFields from={f.from} to={f.to} onChange={setF} idPrefix="cf" />
        <Field label="Severity" htmlFor="cf-sev"><Select id="cf-sev" value={f.severity} onChange={(e) => setF({ severity: e.target.value })}>
          <option value="">Any</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
        <Field label="Audience overlap" htmlFor="cf-aud"><Select id="cf-aud" value={f.audience} onChange={(e) => setF({ audience: e.target.value })}>
          <option value="">Any</option><option value="confirmed">Confirmed</option><option value="possible">Possible</option></Select></Field>
        <Field label="Status" htmlFor="cf-status"><Select id="cf-status" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
          <option value="open">Open</option><option value="dismissed">Dismissed</option><option value="">All</option></Select></Field>
      </FilterBar>
      <div className="mb-3 inline-flex rounded-lg border border-line bg-white p-0.5" role="group" aria-label="View">
        {[{ id: "", label: "List", icon: List }, { id: "month", label: "Month", icon: CalendarDays }].map((v) => (
          <button key={v.id} aria-pressed={view === v.id} onClick={() => setF({ view: v.id })}
            className={cx("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-label font-medium focus-ring", view === v.id ? "bg-canvas text-ink" : "text-muted")}><v.icon className="h-3.5 w-3.5" />{v.label}</button>
        ))}
      </div>
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0}
          empty={<EmptyState illustration="search" title="No conflicts" body="No overlapping editions match these filters. Changed dates are re-checked automatically." />}>
          {(d) => view === "month" ? <MonthView rows={d.data} onOpen={setFocus} /> : (
            <Table caption="Conflicts">
              <thead><tr><Th>Edition A</Th><Th>Edition B</Th><Th className="text-right">Overlap</Th><Th>Severity</Th><Th>Audience</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>{d.data.map((c) => (
                <tr key={c.id} className="hover:bg-canvas/60">
                  <Td><SideCell s={c.a} /></Td><Td><SideCell s={c.b} /></Td>
                  <Td className="text-right tabular font-semibold">{c.overlap_days} day{c.overlap_days === 1 ? "" : "s"}</Td>
                  <Td><StatusBadge status={c.severity} /></Td>
                  <Td><AudienceBadge c={c} /></Td>
                  <Td className="text-right"><Button size="sm" onClick={() => setFocus(c.id)}>Explain</Button></Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </QueryState>
      </Card>
      <ConflictDrawer id={focus} onClose={() => setFocus(null)} />
      <RulesDialog open={settings.open} onClose={settings.onClose} />
    </>
  );
}

function SideCell({ s }: { s: Side }) {
  return (
    <div>
      <Link href={`/events/${s.event_id}?edition=${s.edition_id}`} className="font-medium hover:underline focus-ring rounded">{s.event}</Link>
      <p className="text-label text-muted"><DateCell start={s.start_date} end={s.end_date} /> · {s.city ? `${s.city}, ` : ""}{countryName(s.country)}</p>
      <p className="text-label text-muted">{s.organiser}</p>
    </div>
  );
}

function AudienceBadge({ c }: { c: Conflict }) {
  if (c.audience_overlap === "confirmed") return <Badge tone="danger" title="Shared exhibitors confirmed in public lists">Confirmed{c.shared_exhibitors ? ` · ${c.shared_exhibitors} shared` : ""}</Badge>;
  if (c.audience_overlap === "possible") return <Badge tone="warn" title="Same sector and region; no shared-exhibitor evidence yet">Possible</Badge>;
  return <Badge>None found</Badge>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function MonthView({ rows, onOpen }: { rows: Conflict[]; onOpen: (id: string) => void }) {
  const first = rows[0]?.a.start_date;
  const [c, setC] = useState(() => { const d = first ? new Date(first + "T00:00:00Z") : new Date(); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const days = new Date(Date.UTC(c.y, c.m + 1, 0)).getUTCDate();
  const offset = (new Date(Date.UTC(c.y, c.m, 1)).getUTCDay() + 6) % 7;
  const iso = (d: number) => `${c.y}-${String(c.m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const overlapOn = (x: Conflict, day: string) => {
    const s = x.a.start_date > x.b.start_date ? x.a.start_date : x.b.start_date;
    const e = x.a.end_date < x.b.end_date ? x.a.end_date : x.b.end_date;
    return s <= day && day <= e;
  };
  const shift = (n: number) => setC((p) => { const m = p.m + n; return { y: p.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 }; });
  return (
    <div className="p-4">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-[16px] font-semibold">{MONTHS[c.m]} {c.y}</h2>
        <div className="flex gap-2"><Button size="sm" onClick={() => shift(-1)}>Previous</Button><Button size="sm" onClick={() => shift(1)}>Next</Button></div></div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-line bg-line">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="bg-canvas px-2 py-1 text-label font-semibold text-muted">{d}</div>)}
        {Array.from({ length: offset }).map((_, i) => <div key={`o${i}`} className="min-h-[84px] bg-white/60" />)}
        {Array.from({ length: days }).map((_, i) => {
          const items = rows.filter((x) => overlapOn(x, iso(i + 1)));
          return (
            <div key={i} className="min-h-[84px] bg-white p-1.5">
              <p className="text-label text-muted">{i + 1}</p>
              {items.slice(0, 2).map((x) => (
                <button key={x.id} onClick={() => onOpen(x.id)} title={`${x.a.event} × ${x.b.event}`}
                  className={cx("mt-0.5 block w-full truncate rounded px-1 text-left text-[11px] font-medium focus-ring", x.severity === "high" ? "bg-danger-50 text-danger" : x.severity === "medium" ? "bg-warn-50 text-warn" : "bg-slate-100 text-slate-700")}>
                  {x.a.event} × {x.b.event}
                </button>
              ))}
              {items.length > 2 && <p className="text-[11px] text-muted">+{items.length - 2} more</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ConflictDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useSession();
  const toast = useToast();
  const q = useWsQuery<ConflictDetail>(id ? `/conflicts/${id}` : null);
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [id]);
  const dismiss = useWsMutation<any>("POST", `/conflicts/${id}/dismiss`, { onSuccess: () => { toast.ok("Conflict dismissed"); onClose(); } });
  const reopen = useWsMutation<any>("POST", `/conflicts/${id}/reopen`, { onSuccess: () => toast.ok("Conflict reopened") });
  return (
    <Drawer open={!!id} onClose={onClose} title="Conflict explanation" width="max-w-2xl">
      {q.isLoading ? <Spinner /> : q.data && (() => {
        const c = q.data.data;
        return (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2"><Card className="p-3"><SideCell s={c.a} /></Card><Card className="p-3"><SideCell s={c.b} /></Card></div>
            <KeyValue cols={3} items={[
              { k: "Overlap (inclusive)", v: `${c.overlap_days} day${c.overlap_days === 1 ? "" : "s"}` }, { k: "Severity", v: <StatusBadge status={c.severity} /> },
              { k: "Audience overlap", v: <AudienceBadge c={c} /> },
            ]} />
            <div><h3 className="mb-1 text-body font-semibold">Why this is a conflict</h3><p className="text-body text-ink-soft">{c.rationale}</p>
              <p className="mt-1 text-label text-muted">Overlap = max(0, min(end) − max(start) + 1) days. “Possible” means same sector and region without shared-exhibitor evidence; “confirmed” requires public exhibitor-list matches.</p></div>
            <div><h3 className="mb-2 text-body font-semibold">Shared audience evidence</h3><EvidenceList items={c.evidence} empty="No shared-exhibitor evidence. Audience overlap is only possible, not confirmed." /></div>
            <div>
              <h3 className="mb-2 text-body font-semibold">Alternative dates for {c.b.event}</h3>
              {c.alternatives.length === 0 ? <p className="text-body text-muted">No conflict-free window found within ±8 weeks.</p> : (
                <Table caption="Alternative dates"><thead><tr><Th>Window</Th><Th className="text-right">Remaining conflicts</Th><Th>Note</Th></tr></thead>
                  <tbody>{c.alternatives.map((a, i) => <tr key={i}><Td>{dateOnly(a.start_date)} – {dateOnly(a.end_date)}</Td><Td className="text-right tabular">{a.conflicts}</Td><Td className="text-label text-muted">{a.note}</Td></tr>)}</tbody></Table>
              )}
              <p className="mt-1 text-label text-muted">Suggestions keep the same duration and weekday pattern; they don't account for venue availability.</p>
            </div>
            {can("review") && (c.status === "open" ? (
              <div className="space-y-2 border-t border-line pt-4">
                <Field label="Dismiss with note" htmlFor="cf-note" hint="Explain why this isn't a real conflict (kept in audit history)">
                  <Textarea id="cf-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <div className="flex justify-end"><Button variant="primary" loading={dismiss.isPending} disabled={!note.trim()} onClick={() => dismiss.mutate({ note })}>Dismiss conflict</Button></div>
              </div>
            ) : (
              <Notice tone="blue" title="Dismissed">{c.dismissed_note}<div className="mt-2"><Button size="sm" loading={reopen.isPending} onClick={() => reopen.mutate({})}>Reopen</Button></div></Notice>
            ))}
          </div>
        );
      })()}
      {q.isError && <Notice tone="danger">{q.error.message}</Notice>}
    </Drawer>
  );
}

function RulesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const q = useWsQuery<{ same_sector: boolean; region_level: "country" | "region" | "global"; min_overlap_days: number }>(open ? "/conflicts/settings" : null);
  const [f, setF] = useState<{ same_sector: boolean; region_level: string; min_overlap_days: number } | null>(null);
  useEffect(() => { if (q.data) setF(q.data.data); }, [q.data]);
  const m = useWsMutation<any>("PATCH", "/conflicts/settings", { onSuccess: () => { toast.ok("Rules saved", "Conflicts are being recomputed."); onClose(); } });
  const val = useMemo(() => f, [f]);
  return (
    <Dialog open={open} onClose={onClose} title="Detection rules" description="Changes trigger a full recompute for this workspace."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} disabled={!val} onClick={() => m.mutate(val)}>Save</Button></>}>
      {!f ? <Spinner /> : (
        <div className="space-y-3">
          <Checkbox label="Only flag editions in the same sector" checked={f.same_sector} onChange={(e) => setF({ ...f, same_sector: e.target.checked })} />
          <Field label="Geography" htmlFor="rule-geo"><Select id="rule-geo" value={f.region_level} onChange={(e) => setF({ ...f, region_level: e.target.value })}>
            <option value="country">Same country</option><option value="region">Same world region</option><option value="global">Anywhere</option></Select></Field>
          <Field label="Minimum overlap (days)" htmlFor="rule-min"><Select id="rule-min" value={String(f.min_overlap_days)} onChange={(e) => setF({ ...f, min_overlap_days: Number(e.target.value) })}>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
        </div>
      )}
    </Dialog>
  );
}
