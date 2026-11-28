"use client";

import { Check, GitMerge, X } from "lucide-react";
import { useEffect, useState } from "react";
import { EvidenceItem, type EvidenceRef } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, EmptyState, Field, FilterBar, Notice, PageHeader, PermissionDenied, QueryState, Select, Spinner,
  StatusBadge, Table, Td, Textarea, Th, cx,
} from "@/components/ui";
import { dateTime, relTime, titleCase } from "@/lib/format";
import { useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type FieldDiff = { key: string; label: string; current: any; candidate: any; changed: boolean; evidence?: EvidenceRef | null };
type ReviewItem = {
  id: string; entity_type: string; action: "create" | "update" | "merge"; title: string; status: string; version: number;
  source?: string | null; submitted_by?: string | null; created_at: string; reason?: string | null;
  fields: FieldDiff[]; duplicates: { id: string; name: string; score: number }[]; evidence: EvidenceRef[];
  decided_by?: string | null; decided_at?: string | null; decision_reason?: string | null;
};

export default function ReviewPage() {
  const { can } = useSession();
  const [f, setF, reset] = useUrlFilters({ status: "pending", entity_type: "", source: "" });
  const q = useWsQuery<ReviewItem[]>(can("review") ? "/review" : null, { ...f, limit: 50 });
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const first = q.data?.data[0]?.id ?? null;
    if (!active || !q.data?.data.some((i) => i.id === active)) setActive(first);
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!can("review")) return <PermissionDenied message="Only analysts, managers and admins can review candidates." />;
  return (
    <>
      <PageHeader title="Review queue" subtitle="Imported, collected and proposed changes waiting for a decision. Nothing publishes without approval."
        crumbs={[{ label: "Monitoring" }, { label: "Review queue" }]} />
      <FilterBar onReset={reset}>
        <Field label="Status" htmlFor="rv-st"><Select id="rv-st" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
          <option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="merged">Merged</option><option value="">All</option></Select></Field>
        <Field label="Record type" htmlFor="rv-type"><Select id="rv-type" value={f.entity_type} onChange={(e) => setF({ entity_type: e.target.value })}>
          <option value="">Any</option>{["event", "edition", "organiser", "metric", "claim", "participant", "venue"].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
        <Field label="Origin" htmlFor="rv-src"><Select id="rv-src" value={f.source} onChange={(e) => setF({ source: e.target.value })}>
          <option value="">Any</option><option value="import">CSV import</option><option value="source">Source monitoring</option><option value="proposal">User proposal</option><option value="announcement">Announcement</option></Select></Field>
      </FilterBar>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0}
        empty={<Card><EmptyState title={f.status === "pending" ? "Queue is clear" : "No items"} body="New candidates arrive from imports, source runs and proposed edits." /></Card>}>
        {(d) => (
          <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
            <Card className="max-h-[calc(100vh-260px)] overflow-y-auto">
              <ul role="listbox" aria-label="Review items" className="divide-y divide-line">
                {d.data.map((i) => (
                  <li key={i.id}>
                    <button role="option" aria-selected={i.id === active} onClick={() => setActive(i.id)}
                      className={cx("w-full px-4 py-3 text-left hover:bg-canvas focus-ring", i.id === active && "bg-teal-50/60")}>
                      <div className="flex flex-wrap items-center gap-1.5"><Badge tone="blue">{titleCase(i.entity_type)}</Badge><Badge>{titleCase(i.action)}</Badge><StatusBadge status={i.status} />
                        {i.duplicates.length > 0 && <Badge tone="warn">Possible duplicate</Badge>}</div>
                      <p className="mt-1 truncate text-body font-medium">{i.title}</p>
                      <p className="text-label text-muted">{i.source ?? "—"} · {relTime(i.created_at)}</p>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
            {active ? <ReviewDetail id={active} /> : <Card><EmptyState compact title="Select an item" /></Card>}
          </div>
        )}
      </QueryState>
    </>
  );
}

const show = (v: any) => (v === null || v === undefined || v === "" ? <span className="text-muted">Unknown</span> : typeof v === "object" ? JSON.stringify(v) : String(v));

function ReviewDetail({ id }: { id: string }) {
  const toast = useToast();
  const q = useWsQuery<ReviewItem>(`/review/${id}`);
  const [reason, setReason] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");
  useEffect(() => { setReason(""); setMergeTarget(""); }, [id]);
  const m = useWsMutation<{ decision: string; reason: string; merge_target_id?: string | null; version: number }>("POST", `/review/${id}/decision`, {
    onSuccess: (_, b) => { toast.ok(`Candidate ${b.decision === "approve" ? "approved" : b.decision === "merge" ? "merged" : "rejected"}`); setReason(""); },
  });
  if (q.isLoading) return <Card className="p-6"><Spinner /></Card>;
  if (q.isError) return <Card className="p-4"><Notice tone="danger">{q.error.message}</Notice></Card>;
  const it = q.data!.data;
  const pending = it.status === "pending";
  return (
    <Card>
      <CardHeader title={it.title} subtitle={<>Submitted {dateTime(it.created_at)}{it.submitted_by ? ` by ${it.submitted_by}` : ""}{it.source ? ` · ${it.source}` : ""}</>} />
      <div className="space-y-5 p-4">
        {it.reason && <Notice tone="blue" title="Submitter's reason">{it.reason}</Notice>}
        {m.error?.status === 409 && <Notice tone="warn" title="Record changed">Someone else updated this item or the underlying record. Reload and review again.<div className="mt-2"><Button size="sm" onClick={() => { m.reset(); void q.refetch(); }}>Reload</Button></div></Notice>}
        {m.error && m.error.status !== 409 && <Notice tone="danger">{m.error.message}</Notice>}
        <Table caption="Field comparison">
          <thead><tr><Th>Field</Th><Th>Current record</Th><Th>Candidate</Th><Th>Evidence</Th></tr></thead>
          <tbody>{it.fields.map((fd) => (
            <tr key={fd.key} className={fd.changed ? "bg-warn-50/40" : undefined}>
              <Td className="whitespace-nowrap font-medium">{fd.label}{fd.changed && <span className="sr-only"> (changed)</span>}</Td>
              <Td className="max-w-[260px] break-words">{it.action === "create" ? <span className="text-muted">New record</span> : show(fd.current)}</Td>
              <Td className={cx("max-w-[260px] break-words", fd.changed && "font-semibold")}>{show(fd.candidate)}</Td>
              <Td>{fd.evidence ? <a className="link text-label" href={fd.evidence.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow">{fd.evidence.title ?? "source"}</a> : <span className="text-label text-muted">—</span>}</Td>
            </tr>
          ))}</tbody>
        </Table>
        {it.duplicates.length > 0 && (
          <div>
            <h3 className="mb-2 text-body font-semibold">Possible duplicates</h3>
            <ul className="space-y-1">{it.duplicates.map((d) => (
              <li key={d.id}><label className="flex items-center gap-2 text-body">
                <input type="radio" name="merge" className="accent-teal" checked={mergeTarget === d.id} onChange={() => setMergeTarget(d.id)} disabled={!pending} />
                {d.name}<Badge tone="warn">{Math.round(d.score * 100)}% match</Badge></label></li>
            ))}</ul>
          </div>
        )}
        {it.evidence.length > 0 && <div><h3 className="mb-2 text-body font-semibold">Evidence</h3><div className="space-y-2">{it.evidence.map((e) => <EvidenceItem key={e.id} e={e} />)}</div></div>}
        {pending ? (
          <div className="space-y-3 border-t border-line pt-4">
            <Field label="Decision reason" htmlFor="rv-reason" required hint="Recorded in the audit log"><Textarea id="rv-reason" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field>
            <div className="flex flex-wrap justify-end gap-2">
              <Button icon={<X className="h-4 w-4" />} disabled={!reason.trim()} loading={m.isPending && m.variables?.decision === "reject"} onClick={() => m.mutate({ decision: "reject", reason, version: it.version })}>Reject</Button>
              {it.duplicates.length > 0 && <Button icon={<GitMerge className="h-4 w-4" />} disabled={!reason.trim() || !mergeTarget} loading={m.isPending && m.variables?.decision === "merge"}
                onClick={() => m.mutate({ decision: "merge", reason, merge_target_id: mergeTarget, version: it.version })}>Merge into selected</Button>}
              <Button variant="teal" icon={<Check className="h-4 w-4" />} disabled={!reason.trim()} loading={m.isPending && m.variables?.decision === "approve"} onClick={() => m.mutate({ decision: "approve", reason, version: it.version })}>Approve</Button>
            </div>
          </div>
        ) : (
          <Notice tone="blue" title={`${titleCase(it.status)}${it.decided_by ? ` by ${it.decided_by}` : ""}`}>{it.decision_reason}{it.decided_at && <span className="block text-label">{dateTime(it.decided_at)}</span>}</Notice>
        )}
      </div>
    </Card>
  );
}
