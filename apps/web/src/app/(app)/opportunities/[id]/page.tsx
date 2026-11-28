"use client";

import { Check, Send, X } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { BookmarkButton, CommentsPanel, EvidenceList, type EvidenceRef } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, Checkbox, ErrorState, Field, Input, KeyValue, Notice, PageHeader, SkeletonRows, StatusBadge, Table, Td, Textarea, Th,
} from "@/components/ui";
import { countryName } from "@/lib/countries";
import { dateTime, num } from "@/lib/format";
import { useWsMutation, useWsQuery } from "@/lib/hooks";
import { COMPONENTS, WEIGHTS, score, sensitivity, type Component, type Inputs } from "@/lib/opportunity";
import { useSession } from "@/lib/session";

type Opp = {
  id: string; title: string; country: string; sector: string; status: "draft" | "submitted" | "approved" | "rejected"; version: number; owner_id: string; owner_name: string;
  inputs: Record<Component, { value: number | null; note?: string | null; evidence: EvidenceRef[] }>;
  score: number | null; hypothesis?: string | null; checklist: { id: string; label: string; done: boolean }[];
  decisions: { id: string; actor: string; decision: string; reason: string; at: string }[]; synthetic?: boolean;
};

export default function OpportunityPage() {
  const { id } = useParams<{ id: string }>();
  const { can, me } = useSession();
  const toast = useToast();
  const q = useWsQuery<Opp>(`/opportunities/${id}`);
  const o = q.data?.data;
  const [inputs, setInputs] = useState<Inputs>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [hyp, setHyp] = useState("");
  const [checklist, setChecklist] = useState<Opp["checklist"]>([]);
  const [newItem, setNewItem] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!o) return;
    setInputs(Object.fromEntries(COMPONENTS.map((c) => [c.key, o.inputs[c.key]?.value ?? null])));
    setNotes(Object.fromEntries(COMPONENTS.map((c) => [c.key, o.inputs[c.key]?.note ?? ""])));
    setHyp(o.hypothesis ?? ""); setChecklist(o.checklist);
  }, [o]);
  const preview = useMemo(() => score(inputs), [inputs]);
  const sens = useMemo(() => sensitivity(inputs), [inputs]);
  const save = useWsMutation<any>("PATCH", `/opportunities/${id}`, { onSuccess: () => toast.ok("Saved", "Score recomputed on the server.") });
  const submit = useWsMutation<any>("POST", `/opportunities/${id}/submit`, { onSuccess: () => toast.ok("Submitted for approval") });
  const decide = useWsMutation<{ decision: string; reason: string; version: number }>("POST", `/opportunities/${id}/decision`, { onSuccess: (_, b) => { toast.ok(b.decision === "approve" ? "Approved" : "Rejected"); setReason(""); } });

  if (q.isLoading) return <SkeletonRows rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const opp = o!;
  const editable = can("write") && (opp.status === "draft" || opp.status === "rejected");
  const dirty = JSON.stringify(inputs) !== JSON.stringify(Object.fromEntries(COMPONENTS.map((c) => [c.key, opp.inputs[c.key]?.value ?? null]))) || hyp !== (opp.hypothesis ?? "") || JSON.stringify(checklist) !== JSON.stringify(opp.checklist)
    || COMPONENTS.some((c) => (notes[c.key] ?? "") !== (opp.inputs[c.key]?.note ?? ""));
  const conflictErr = [save.error, decide.error, submit.error].find((e) => e?.status === 409);

  return (
    <>
      <PageHeader crumbs={[{ label: "Opportunities", href: "/opportunities?tab=pipeline" }, { label: opp.title }]}
        title={<span className="flex flex-wrap items-center gap-2">{opp.title}<StatusBadge status={opp.status} />{opp.synthetic && <Badge tone="teal">Synthetic</Badge>}</span>}
        subtitle={`${countryName(opp.country)} · ${opp.sector} · owner ${opp.owner_name}`}
        actions={<>
          <BookmarkButton resourceType="opportunity" resourceId={opp.id} label={opp.title} />
          {editable && <Button loading={save.isPending} disabled={!dirty} variant="primary" onClick={() => save.mutate({
            version: opp.version, hypothesis: hyp, checklist,
            inputs: Object.fromEntries(COMPONENTS.map((c) => [c.key, { value: inputs[c.key] ?? null, note: notes[c.key] || null }])),
          })}>Save</Button>}
          {editable && opp.owner_id === me?.user.id && <Button icon={<Send className="h-4 w-4" />} loading={submit.isPending} disabled={dirty || opp.score === null}
            title={opp.score === null ? "Complete all inputs with evidence first" : dirty ? "Save changes first" : undefined} onClick={() => submit.mutate({ version: opp.version })}>Submit for approval</Button>}
        </>} />
      {conflictErr && <div className="mb-4"><Notice tone="warn" title="Someone else changed this opportunity">Reload to see the latest version before saving again. <button className="link" onClick={() => { save.reset(); decide.reset(); submit.reset(); void q.refetch(); }}>Reload</button></Notice></div>}
      {[save.error, submit.error, decide.error].filter((e) => e && e.status !== 409).map((e, i) => <div key={i} className="mb-4"><Notice tone="danger">{e!.message}</Notice></div>)}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader title="Score breakdown & assumptions" subtitle="Each input is 0–100 and must be backed by evidence" />
            <Table caption="Score inputs">
              <thead><tr><Th>Component</Th><Th className="text-right">Weight</Th><Th className="w-32">Value</Th><Th className="text-right">Contribution</Th><Th>Assumption note</Th></tr></thead>
              <tbody>{COMPONENTS.map((c) => {
                const v = inputs[c.key];
                return (
                  <tr key={c.key}>
                    <Td><span className="font-medium">{c.label}</span><p className="text-[11px] text-muted">{c.help}</p></Td>
                    <Td className="text-right tabular">{WEIGHTS[c.key]}</Td>
                    <Td>{editable ? <Input aria-label={`${c.label} value`} type="number" min={0} max={100} step="1" value={v ?? ""} invalid={v != null && (v < 0 || v > 100)}
                      onChange={(e) => setInputs({ ...inputs, [c.key]: e.target.value === "" ? null : Number(e.target.value) })} className="h-8" />
                      : v == null ? <span className="text-warn">Missing</span> : <span className="tabular">{num(v)}</span>}</Td>
                    <Td className="text-right tabular">{v == null ? "—" : num(WEIGHTS[c.key] * v)}</Td>
                    <Td>{editable ? <Input aria-label={`${c.label} note`} value={notes[c.key] ?? ""} maxLength={500} onChange={(e) => setNotes({ ...notes, [c.key]: e.target.value })} className="h-8" />
                      : <span className="text-label text-muted">{notes[c.key] || "—"}</span>}</Td>
                  </tr>
                );
              })}</tbody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
              <span className="text-label text-muted">Saved score: {opp.score == null ? "none" : num(opp.score)}</span>
              {preview == null ? <Badge tone="warn">Insufficient evidence: complete every input to get a score</Badge>
                : <span className="text-body">{dirty ? "Preview" : "Score"}: <b className="text-[20px] tabular">{num(preview)}</b> / 100</span>}
            </div>
          </Card>

          <Card>
            <CardHeader title="Sensitivity analysis" subtitle="Change in score if each input moves by ±10 points" />
            {sens.length === 0 ? <p className="p-4 text-body text-muted">Available once all inputs are present.</p> : (
              <div className="space-y-2 p-4">
                {sens.map((s) => (
                  <div key={s.key} className="grid grid-cols-[120px_1fr_60px_60px] items-center gap-2 text-label">
                    <span className="font-medium">{s.label}</span>
                    <div className="relative h-4 rounded bg-canvas" aria-hidden>
                      <div className="absolute top-0 h-4 rounded-l bg-danger/40" style={{ right: "50%", width: `${Math.abs(s.minus) * 2}%` }} />
                      <div className="absolute top-0 h-4 rounded-r bg-ok/40" style={{ left: "50%", width: `${s.plus * 2}%` }} />
                      <div className="absolute left-1/2 top-0 h-4 w-px bg-ink-soft" />
                    </div>
                    <span className="text-right tabular text-danger">{s.minus}</span><span className="text-right tabular text-ok">+{s.plus}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Evidence per input" />
            <div className="space-y-5 p-4">
              {COMPONENTS.map((c) => (
                <section key={c.key}><h3 className="mb-2 text-body font-semibold">{c.label}</h3>
                  <EvidenceList items={opp.inputs[c.key]?.evidence ?? []} empty={`No evidence for ${c.label.toLowerCase()} yet. This input can't be scored.`} /></section>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Hypothesis" />
            <div className="p-4">{editable ? <Textarea aria-label="Hypothesis" value={hyp} maxLength={4000} onChange={(e) => setHyp(e.target.value)} className="min-h-[120px]" /> : <p className="whitespace-pre-wrap text-body">{hyp || <span className="text-muted">None written.</span>}</p>}</div>
          </Card>
          <Card>
            <CardHeader title="Research checklist" subtitle={`${checklist.filter((c) => c.done).length}/${checklist.length} done`} />
            <ul className="space-y-1.5 p-4">
              {checklist.map((c, i) => <li key={c.id}><Checkbox label={c.label} checked={c.done} disabled={!editable} onChange={() => setChecklist(checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))} /></li>)}
              {editable && (
                <li className="flex gap-2 pt-1">
                  <Input aria-label="New checklist item" value={newItem} onChange={(e) => setNewItem(e.target.value)} className="h-8" placeholder="Add item…" />
                  <Button size="sm" disabled={!newItem.trim()} onClick={() => { setChecklist([...checklist, { id: `new-${Date.now()}`, label: newItem.trim(), done: false }]); setNewItem(""); }}>Add</Button>
                </li>
              )}
            </ul>
          </Card>
          {opp.status === "submitted" && (can("approve") ? (
            <Card>
              <CardHeader title="Decision" subtitle="Managers and admins decide; the reason is recorded" />
              <div className="space-y-3 p-4">
                <Field label="Reason" htmlFor="op-reason" required><Textarea id="op-reason" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field>
                <div className="flex justify-end gap-2">
                  <Button icon={<X className="h-4 w-4" />} disabled={!reason.trim()} loading={decide.isPending && decide.variables?.decision === "reject"} onClick={() => decide.mutate({ decision: "reject", reason, version: opp.version })}>Reject</Button>
                  <Button variant="teal" icon={<Check className="h-4 w-4" />} disabled={!reason.trim()} loading={decide.isPending && decide.variables?.decision === "approve"} onClick={() => decide.mutate({ decision: "approve", reason, version: opp.version })}>Approve</Button>
                </div>
              </div>
            </Card>
          ) : <Notice tone="blue">Waiting for a manager's decision.</Notice>)}
          <Card>
            <CardHeader title="Decision history" />
            {opp.decisions.length === 0 ? <p className="p-4 text-body text-muted">No decisions yet.</p> : (
              <ol className="divide-y divide-line">{opp.decisions.map((d) => (
                <li key={d.id} className="px-4 py-2.5"><p className="text-body"><StatusBadge status={d.decision} /> by {d.actor}</p><p className="text-label text-muted">{dateTime(d.at)}</p><p className="text-body text-ink-soft">{d.reason}</p></li>
              ))}</ol>
            )}
          </Card>
          <CommentsPanel resourceType="opportunity" resourceId={opp.id} />
          <KeyValue items={[{ k: "Version", v: opp.version }]} />
        </div>
      </div>
    </>
  );
}
