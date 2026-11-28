"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CountrySelect, SectorSelect, useOrganiserOptions } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, Notice, PageHeader, QueryState, Select, StatusBadge, Table, Tabs, Td, Textarea, Th, useDisclosure } from "@/components/ui";
import { relTime, titleCase } from "@/lib/format";
import { useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { REPORT_TYPES } from "@/lib/reports";
import { useSession } from "@/lib/session";

type ReportRow = { id: string; title: string; type: string; status: "draft" | "published"; owner_name: string; updated_at: string; version: number; generated_at?: string | null; synthetic?: boolean };
type Tab = "draft" | "published";

export default function ReportsPage() {
  const { can } = useSession();
  const [f, setF] = useUrlFilters({ tab: "draft", type: "" });
  const q = useWsQuery<ReportRow[]>("/reports", { status: f.tab || "draft", type: f.type, limit: 100 });
  const dlg = useDisclosure();
  return (
    <>
      <PageHeader title="Reports" subtitle="Versioned snapshots with citations, filters and generation time. Demo reports carry a watermark."
        crumbs={[{ label: "Workspace" }, { label: "Reports" }]}
        actions={can("write") && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={dlg.onOpen}>New report</Button>} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <Tabs<Tab> value={(f.tab || "draft") as Tab} onChange={(t) => setF({ tab: t })} tabs={[{ id: "draft", label: "Drafts" }, { id: "published", label: "Published" }]} />
        <Field label="Type" htmlFor="rp-type"><Select id="rp-type" value={f.type} onChange={(e) => setF({ type: e.target.value })}><option value="">All types</option>{REPORT_TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></Field>
      </div>
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0}
          empty={<EmptyState illustration="documents" title={f.tab === "published" ? "Nothing published yet" : "No drafts"} body="Create a brief, comparison, market-entry or SWOT report from live workspace data." action={can("write") ? <Button variant="primary" onClick={dlg.onOpen}>New report</Button> : undefined} />}>
          {(d) => (
            <Table caption="Reports">
              <thead><tr><Th>Title</Th><Th>Type</Th><Th>Status</Th><Th className="text-right">Version</Th><Th>Generated</Th><Th>Owner</Th></tr></thead>
              <tbody>{d.data.map((r) => (
                <tr key={r.id} className="hover:bg-canvas/60">
                  <Td><Link href={`/reports/${r.id}`} className="font-medium hover:underline focus-ring rounded">{r.title}</Link>{r.synthetic && <Badge className="ml-2" tone="teal">Demo</Badge>}</Td>
                  <Td>{REPORT_TYPES.find(([k]) => k === r.type)?.[1] ?? titleCase(r.type)}</Td><Td><StatusBadge status={r.status} /></Td>
                  <Td className="text-right tabular">v{r.version}</Td><Td className="text-label text-muted">{r.generated_at ? relTime(r.generated_at) : "Not generated"}</Td><Td>{r.owner_name}</Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </QueryState>
      </Card>
      <NewReport open={dlg.open} onClose={dlg.onClose} />
    </>
  );
}

function NewReport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const orgs = useOrganiserOptions();
  const research = useWsQuery<{ id: string; question: string; status: string }[]>(open ? "/research" : null, { status: "succeeded", limit: 50 });
  const [f, setF] = useState({ type: "weekly_brief", title: "", summary: "", country: "", sector: "", organisers: [] as string[], research_id: "", from: "", to: "" });
  useEffect(() => { if (open) setF({ type: "weekly_brief", title: "", summary: "", country: "", sector: "", organisers: [], research_id: "", from: "", to: "" }); }, [open]);
  const m = useWsMutation<any, { data: { id: string } }>("POST", "/reports", { onSuccess: (r) => { toast.ok("Report created", "Generating the first snapshot…"); onClose(); router.push(`/reports/${r.data.id}`); } });
  const t = REPORT_TYPES.find(([k]) => k === f.type)!;
  const needsOrg = f.type === "swot" || f.type === "financial" || f.type === "comparison";
  const valid = f.title.trim() && (f.type !== "market_entry" || (f.country && f.sector)) && (f.type !== "custom_research" || f.research_id) && (!needsOrg || f.organisers.length >= (f.type === "comparison" ? 2 : 1));
  return (
    <Dialog open={open} onClose={onClose} title="New report" size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} disabled={!valid} onClick={() => m.mutate({
        type: f.type, title: f.title.trim(), summary: f.summary || null,
        params: { country: f.country || null, sector_id: f.sector || null, organiser_ids: f.organisers, research_id: f.research_id || null, date_range: f.from || f.to ? { from: f.from || null, to: f.to || null } : null },
      })}>Create and generate</Button></>}>
      <div className="space-y-3">
        {m.error && <Notice tone="danger">{m.error.message}</Notice>}
        <Field label="Type" htmlFor="nr-type" hint={t[2]}><Select id="nr-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{REPORT_TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></Field>
        <Field label="Title" htmlFor="nr-title" required><Input id="nr-title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Summary / purpose" htmlFor="nr-sum"><Textarea id="nr-sum" value={f.summary} maxLength={2000} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
        {f.type === "market_entry" && <div className="grid gap-3 sm:grid-cols-2"><CountrySelect value={f.country} onChange={(country) => setF({ ...f, country })} allLabel="Choose…" /><SectorSelect value={f.sector} onChange={(sector) => setF({ ...f, sector })} allLabel="Choose…" /></div>}
        {needsOrg && (
          <Field label={f.type === "comparison" ? "Organisers to compare (2–4)" : "Competitor"} htmlFor="nr-org">
            <select id="nr-org" multiple={f.type === "comparison"} value={f.type === "comparison" ? f.organisers : f.organisers[0] ?? ""} className="min-h-[36px] w-full rounded-lg border border-line px-2 py-1 text-body focus-ring"
              onChange={(e) => setF({ ...f, organisers: Array.from(e.target.selectedOptions).map((o) => o.value).filter(Boolean).slice(0, 4) })}>
              {f.type !== "comparison" && <option value="">Choose…</option>}
              {orgs.data?.data.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
        )}
        {f.type === "custom_research" && <Field label="Research run" htmlFor="nr-rs"><Select id="nr-rs" value={f.research_id} onChange={(e) => setF({ ...f, research_id: e.target.value })}><option value="">Choose a completed run…</option>{research.data?.data.map((r) => <option key={r.id} value={r.id}>{r.question.slice(0, 90)}</option>)}</Select></Field>}
        {(f.type === "daily_brief" || f.type === "weekly_brief" || f.type === "financial") && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From" htmlFor="nr-from"><Input id="nr-from" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
            <Field label="To" htmlFor="nr-to"><Input id="nr-to" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          </div>
        )}
      </div>
    </Dialog>
  );
}
