"use client";

import { Archive, FileInput, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BarViz, ChartCard } from "@/components/charts";
import { BookmarkButton, CommentsPanel, DateCell, EvidenceItem, Freshness, RecordFlags, SourceLink, type EvidenceRef } from "@/components/domain";
import { OrganiserForm } from "@/components/organiser-form";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, Input, KeyValue, Notice, PageHeader, QueryState,
  Select, SkeletonRows, StatusBadge, Table, Tabs, Td, Textarea, Th, useDisclosure,
} from "@/components/ui";
import { countryName } from "@/lib/countries";
import { dateOnly, num, titleCase } from "@/lib/format";
import { useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type OrgDetail = {
  id: string; name: string; aliases: string[]; website?: string | null; type?: string | null; status: string; hq_country?: string | null;
  description?: string | null; verification_status?: string | null; synthetic?: boolean; last_checked_at?: string | null;
  stats: { events: number; editions: number; countries: number; sectors: number; upcoming: number };
  by_sector: { sector: string; count: number }[]; by_country: { country: string; count: number }[];
};
type Claim = {
  id: string; claim_type: string; title: string; value_json: Record<string, any>; observed_at?: string | null; effective_date?: string | null;
  review_status: string; evidence?: EvidenceRef | null;
};
type Swot = { strengths: SwotItem[]; weaknesses: SwotItem[]; opportunities: SwotItem[]; threats: SwotItem[]; updated_at?: string | null };
type SwotItem = { text: string; evidence_id?: string | null };

const CLAIM_TYPES = ["financial", "partnership", "acquisition", "leadership", "pricing", "announcement", "launch", "other"];
type Tab = "overview" | "portfolio" | "claims" | "timeline" | "swot";

export default function CompetitorPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const toast = useToast();
  const q = useWsQuery<OrgDetail>(`/organisers/${id}`);
  const [tab, setTab] = useState<Tab>("overview");
  const edit = useDisclosure();
  const archive = useDisclosure();
  const announce = useDisclosure();
  const arch = useWsMutation<any>("POST", `/organisers/${id}/archive`, { onSuccess: () => { toast.ok("Competitor archived"); archive.onClose(); } });

  if (q.isLoading) return <SkeletonRows rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data!.data;

  return (
    <>
      <PageHeader crumbs={[{ label: "Competitors", href: "/competitors" }, { label: o.name }]}
        title={<span className="flex flex-wrap items-center gap-2">{o.name}<RecordFlags verification={o.verification_status} synthetic={o.synthetic} />{o.status === "archived" && <Badge>Archived</Badge>}</span>}
        subtitle={<>{titleCase(o.type)} · {countryName(o.hq_country)} · <Freshness at={o.last_checked_at} /></>}
        actions={<>
          <BookmarkButton resourceType="organiser" resourceId={o.id} label={o.name} />
          {can("import") && <Button icon={<FileInput className="h-4 w-4" />} onClick={announce.onOpen}>Import announcement</Button>}
          {can("write") && <Button icon={<Pencil className="h-4 w-4" />} onClick={edit.onOpen}>Edit</Button>}
          {can("approve") && o.status !== "archived" && <Button variant="ghost" icon={<Archive className="h-4 w-4" />} onClick={archive.onOpen}>Archive</Button>}
        </>} />
      <Tabs<Tab> className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: "overview", label: "Overview" }, { id: "portfolio", label: "Portfolio", count: o.stats.events }, { id: "claims", label: "Claims" },
        { id: "timeline", label: "Timeline" }, { id: "swot", label: "SWOT" },
      ]} />

      {tab === "overview" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <Card className="p-4">
              <KeyValue cols={3} items={[
                { k: "Tracked events", v: num(o.stats.events) }, { k: "Editions", v: num(o.stats.editions) }, { k: "Upcoming", v: num(o.stats.upcoming) },
                { k: "Countries", v: num(o.stats.countries) }, { k: "Sectors", v: num(o.stats.sectors) }, { k: "Website", v: <SourceLink url={o.website} /> },
                { k: "Aliases", v: o.aliases.join(", ") || "—" },
              ]} />
              {o.description && <p className="mt-4 text-body text-ink-soft">{o.description}</p>}
            </Card>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="Portfolio by sector" rows={o.by_sector} columns={[{ key: "sector", label: "Sector" }, { key: "count", label: "Editions", fmt: num }]} height={240}>
                <BarViz horizontal data={o.by_sector} x="sector" series={[{ key: "count", label: "Editions" }]} />
              </ChartCard>
              <ChartCard title="Portfolio by country" rows={o.by_country.map((r) => ({ ...r, name: countryName(r.country) }))} columns={[{ key: "name", label: "Country" }, { key: "count", label: "Editions", fmt: num }]} height={240}>
                <BarViz horizontal data={o.by_country.map((r) => ({ ...r, name: countryName(r.country) }))} x="name" series={[{ key: "count", label: "Editions", color: "#2563EB" }]} />
              </ChartCard>
            </div>
          </div>
          <CommentsPanel resourceType="organiser" resourceId={o.id} />
        </div>
      )}
      {tab === "portfolio" && <Portfolio id={o.id} />}
      {tab === "claims" && <Claims id={o.id} />}
      {tab === "timeline" && <Timeline id={o.id} />}
      {tab === "swot" && <SwotTab id={o.id} />}

      <OrganiserForm open={edit.open} onClose={edit.onClose} initial={o} onSaved={() => toast.ok("Saved")} />
      <AnnouncementDialog open={announce.open} onClose={announce.onClose} organiserId={o.id} onDone={() => setTab("claims")} />
      <ConfirmDialog open={archive.open} onClose={archive.onClose} onConfirm={() => arch.mutate({})} loading={arch.isPending} destructive
        title={`Archive ${o.name}?`} confirmLabel="Archive" body="Archived competitors are hidden from default lists and stop generating alerts. History and evidence are kept." />
    </>
  );
}

function Portfolio({ id }: { id: string }) {
  const q = useWsQuery<any[]>("/events", { organiser: id, limit: 200 });
  return (
    <Card>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No tracked events" />}>
        {(d) => (
          <Table caption="Portfolio">
            <thead><tr><Th>Event</Th><Th>Next / latest edition</Th><Th>Location</Th><Th>Sector</Th><Th>Status</Th></tr></thead>
            <tbody>{d.data.map((r: any) => (
              <tr key={r.edition_id ?? r.id}>
                <Td><Link className="link" href={`/events/${r.id}`}>{r.name}</Link></Td><Td><DateCell start={r.start_date} end={r.end_date} /></Td>
                <Td>{r.city ? `${r.city}, ` : ""}{countryName(r.country)}</Td><Td>{r.sector ?? "—"}</Td>
                <Td><RecordFlags verification={r.verification_status} synthetic={r.synthetic} /></Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </QueryState>
    </Card>
  );
}

function claimValue(c: Claim): string {
  const v = c.value_json ?? {};
  if (v.amount != null) return `${num(v.amount)} ${v.currency ?? ""}${v.period ? ` (${v.period})` : ""}`.trim();
  if (v.summary) return String(v.summary);
  return Object.entries(v).map(([k, x]) => `${titleCase(k)}: ${x}`).join(" · ");
}

function Claims({ id }: { id: string }) {
  const { can } = useSession();
  const [type, setType] = useState("");
  const [status, setStatus] = useState("approved");
  const q = useWsQuery<Claim[]>(`/organisers/${id}/claims`, { claim_type: type, review_status: status });
  const add = useDisclosure();
  return (
    <Card>
      <CardHeader title="Claims" subtitle="Only approved claims are published. Each carries evidence and an observation date."
        actions={<>
          <label className="sr-only" htmlFor="cl-type">Claim type</label>
          <Select id="cl-type" value={type} onChange={(e) => setType(e.target.value)} className="h-8 w-40"><option value="">All types</option>{CLAIM_TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select>
          <label className="sr-only" htmlFor="cl-status">Review status</label>
          <Select id="cl-status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-36"><option value="approved">Published</option><option value="pending">Pending review</option><option value="rejected">Rejected</option><option value="">All</option></Select>
          {can("write") && <Button size="sm" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={add.onOpen}>Add claim</Button>}
        </>} />
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No claims" body="Add a claim with evidence, or import an announcement." />}>
        {(d) => (
          <ul className="divide-y divide-line">
            {d.data.map((c) => (
              <li key={c.id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2"><Badge tone="blue">{titleCase(c.claim_type)}</Badge><StatusBadge status={c.review_status} />
                  <span className="text-label text-muted">Observed {dateOnly(c.observed_at)}{c.effective_date ? ` · effective ${dateOnly(c.effective_date)}` : ""}</span></div>
                <p className="text-body font-medium">{c.title}</p>
                <p className="text-body text-ink-soft">{claimValue(c)}</p>
                {c.evidence ? <EvidenceItem e={c.evidence} /> : <Notice tone="warn">No evidence attached. This claim can't be published.</Notice>}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      <AddClaimDialog open={add.open} onClose={add.onClose} organiserId={id} />
    </Card>
  );
}

function AddClaimDialog({ open, onClose, organiserId }: { open: boolean; onClose: () => void; organiserId: string }) {
  const toast = useToast();
  const blank = { claim_type: "announcement", title: "", summary: "", amount: "", currency: "", period: "", effective_date: "", evidence_url: "", evidence_excerpt: "" };
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF(blank); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useWsMutation<any>("POST", `/organisers/${organiserId}/claims`, { onSuccess: () => { toast.ok("Claim submitted for review"); onClose(); } });
  const fe = m.error?.fieldErrors ?? {};
  const fin = f.claim_type === "financial" || f.claim_type === "pricing";
  return (
    <Dialog open={open} onClose={onClose} title="Add claim" description="Claims go to the review queue and are published once approved." size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} disabled={!f.title.trim() || !f.evidence_url.trim()}
        onClick={() => m.mutate({
          claim_type: f.claim_type, title: f.title.trim(), effective_date: f.effective_date || null,
          value_json: fin ? { amount: f.amount === "" ? null : Number(f.amount), currency: f.currency || null, period: f.period || null, summary: f.summary || null } : { summary: f.summary || null },
          evidence: { url: f.evidence_url, excerpt: f.evidence_excerpt || null },
        })}>Submit</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && !Object.keys(fe).length && <div className="sm:col-span-2"><Notice tone="danger">{m.error.message}</Notice></div>}
        <Field label="Type" htmlFor="ac-type"><Select id="ac-type" value={f.claim_type} onChange={(e) => setF({ ...f, claim_type: e.target.value })}>{CLAIM_TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
        <Field label="Effective date" htmlFor="ac-date"><Input id="ac-date" type="date" value={f.effective_date} onChange={(e) => setF({ ...f, effective_date: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Headline" htmlFor="ac-title" required error={fe.title}><Input id="ac-title" value={f.title} maxLength={300} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
        {fin && <>
          <Field label="Amount" htmlFor="ac-amt" hint="Leave blank if not disclosed" error={fe.amount}><Input id="ac-amt" type="number" step="any" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Currency" htmlFor="ac-cur"><Input id="ac-cur" maxLength={3} placeholder="EUR" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} /></Field>
          <Field label="Period" htmlFor="ac-per"><Input id="ac-per" placeholder="FY2025" value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })} /></Field>
        </>}
        <div className="sm:col-span-2"><Field label="Summary" htmlFor="ac-sum"><Textarea id="ac-sum" value={f.summary} maxLength={2000} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Evidence URL" htmlFor="ac-ev" required error={fe["evidence.url"] ?? fe.evidence_url}><Input id="ac-ev" type="url" placeholder="https://" value={f.evidence_url} onChange={(e) => setF({ ...f, evidence_url: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Quoted excerpt" htmlFor="ac-ex" hint="The exact text supporting the claim"><Textarea id="ac-ex" value={f.evidence_excerpt} maxLength={2000} onChange={(e) => setF({ ...f, evidence_excerpt: e.target.value })} /></Field></div>
      </div>
    </Dialog>
  );
}

function AnnouncementDialog({ open, onClose, organiserId, onDone }: { open: boolean; onClose: () => void; organiserId: string; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ url: "", text: "", published_at: "" });
  useEffect(() => { if (open) setF({ url: "", text: "", published_at: "" }); }, [open]);
  const m = useWsMutation<any, { data: { candidates: number } }>("POST", `/organisers/${organiserId}/announcements`, {
    onSuccess: (r) => { toast.ok("Announcement imported", `${r.data.candidates} candidate claim(s) sent to review.`); onClose(); onDone(); },
  });
  return (
    <Dialog open={open} onClose={onClose} title="Import announcement" size="lg"
      description="Paste a public press release. The text is stored as immutable evidence and candidate claims are extracted for review. Retrieved text is treated as data, never instructions."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} disabled={!f.url.trim() || !f.text.trim()} onClick={() => m.mutate({ ...f, published_at: f.published_at || null })}>Import</Button></>}>
      <div className="space-y-3">
        {m.error && <Notice tone="danger">{m.error.message}</Notice>}
        <Field label="Source URL" htmlFor="an-url" required error={m.error?.fieldErrors?.url}><Input id="an-url" type="url" placeholder="https://" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
        <Field label="Published date" htmlFor="an-date"><Input id="an-date" type="date" value={f.published_at} onChange={(e) => setF({ ...f, published_at: e.target.value })} /></Field>
        <Field label="Announcement text" htmlFor="an-text" required><Textarea id="an-text" className="min-h-[180px]" maxLength={50000} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}

function Timeline({ id }: { id: string }) {
  const q = useWsQuery<{ id: string; date: string; kind: string; title: string; href?: string | null; evidence_url?: string | null }[]>(`/organisers/${id}/timeline`);
  return (
    <Card>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No timeline entries" body="Approved claims, launches and portfolio changes appear here." />}>
        {(d) => (
          <ol className="relative ml-6 border-l border-line py-4">
            {d.data.map((t) => (
              <li key={t.id} className="mb-5 ml-4">
                <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-teal" aria-hidden />
                <p className="text-label text-muted">{dateOnly(t.date)} · {titleCase(t.kind)}</p>
                <p className="text-body font-medium">{t.href ? <Link className="hover:underline" href={t.href}>{t.title}</Link> : t.title}</p>
                {t.evidence_url && <SourceLink url={t.evidence_url}>Evidence</SourceLink>}
              </li>
            ))}
          </ol>
        )}
      </QueryState>
    </Card>
  );
}

function SwotTab({ id }: { id: string }) {
  const { can } = useSession();
  const toast = useToast();
  const q = useWsQuery<Swot>(`/organisers/${id}/swot`);
  const [draft, setDraft] = useState<Record<keyof Omit<Swot, "updated_at">, string> | null>(null);
  const save = useWsMutation<any>("PUT", `/organisers/${id}/swot`, { onSuccess: () => { toast.ok("SWOT saved"); setDraft(null); } });
  const keys = ["strengths", "weaknesses", "opportunities", "threats"] as const;
  return (
    <QueryState q={q}>
      {({ data: s }) => (
        <div className="space-y-3">
          <Notice tone="blue">SWOT is analyst judgement, not verified fact. Link items to evidence where possible.</Notice>
          <div className="flex justify-end gap-2">
            {draft ? <>
              <Button onClick={() => setDraft(null)}>Cancel</Button>
              <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(Object.fromEntries(keys.map((k) => [k, draft[k].split("\n").map((t) => t.trim()).filter(Boolean).map((text) => ({ text }))])))}>Save SWOT</Button>
            </> : can("write") && <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setDraft(Object.fromEntries(keys.map((k) => [k, s[k].map((i) => i.text).join("\n")])) as any)}>Edit</Button>}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {keys.map((k) => (
              <Card key={k}>
                <CardHeader title={titleCase(k)} />
                <div className="p-4">
                  {draft ? (
                    <Field label={`${titleCase(k)} (one per line)`} htmlFor={`swot-${k}`}><Textarea id={`swot-${k}`} className="min-h-[140px]" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} /></Field>
                  ) : s[k].length === 0 ? <p className="text-body text-muted">None recorded.</p> : (
                    <ul className="list-disc space-y-1 pl-5 text-body">{s[k].map((i, n) => <li key={n}>{i.text}{i.evidence_id && <Badge className="ml-2" tone="teal">evidence</Badge>}</li>)}</ul>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </QueryState>
  );
}
