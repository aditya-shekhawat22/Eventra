"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BookmarkButton, CommentsPanel, CreateTaskButton, DateCell, EvidenceList, RecordFlags, SourceLink, useSectors, type EvidenceRef,
} from "@/components/domain";
import { ComingSoonInline, Live } from "@/components/coming-soon";
import { useToast } from "@/components/toast";
import { adaptEventDetail } from "@/lib/adapters";
import {
  Badge, Button, Card, CardHeader, Dialog, EmptyState, ErrorState, Field, Input, KeyValue, Notice, PageHeader, QueryState, Select,
  SkeletonRows, StatusBadge, Table, Tabs, Td, Textarea, Th, useDisclosure,
} from "@/components/ui";
import { countryName } from "@/lib/countries";
import { dateTime, num, relTime, titleCase } from "@/lib/format";
import { useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type MetricT = { id: string; key: string; label: string; value: number | null; unit?: string | null; period?: string | null; definition?: string | null; verification_status?: string | null; evidence_id?: string | null };
type Edition = {
  id: string; label?: string | null; start_date?: string | null; end_date?: string | null; timezone?: string | null; status: string;
  venue?: { id: string; name: string; city?: string | null; country?: string | null; lat?: number | null; lng?: number | null; geo_source?: string | null } | null;
  metrics: MetricT[];
  participants: { id: string; name: string; role: string; source_url?: string | null; verification_status?: string | null }[];
};
type EventDetail = {
  id: string; name: string; aliases: string[]; canonical_url?: string | null; verification_status?: string | null; synthetic?: boolean;
  organiser: { id: string; name: string }; sector?: { id: string; name: string } | null; last_checked_at?: string | null;
  editions: Edition[];
};
type ChangeT = { id: string; summary: string; field?: string | null; before?: any; after?: any; created_at: string; actor?: string | null; evidence?: EvidenceRef | null };
type ConflictT = { id: string; other_event_id: string; other_event: string; other_start: string; other_end: string; overlap_days: number; severity: string; audience_overlap: "possible" | "confirmed" | "none"; rationale: string };

type Tab = "overview" | "editions" | "participants" | "evidence" | "history" | "conflicts";

export default function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const q = useWsQuery<any>(`/events/${id}`);
  const [editionId, setEditionId] = useState<string | null>(sp.get("edition"));
  const edit = useDisclosure();
  const { can } = useSession();

  useEffect(() => {
    const eds = q.data ? adaptEventDetail(q.data.data).editions : [];
    if (!editionId && eds[0]) setEditionId(eds[0].id);
  }, [q.data, editionId]);

  if (q.isLoading) return <SkeletonRows rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const ev = adaptEventDetail(q.data!.data) as EventDetail & { legacy?: boolean; evidence?: EvidenceRef[]; history?: ChangeT[] };
  const ed = ev.editions.find((e) => e.id === editionId) ?? ev.editions[0];

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Events", href: "/events" }, { label: ev.name }]}
        title={<span className="flex flex-wrap items-center gap-2">{ev.name}<RecordFlags verification={ev.verification_status} synthetic={ev.synthetic} /></span>}
        subtitle={<>{ev.organiser.name ? <Link className="link" href={`/competitors/${ev.organiser.id}`}>{ev.organiser.name}</Link> : null}{ev.sector ? ` · ${ev.sector.name}` : ""}{ev.last_checked_at ? ` · checked ${relTime(ev.last_checked_at)}` : ""}</>}
        actions={<>
          <Live feature="collab"><BookmarkButton resourceType="event" resourceId={ev.id} label={ev.name} />
          <CreateTaskButton resourceType="event" resourceId={ev.id} defaultTitle={`Verify ${ev.name}`} /></Live>
          <Live feature="events.compare"><Button onClick={() => router.push(`/events/compare?ids=${ev.id}`)}>Compare</Button></Live>
          {can("write") && !ev.legacy && <Button variant="primary" icon={<Pencil className="h-4 w-4" />} onClick={edit.onOpen}>Propose edit</Button>}
        </>} />

      {ev.editions.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-label font-medium text-muted">Edition:</span>
          {ev.editions.map((e) => (
            <button key={e.id} onClick={() => setEditionId(e.id)} aria-pressed={e.id === ed?.id}
              className={`rounded-full border px-3 py-1 text-label font-medium focus-ring ${e.id === ed?.id ? "border-teal bg-teal-50 text-teal-700" : "border-line bg-white text-ink-soft hover:bg-canvas"}`}>
              {e.label ?? e.start_date?.slice(0, 4) ?? "Undated"}
            </button>
          ))}
        </div>
      )}

      <Tabs<Tab> className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: "overview", label: "Overview" }, { id: "editions", label: "Editions", count: ev.editions.length },
        { id: "participants", label: "Exhibitors & sponsors" }, { id: "evidence", label: "Evidence" },
        { id: "history", label: "History" }, { id: "conflicts", label: "Conflicts" },
      ]} />

      {tab === "overview" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <Card>
              <CardHeader title="Edition overview" subtitle={ed?.label ?? undefined} />
              <div className="p-4">
                {!ed ? <EmptyState compact title="No editions yet" body="Add an edition via a proposed edit or import." /> : (
                  <KeyValue cols={3} items={[
                    { k: "Dates (inclusive, local)", v: <DateCell start={ed.start_date} end={ed.end_date} /> },
                    { k: "Timezone", v: ed.timezone ?? "Unknown" },
                    { k: "Status", v: <StatusBadge status={ed.status} /> },
                    { k: "Venue", v: ed.venue?.name ?? "Unknown" },
                    { k: "City", v: ed.venue?.city ?? "Unknown" },
                    { k: "Country", v: countryName(ed.venue?.country) },
                    { k: "Coordinates", v: ed.venue?.lat != null ? <span className="tabular">{ed.venue.lat.toFixed(4)}, {ed.venue.lng!.toFixed(4)} <span className="text-muted">({ed.venue.geo_source ?? "source unknown"})</span></span> : "Not geocoded" },
                    { k: "Official website", v: <SourceLink url={ev.canonical_url} /> },
                    { k: "Aliases", v: ev.aliases.length ? ev.aliases.join(", ") : "—" },
                  ]} />
                )}
              </div>
            </Card>
            <Card>
              <CardHeader title="Metrics" subtitle="Each figure keeps its unit, period and definition. Unknown is never shown as zero." />
              {!ed || ed.metrics.length === 0 ? <EmptyState compact illustration="chart" title="No metrics recorded" body="Attendance, exhibitor and space figures appear once sourced." /> : (
                <Table caption="Edition metrics">
                  <thead><tr><Th>Metric</Th><Th className="text-right">Value</Th><Th>Unit</Th><Th>Period</Th><Th>Status</Th></tr></thead>
                  <tbody>{ed.metrics.map((m) => (
                    <tr key={m.id}>
                      <Td><span className="font-medium">{m.label}</span>{m.definition && <p className="text-label text-muted">{m.definition}</p>}</Td>
                      <Td className="text-right tabular">{num(m.value)}</Td><Td>{m.unit ?? "—"}</Td><Td>{m.period ?? "—"}</Td>
                      <Td><StatusBadge status={m.verification_status ?? "unverified"} /></Td>
                    </tr>
                  ))}</tbody>
                </Table>
              )}
            </Card>
          </div>
          <Live feature="collab" fallback={<ComingSoonInline label="Comments" />}><CommentsPanel resourceType="event" resourceId={ev.id} /></Live>
        </div>
      )}

      {tab === "editions" && (
        <Card>
          {ev.editions.length === 0 ? <EmptyState title="No editions" /> : (
            <Table caption="Editions">
              <thead><tr><Th>Edition</Th><Th>Dates</Th><Th>Venue</Th><Th>Location</Th><Th>Status</Th><Th className="text-right">Metrics</Th></tr></thead>
              <tbody>{ev.editions.map((e) => (
                <tr key={e.id} className="cursor-pointer hover:bg-canvas/60" onClick={() => { setEditionId(e.id); setTab("overview"); }}>
                  <Td className="font-medium">{e.label ?? "—"}</Td><Td><DateCell start={e.start_date} end={e.end_date} /></Td>
                  <Td>{e.venue?.name ?? "Unknown"}</Td><Td>{e.venue?.city ? `${e.venue.city}, ` : ""}{countryName(e.venue?.country)}</Td>
                  <Td><StatusBadge status={e.status} /></Td><Td className="text-right tabular">{e.metrics.length}</Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "participants" && (
        <Card>
          <CardHeader title="Public exhibitor and sponsor records" subtitle="Only publicly listed participants, each with its source." />
          {!ed || ed.participants.length === 0 ? <EmptyState compact title="No public participant records" body="Imported exhibitor or sponsor lists for this edition appear here." /> : (
            <Table caption="Participants">
              <thead><tr><Th>Name</Th><Th>Role</Th><Th>Source</Th><Th>Status</Th></tr></thead>
              <tbody>{ed.participants.map((p) => (
                <tr key={p.id}><Td className="font-medium">{p.name}</Td><Td><Badge>{titleCase(p.role)}</Badge></Td><Td><SourceLink url={p.source_url} /></Td><Td><StatusBadge status={p.verification_status ?? "unverified"} /></Td></tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "evidence" && (ev.legacy ? <Card><div className="p-4"><EvidenceList items={ev.evidence ?? []} /></div></Card> : <EvidenceTab eventId={ev.id} />)}
      {tab === "history" && (ev.legacy ? <HistoryList items={ev.history ?? []} /> : <HistoryTab eventId={ev.id} />)}
      {tab === "conflicts" && <Live feature="conflicts" fallback={<ComingSoonInline label="Conflict detection for this event" />}><ConflictsTab eventId={ev.id} /></Live>}

      <ProposeEditDialog open={edit.open} onClose={edit.onClose} ev={ev} ed={ed} />
    </>
  );
}

function EvidenceTab({ eventId }: { eventId: string }) {
  const q = useWsQuery<EvidenceRef[]>(`/events/${eventId}/evidence`);
  return <Card><div className="p-4"><QueryState q={q}>{(d) => <EvidenceList items={d.data} />}</QueryState></div></Card>;
}

function HistoryTab({ eventId }: { eventId: string }) {
  const q = useWsQuery<ChangeT[]>(`/events/${eventId}/history`);
  return <QueryState q={q}>{(d) => <HistoryList items={d.data} />}</QueryState>;
}

function HistoryList({ items }: { items: ChangeT[] }) {
  return (
    <Card>
      {items.length === 0 ? <EmptyState compact title="No recorded changes" body="Approved changes are recorded here with before/after values and evidence." /> : (
          <ol className="divide-y divide-line">
            {items.map((c) => (
              <li key={c.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-label text-muted"><span>{dateTime(c.created_at)}</span>{c.actor && <span>· {c.actor}</span>}{c.field && <Badge>{titleCase(c.field)}</Badge>}</div>
                <p className="mt-1 text-body font-medium text-ink">{c.summary}</p>
                {(c.before !== undefined || c.after !== undefined) && (
                  <div className="mt-2 grid gap-2 text-label sm:grid-cols-2">
                    <div className="rounded-md bg-danger-50 px-2 py-1"><span className="font-semibold text-danger">Before: </span><span className="text-ink-soft">{fmtVal(c.before)}</span></div>
                    <div className="rounded-md bg-ok-50 px-2 py-1"><span className="font-semibold text-ok">After: </span><span className="text-ink-soft">{fmtVal(c.after)}</span></div>
                  </div>
                )}
                {c.evidence && <div className="mt-2"><EvidenceList items={[c.evidence]} /></div>}
              </li>
            ))}
          </ol>
      )}
    </Card>
  );
}

function fmtVal(v: any): string {
  if (v === null || v === undefined || v === "") return "Unknown";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

function ConflictsTab({ eventId }: { eventId: string }) {
  const q = useWsQuery<ConflictT[]>("/conflicts", { event_id: eventId });
  return (
    <Card>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No conflicts detected" body="No same-sector, same-region editions overlap this event's dates." />}>
        {(d) => (
          <Table caption="Conflicts">
            <thead><tr><Th>Overlapping event</Th><Th>Dates</Th><Th className="text-right">Overlap days</Th><Th>Severity</Th><Th>Audience overlap</Th><Th>Why</Th></tr></thead>
            <tbody>{d.data.map((c) => (
              <tr key={c.id}>
                <Td><Link href={`/events/${c.other_event_id}`} className="link">{c.other_event}</Link></Td>
                <Td><DateCell start={c.other_start} end={c.other_end} /></Td>
                <Td className="text-right tabular">{c.overlap_days}</Td>
                <Td><StatusBadge status={c.severity} /></Td>
                <Td><StatusBadge status={c.audience_overlap === "none" ? "low" : c.audience_overlap} label={c.audience_overlap === "none" ? "None found" : c.audience_overlap} /></Td>
                <Td className="max-w-sm text-label text-muted">{c.rationale}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </QueryState>
    </Card>
  );
}

function ProposeEditDialog({ open, onClose, ev, ed }: { open: boolean; onClose: () => void; ev: EventDetail; ed?: Edition }) {
  const toast = useToast();
  const sectors = useSectors();
  const init = () => ({
    name: ev.name, canonical_url: ev.canonical_url ?? "", sector_id: ev.sector?.id ?? "",
    start_date: ed?.start_date ?? "", end_date: ed?.end_date ?? "", status: ed?.status ?? "SCHEDULED", reason: "", evidence_url: "",
  });
  const [f, setF] = useState(init);
  useEffect(() => { if (open) setF(init()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useWsMutation<any>("POST", `/events/${ev.id}/proposals`, {
    onSuccess: () => { toast.ok("Edit submitted for review", "A reviewer will approve or reject it in the review queue."); onClose(); },
  });
  const fe = m.error?.fieldErrors ?? {};
  const dateErr = f.start_date && f.end_date && f.end_date < f.start_date ? "End date is before start date" : undefined;
  return (
    <Dialog open={open} onClose={onClose} title="Propose an edit" size="lg"
      description="Edits never overwrite published data directly: they create a review candidate with your evidence."
      footer={<><Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={m.isPending} disabled={!f.reason.trim() || !!dateErr}
          onClick={() => m.mutate({ edition_id: ed?.id ?? null, changes: { name: f.name, canonical_url: f.canonical_url || null, sector_id: f.sector_id || null, start_date: f.start_date || null, end_date: f.end_date || null, status: f.status }, reason: f.reason, evidence_url: f.evidence_url || null })}>
          Submit for review</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && !Object.keys(fe).length && <div className="sm:col-span-2"><Notice tone="danger">{m.error.message}</Notice></div>}
        <div className="sm:col-span-2"><Field label="Name" htmlFor="pe-name" error={fe.name}><Input id="pe-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <Field label="Website" htmlFor="pe-url" error={fe.canonical_url}><Input id="pe-url" type="url" value={f.canonical_url} onChange={(e) => setF({ ...f, canonical_url: e.target.value })} /></Field>
        <Field label="Sector" htmlFor="pe-sector"><Select id="pe-sector" value={f.sector_id} onChange={(e) => setF({ ...f, sector_id: e.target.value })}>
          <option value="">Unclassified</option>{sectors.data?.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        {ed && <>
          <Field label="Start date" htmlFor="pe-start" error={fe.start_date}><Input id="pe-start" type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
          <Field label="End date" htmlFor="pe-end" error={fe.end_date ?? dateErr}><Input id="pe-end" type="date" value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>
          <Field label="Edition status" htmlFor="pe-status"><Select id="pe-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            {["SCHEDULED", "POSTPONED", "CANCELLED", "COMPLETED", "UNKNOWN"].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></Field>
        </>}
        <Field label="Evidence URL" htmlFor="pe-ev" hint="Public page supporting the change" error={fe.evidence_url}><Input id="pe-ev" type="url" value={f.evidence_url} onChange={(e) => setF({ ...f, evidence_url: e.target.value })} placeholder="https://" /></Field>
        <div className="sm:col-span-2"><Field label="Reason" htmlFor="pe-reason" required error={fe.reason}><Textarea id="pe-reason" value={f.reason} maxLength={1000} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field></div>
      </div>
    </Dialog>
  );
}
