"use client";

import { FlaskConical, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, Field, Input, Notice, PageHeader, QueryState, Select, StatusBadge, Table, Td, Textarea, Th, useDisclosure } from "@/components/ui";
import { request, wsPath, type ApiError } from "@/lib/api";
import { relTime } from "@/lib/format";
import { useUrlFilters, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type RunRow = { id: string; question: string; status: string; mode: "fixture" | "live"; owner_name: string; created_at: string; steps_done: number; steps_total: number; sources: number; claims: number; contradictions: number };

export default function ResearchPage() {
  const { can } = useSession();
  const [f, setF] = useUrlFilters({ status: "", mine: "" });
  const q = useWsQuery<RunRow[]>("/research", { ...f, limit: 50 }, { refetchInterval: (qq) => (qq.state.data?.data.some((r) => ["planning", "running", "queued"].includes(r.status)) ? 4000 : false) });
  const dlg = useDisclosure();
  return (
    <>
      <PageHeader title="Deep research" subtitle="Bounded multi-step research jobs: plan, search approved sources, extract and cross-check claims, then synthesise a cited report."
        crumbs={[{ label: "Overview" }, { label: "Deep research" }]}
        actions={can("import") && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={dlg.onOpen}>New research</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Status" htmlFor="rs-st"><Select id="rs-st" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
          <option value="">Any</option>{["awaiting_approval", "running", "succeeded", "failed", "cancelled"].map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}</Select></Field>
        <Checkbox label="Only mine" checked={f.mine === "1"} onChange={(e) => setF({ mine: e.target.checked ? "1" : "" })} />
      </div>
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0}
          empty={<EmptyState illustration="search" title="No research runs yet" body="Ask a research question; Eventra plans the steps and you approve them before it runs."
            action={can("import") ? <Button variant="primary" onClick={dlg.onOpen}>Start research</Button> : undefined} />}>
          {(d) => (
            <Table caption="Research runs">
              <thead><tr><Th>Question</Th><Th>Status</Th><Th>Mode</Th><Th className="text-right">Steps</Th><Th className="text-right">Sources</Th><Th className="text-right">Claims</Th><Th className="text-right">Contradictions</Th><Th>Started</Th></tr></thead>
              <tbody>{d.data.map((r) => (
                <tr key={r.id} className="hover:bg-canvas/60">
                  <Td className="max-w-md"><Link href={`/research/${r.id}`} className="font-medium hover:underline focus-ring rounded">{r.question}</Link><p className="text-label text-muted">{r.owner_name}</p></Td>
                  <Td><StatusBadge status={r.status} /></Td>
                  <Td>{r.mode === "fixture" ? <Badge tone="teal" title="Ran against local fixture sources, not live providers">Fixture</Badge> : <Badge tone="blue">Live</Badge>}</Td>
                  <Td className="text-right tabular">{r.steps_done}/{r.steps_total}</Td><Td className="text-right tabular">{r.sources}</Td><Td className="text-right tabular">{r.claims}</Td>
                  <Td className="text-right tabular">{r.contradictions > 0 ? <Badge tone="warn">{r.contradictions}</Badge> : 0}</Td>
                  <Td className="whitespace-nowrap text-label text-muted">{relTime(r.created_at)}</Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </QueryState>
      </Card>
      <NewResearch open={dlg.open} onClose={dlg.onClose} />
    </>
  );
}

function NewResearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { slug } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [question, setQuestion] = useState("");
  const [docIds, setDocIds] = useState<string[]>([]);
  const [srcIds, setSrcIds] = useState<string[]>([]);
  const [useDb, setUseDb] = useState(true);
  const [budget, setBudget] = useState({ max_steps: 12, max_sources: 30, max_minutes: 10 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  useEffect(() => { if (open) { setQuestion(""); setDocIds([]); setSrcIds([]); setErr(null); } }, [open]);
  const docs = useWsQuery<{ id: string; title: string }[]>(open ? "/documents" : null, { status: "ready", limit: 200 });
  const sources = useWsQuery<{ id: string; name: string; enabled: boolean; permission_status: string }[]>(open ? "/sources" : null);
  const toggle = (arr: string[], set: (v: string[]) => void, id: string) => set(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await request<{ data: { id: string } }>(wsPath(slug, "/research"), { body: { question: question.trim(), document_ids: docIds, source_ids: srcIds, include_database: useDb, budget } });
      toast.ok("Research planned", "Review and approve the plan to start.");
      onClose();
      router.push(`/research/${r.data.id}`);
    } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title="New research" size="xl"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<FlaskConical className="h-4 w-4" />} loading={busy} disabled={question.trim().length < 10 || (!useDb && !docIds.length && !srcIds.length)} onClick={submit}>Plan research</Button></>}>
      <div className="space-y-4">
        {err && <Notice tone="danger">{err.message}{Object.values(err.fieldErrors).map((v, i) => <span key={i} className="block">{v}</span>)}</Notice>}
        <Field label="Research question" htmlFor="nr-q" required hint="Be specific about market, sector and time period"><Textarea id="nr-q" value={question} maxLength={2000} onChange={(e) => setQuestion(e.target.value)} className="min-h-[90px]" placeholder="e.g. How has the medical-technology exhibition calendar in DACH changed since 2023, and who are the main organisers?" /></Field>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-1 text-label font-medium text-ink-soft">Scope: documents ({docIds.length})</p>
            <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {(docs.data?.data ?? []).map((d) => <li key={d.id} className="px-3 py-1.5"><Checkbox label={<span className="text-label">{d.title}</span>} checked={docIds.includes(d.id)} onChange={() => toggle(docIds, setDocIds, d.id)} /></li>)}
              {docs.data?.data.length === 0 && <li className="px-3 py-2 text-label text-muted">No indexed documents</li>}
            </ul>
          </div>
          <div>
            <p className="mb-1 text-label font-medium text-ink-soft">Scope: approved sources ({srcIds.length})</p>
            <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {(sources.data?.data ?? []).filter((s) => s.enabled && s.permission_status === "approved").map((s) => <li key={s.id} className="px-3 py-1.5"><Checkbox label={<span className="text-label">{s.name}</span>} checked={srcIds.includes(s.id)} onChange={() => toggle(srcIds, setSrcIds, s.id)} /></li>)}
              {sources.data && !sources.data.data.some((s) => s.enabled && s.permission_status === "approved") && <li className="px-3 py-2 text-label text-muted">No approved, enabled sources</li>}
            </ul>
          </div>
        </div>
        <Checkbox label="Include published Eventra records (events, competitors, claims)" checked={useDb} onChange={(e) => setUseDb(e.target.checked)} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Max steps" htmlFor="nr-steps" hint="1–12"><Input id="nr-steps" type="number" min={1} max={12} value={budget.max_steps} onChange={(e) => setBudget({ ...budget, max_steps: Math.min(12, Math.max(1, Number(e.target.value))) })} /></Field>
          <Field label="Max sources" htmlFor="nr-src" hint="1–30"><Input id="nr-src" type="number" min={1} max={30} value={budget.max_sources} onChange={(e) => setBudget({ ...budget, max_sources: Math.min(30, Math.max(1, Number(e.target.value))) })} /></Field>
          <Field label="Time limit (minutes)" htmlFor="nr-min" hint="1–10"><Input id="nr-min" type="number" min={1} max={10} value={budget.max_minutes} onChange={(e) => setBudget({ ...budget, max_minutes: Math.min(10, Math.max(1, Number(e.target.value))) })} /></Field>
        </div>
        <Notice tone="blue">Research only reads the scope you choose. With no AI provider configured, runs use deterministic fixture mode and are labelled “Fixture”, not live intelligence.</Notice>
      </div>
    </Dialog>
  );
}
