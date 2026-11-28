"use client";

import { ArrowDown, ArrowUp, Download, Play, Plus, Square, Trash2 } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CitationChip, CitationList, CommentsPanel, Markdown, BookmarkButton, type CitationRef } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Input, KeyValue, Notice, PageHeader, ProgressBar, Select,
  SkeletonRows, StatusBadge, Table, Tabs, Td, Th, cx, useDisclosure,
} from "@/components/ui";
import { download, wsPath } from "@/lib/api";
import { dateTime, pct, titleCase } from "@/lib/format";
import { useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type Step = { id?: string; ordinal: number; kind: "search_documents" | "search_sources" | "query_database" | "cross_check" | "synthesize"; title: string; query: string; status?: string; result_summary?: string | null; sources_found?: number; started_at?: string | null; finished_at?: string | null; error?: string | null };
type Claim = { id: string; claim: string; confidence: number; contradiction_group?: string | null; stance: "supports" | "contradicts" | "neutral"; citation: CitationRef; step_ordinal: number };
type Run = {
  id: string; question: string; status: string; mode: "fixture" | "live"; owner_name: string; owner_id: string; created_at: string; finished_at?: string | null;
  budget: { max_steps: number; max_sources: number; max_minutes: number }; usage: { steps: number; sources: number; seconds: number; tokens?: number | null };
  progress: number; message?: string | null; error?: string | null; plan: Step[]; report_markdown?: string | null; report_citations: CitationRef[];
  scope: { documents: { id: string; title: string }[]; sources: { id: string; name: string }[]; include_database: boolean };
};
type Tab = "plan" | "evidence" | "contradictions" | "report";
const KINDS: Step["kind"][] = ["search_documents", "search_sources", "query_database", "cross_check", "synthesize"];
const ACTIVE = ["planning", "queued", "running"];

export default function ResearchRunPage() {
  const { id } = useParams<{ id: string }>();
  const { slug, me, can } = useSession();
  const toast = useToast();
  const q = useWsQuery<Run>(`/research/${id}`, undefined, { refetchInterval: (qq) => (ACTIVE.includes(qq.state.data?.data.status ?? "") ? 2000 : false) });
  const claims = useWsQuery<Claim[]>(`/research/${id}/claims`, undefined, { enabled: !!q.data && q.data.data.status !== "planning" && q.data.data.status !== "awaiting_approval" });
  const [tab, setTab] = useState<Tab>("plan");
  const [plan, setPlan] = useState<Step[] | null>(null);
  const cancelDlg = useDisclosure();
  const run = q.data?.data;
  useEffect(() => { if (run?.status === "succeeded") setTab((t) => (t === "plan" ? "report" : t)); }, [run?.status]);
  useEffect(() => { if (run && run.status === "awaiting_approval" && plan === null) setPlan(run.plan); }, [run, plan]);
  const savePlan = useWsMutation<any>("PATCH", `/research/${id}/plan`, { onSuccess: () => toast.ok("Plan saved") });
  const start = useWsMutation<any>("POST", `/research/${id}/start`, { onSuccess: () => { toast.ok("Research started"); setPlan(null); } });
  const cancel = useWsMutation<any>("POST", `/research/${id}/cancel`, { onSuccess: () => { toast.ok("Cancellation requested"); cancelDlg.onClose(); } });
  const groups = useMemo(() => {
    const g: Record<string, Claim[]> = {};
    (claims.data?.data ?? []).forEach((c) => { if (c.contradiction_group) (g[c.contradiction_group] ??= []).push(c); });
    return Object.entries(g).filter(([, cs]) => cs.some((c) => c.stance === "contradicts") || new Set(cs.map((c) => c.claim)).size > 1);
  }, [claims.data]);

  if (q.isLoading) return <SkeletonRows rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = run!;
  const owner = r.owner_id === me?.user.id;
  const editable = r.status === "awaiting_approval" && (owner || can("admin"));
  const steps = editable && plan ? plan : r.plan;
  const setStep = (i: number, patch: Partial<Step>) => setPlan(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) => { const c = [...steps]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x); setPlan(c.map((s, j) => ({ ...s, ordinal: j + 1 }))); };
  const cite = (marker: string) => { const i = Number(marker) - 1; const c = r.report_citations[i]; return c ? <CitationChip c={c} n={i + 1} /> : null; };

  return (
    <>
      <PageHeader crumbs={[{ label: "Deep research", href: "/research" }, { label: "Run" }]} title={r.question}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={r.status} />
          {r.mode === "fixture" ? <Badge tone="teal">Fixture mode: local test sources, not live intelligence</Badge> : <Badge tone="blue">Live provider</Badge>}
          <span>{r.owner_name} · {dateTime(r.created_at)}</span></span>}
        actions={<>
          <BookmarkButton resourceType="research" resourceId={r.id} label={r.question} />
          {ACTIVE.includes(r.status) && (owner || can("admin")) && <Button variant="danger" icon={<Square className="h-4 w-4" />} onClick={cancelDlg.onOpen}>Cancel</Button>}
          {r.status === "succeeded" && ["pdf", "docx", "md"].map((f) => (
            <Button key={f} icon={<Download className="h-4 w-4" />} onClick={() => download(wsPath(slug, `/research/${r.id}/export`), `research.${f}`, { format: f }).catch((e) => toast.error("Export failed", e.message))}>{f.toUpperCase()}</Button>
          ))}
        </>} />

      <Card className="mb-4 p-4">
        <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            {ACTIVE.includes(r.status) && <><ProgressBar value={r.progress} label="Research progress" /><p className="text-label text-muted">{r.message ?? "Working…"}</p></>}
            {r.status === "failed" && <Notice tone="danger" title="Research failed">{r.error}</Notice>}
            {r.status === "cancelled" && <Notice tone="warn">Cancelled. Completed steps and their evidence are kept.</Notice>}
            {r.status === "awaiting_approval" && <Notice tone="blue" title="Review the plan">Edit, reorder or remove steps, then start. Nothing is searched until you approve.</Notice>}
            <p className="text-label text-muted">Scope: {[r.scope.include_database && "Eventra records", ...r.scope.documents.map((d) => d.title), ...r.scope.sources.map((s) => s.name)].filter(Boolean).join(" · ") || "—"}</p>
          </div>
          <KeyValue cols={3} items={[
            { k: "Steps", v: `${r.usage.steps} / ${r.budget.max_steps}` }, { k: "Sources", v: `${r.usage.sources} / ${r.budget.max_sources}` },
            { k: "Time", v: `${Math.round(r.usage.seconds / 60 * 10) / 10} / ${r.budget.max_minutes} min` },
          ]} />
        </div>
      </Card>

      <Tabs<Tab> className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: "plan", label: "Plan & progress", count: steps.length }, { id: "evidence", label: "Evidence", count: claims.data?.data.length },
        { id: "contradictions", label: "Contradictions", count: groups.length }, { id: "report", label: "Report" },
      ]} />

      {tab === "plan" && (
        <Card>
          {r.status === "planning" ? <EmptyState compact title="Drafting a plan…" body="This usually takes a few seconds." /> : (
            <ol className="divide-y divide-line">
              {steps.map((s, i) => (
                <li key={s.id ?? i} className="flex gap-3 px-4 py-3">
                  <span className={cx("mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-label font-semibold", s.status === "succeeded" ? "bg-ok-50 text-ok" : s.status === "running" ? "bg-brand-50 text-brand" : s.status === "failed" ? "bg-danger-50 text-danger" : "bg-canvas text-muted")}>{i + 1}</span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {editable ? (
                      <div className="grid gap-2 md:grid-cols-[180px_1fr]">
                        <Select aria-label={`Step ${i + 1} type`} value={s.kind} onChange={(e) => setStep(i, { kind: e.target.value as Step["kind"] })} className="h-8">{KINDS.map((k) => <option key={k} value={k}>{titleCase(k)}</option>)}</Select>
                        <Input aria-label={`Step ${i + 1} title`} value={s.title} maxLength={200} onChange={(e) => setStep(i, { title: e.target.value })} className="h-8" />
                        <span className="hidden md:block" />
                        <Input aria-label={`Step ${i + 1} query`} value={s.query} maxLength={500} onChange={(e) => setStep(i, { query: e.target.value })} className="h-8" placeholder="Search query" />
                      </div>
                    ) : (<>
                      <p className="text-body font-medium">{s.title} <Badge className="ml-1">{titleCase(s.kind)}</Badge> {s.status && <StatusBadge status={s.status} />}</p>
                      <p className="text-label text-muted">Query: {s.query}</p>
                      {s.result_summary && <p className="text-body text-ink-soft">{s.result_summary}</p>}
                      {s.error && <p className="text-label text-danger">{s.error}</p>}
                      {s.sources_found !== undefined && s.status && <p className="text-label text-muted">{s.sources_found} source(s) found</p>}
                    </>)}
                  </div>
                  {editable && (
                    <div className="flex shrink-0 items-start gap-1">
                      <button aria-label="Move step up" disabled={i === 0} className="rounded p-1 text-muted hover:text-ink disabled:opacity-30 focus-ring" onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></button>
                      <button aria-label="Move step down" disabled={i === steps.length - 1} className="rounded p-1 text-muted hover:text-ink disabled:opacity-30 focus-ring" onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></button>
                      <button aria-label="Remove step" className="rounded p-1 text-muted hover:text-danger focus-ring" onClick={() => setPlan(steps.filter((_, j) => j !== i).map((x, j) => ({ ...x, ordinal: j + 1 })))}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          {editable && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
              <Button size="sm" icon={<Plus className="h-4 w-4" />} disabled={steps.length >= r.budget.max_steps}
                onClick={() => setPlan([...steps.filter((s) => s.kind !== "synthesize"), { ordinal: 0, kind: "search_documents" as const, title: "New step", query: "" }, ...steps.filter((s) => s.kind === "synthesize")].map((s, j) => ({ ...s, ordinal: j + 1 })))}>Add step</Button>
              <div className="flex gap-2">
                <Button loading={savePlan.isPending} onClick={() => savePlan.mutate({ steps })}>Save plan</Button>
                <Button variant="teal" icon={<Play className="h-4 w-4" />} loading={start.isPending} disabled={!steps.length || steps.some((s) => !s.query.trim() && s.kind !== "synthesize")}
                  onClick={async () => { await savePlan.mutateAsync({ steps }); start.mutate({}); }}>Approve and start</Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === "evidence" && (
        <Card>
          {(claims.data?.data.length ?? 0) === 0 ? <EmptyState compact title="No claims extracted yet" /> : (
            <Table caption="Evidence table">
              <thead><tr><Th>Claim</Th><Th>Source</Th><Th className="text-right">Confidence</Th><Th>Stance</Th><Th className="text-right">Step</Th></tr></thead>
              <tbody>{claims.data!.data.map((c, i) => (
                <tr key={c.id} className={c.contradiction_group ? "bg-warn-50/30" : undefined}>
                  <Td className="max-w-md">{c.claim}</Td>
                  <Td><CitationList citations={[{ ...c.citation, marker: String(i + 1) }]} /></Td>
                  <Td className="text-right tabular">{pct(c.confidence)}</Td>
                  <Td><Badge tone={c.stance === "contradicts" ? "danger" : c.stance === "supports" ? "ok" : "neutral"}>{c.stance}</Badge></Td>
                  <Td className="text-right tabular">{c.step_ordinal}</Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "contradictions" && (
        groups.length === 0 ? <Card><EmptyState compact title="No contradictions found" body="Cross-checked claims agree, or there wasn't overlapping evidence to compare." /></Card> : (
          <div className="space-y-4">{groups.map(([g, cs]) => (
            <Card key={g}><CardHeader title={`Disagreement: ${cs[0].claim.slice(0, 90)}${cs[0].claim.length > 90 ? "…" : ""}`} subtitle={`${cs.length} conflicting statements`} />
              <ul className="divide-y divide-line">{cs.map((c, i) => (
                <li key={c.id} className="px-4 py-3"><p className="text-body">{c.claim}</p><CitationList citations={[{ ...c.citation, marker: String(i + 1) }]} /></li>
              ))}</ul>
            </Card>
          ))}</div>
        )
      )}

      {tab === "report" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="p-5 xl:col-span-2">
            {r.report_markdown ? <>
              <Markdown text={r.report_markdown} cite={cite} />
              <h3 className="mt-6 text-body font-semibold">Sources</h3>
              <CitationList citations={r.report_citations} />
              <p className="mt-4 text-label text-muted">Every factual statement must cite a source; unsupported statements are removed during synthesis. {r.mode === "fixture" ? "Generated in fixture mode from local test sources." : ""}</p>
            </> : <EmptyState compact title="Report not ready" body={ACTIVE.includes(r.status) ? "The report is written in the final synthesis step." : "This run did not produce a report."} />}
          </Card>
          <CommentsPanel resourceType="research" resourceId={r.id} />
        </div>
      )}
      <ConfirmDialog open={cancelDlg.open} onClose={cancelDlg.onClose} onConfirm={() => cancel.mutate({})} loading={cancel.isPending} destructive confirmLabel="Cancel research"
        title="Cancel this research run?" body="The current step stops at the next checkpoint. Evidence gathered so far is kept." />
    </>
  );
}
