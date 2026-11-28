"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageCanvas, type PageData } from "@/components/doc-page";
import { JobProgress } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, CardHeader, EmptyState, Field, FilterBar, Notice, PageHeader, QueryState, Select, Spinner, Textarea, cx } from "@/components/ui";
import { pct } from "@/lib/format";
import { useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type QueueItem = { page_id: string; document_id: string; title: string; page_number: number; confidence: number | null; low_regions: number; language?: string | null; handwriting?: boolean; status: string };

export default function OcrPage() {
  const [f, setF, reset] = useUrlFilters({ doc: "", status: "needs_review", max_conf: "" });
  const q = useWsQuery<QueueItem[]>("/ocr/queue", { document_id: f.doc, status: f.status, max_confidence: f.max_conf, limit: 100 });
  const [active, setActive] = useState<QueueItem | null>(null);
  useEffect(() => { if (q.data && (!active || !q.data.data.some((x) => x.page_id === active.page_id))) setActive(q.data.data[0] ?? null); }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHeader title="OCR review" subtitle="Scanned pages and images: rotation and deskew are corrected automatically, low-confidence regions are flagged for review."
        crumbs={[{ label: "Knowledge hub", href: "/documents" }, { label: "OCR review" }]} />
      <Notice tone="warn">OCR is best effort, especially for handwriting. Accuracy is never guaranteed. Confirm figures against the original before relying on them.</Notice>
      <div className="h-4" />
      <FilterBar onReset={reset}>
        <Field label="Status" htmlFor="ocr-st"><Select id="ocr-st" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
          <option value="needs_review">Needs review</option><option value="corrected">Corrected</option><option value="">All OCR pages</option></Select></Field>
        <Field label="Confidence below" htmlFor="ocr-conf"><Select id="ocr-conf" value={f.max_conf} onChange={(e) => setF({ max_conf: e.target.value })}>
          <option value="">Any</option><option value="0.6">60%</option><option value="0.8">80%</option><option value="0.9">90%</option></Select></Field>
        {f.doc && <Badge tone="blue">Filtered to one document · <button className="underline" onClick={() => setF({ doc: "" })}>clear</button></Badge>}
      </FilterBar>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0}
        empty={<Card><EmptyState illustration="documents" title="Nothing to review" body="Pages with low OCR confidence appear here after scanned PDFs or images are uploaded." action={<Link href="/documents" className="link">Go to Knowledge hub</Link>} /></Card>}>
        {(d) => (
          <div className="grid gap-4 xl:grid-cols-[300px_1fr]">
            <Card className="max-h-[calc(100vh-280px)] overflow-y-auto">
              <ul className="divide-y divide-line" role="listbox" aria-label="Pages to review">
                {d.data.map((p) => (
                  <li key={p.page_id}><button role="option" aria-selected={active?.page_id === p.page_id} onClick={() => setActive(p)}
                    className={cx("w-full px-4 py-3 text-left hover:bg-canvas focus-ring", active?.page_id === p.page_id && "bg-teal-50/60")}>
                    <p className="truncate text-body font-medium">{p.title}</p>
                    <p className="text-label text-muted">Page {p.page_number} · {pct(p.confidence)} · {p.low_regions} low region{p.low_regions === 1 ? "" : "s"}</p>
                    <div className="mt-1 flex gap-1">{p.handwriting && <Badge tone="warn">Handwriting</Badge>}{p.language && <Badge>{p.language}</Badge>}{p.status === "corrected" && <Badge tone="ok">Corrected</Badge>}</div>
                  </button></li>
                ))}
              </ul>
            </Card>
            {active ? <Reviewer key={active.page_id} item={active} onSaved={() => q.refetch()} /> : null}
          </div>
        )}
      </QueryState>
    </>
  );
}

function Reviewer({ item, onSaved }: { item: QueueItem; onSaved: () => void }) {
  const { can } = useSession();
  const toast = useToast();
  const q = useWsQuery<PageData>(`/documents/${item.document_id}/pages/${item.page_number}`);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [region, setRegion] = useState<string | null>(null);
  const [job, setJob] = useState<string | null>(null);
  const page = q.data?.data;
  const threshold = page?.low_confidence_threshold ?? 0.8;
  const regions = useMemo(() => (page?.regions ?? []).filter((r) => r.text !== undefined).sort((a, b) => (a.confidence ?? 1) - (b.confidence ?? 1)), [page]);
  const m = useWsMutation<any, { data: { job_id: string } }>("POST", `/documents/${item.document_id}/ocr-corrections`, {
    onSuccess: (r) => { toast.ok("Corrections saved", "The page is being reindexed."); setEdits({}); setJob(r.data.job_id); onSaved(); },
  });
  const changed = Object.entries(edits).filter(([id, t]) => regions.find((r) => r.id === id)?.text !== t);
  if (q.isLoading) return <Card className="p-6"><Spinner /></Card>;
  if (q.isError || !page) return <Card className="p-4"><Notice tone="danger">{q.error?.message ?? "Page unavailable"}</Notice></Card>;
  return (
    <div className="grid gap-4 2xl:grid-cols-2">
      <Card>
        <CardHeader title={`${item.title} · page ${item.page_number}`} subtitle={<>Confidence {pct(page.confidence)}{page.rotation ? ` · rotated ${page.rotation}°` : ""}{page.deskew_angle ? ` · deskewed ${page.deskew_angle.toFixed(1)}°` : ""}</>}
          actions={<Link className="link text-label" href={`/documents/${item.document_id}?page=${item.page_number}`}>Open document</Link>} />
        <div className="p-4">
          <PageCanvas documentId={item.document_id} page={page} activeRegion={region} onRegion={(id) => { setRegion(id); document.getElementById(`rg-${id}`)?.focus(); }} />
          {!page.has_image && <p className="text-body text-muted">No page image available.</p>}
          <div className="mt-3 flex flex-wrap gap-3 text-label text-muted">
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 border-2 border-danger" />Very low</span>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 border-2 border-warn" />Below {Math.round(threshold * 100)}%</span>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-3 border-2 border-teal" />OK</span>
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Recognised text by region" subtitle="Lowest confidence first. Edit, then save to reindex." />
        <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
          {job && <JobProgress jobId={job} label="Reindexing page" />}
          {regions.length === 0 && <p className="text-body text-muted">No text regions on this page.</p>}
          {regions.map((r) => {
            const low = (r.confidence ?? 1) < threshold;
            return (
              <div key={r.id} className={cx("rounded-lg border p-2", region === r.id ? "border-brand" : "border-line", low && "bg-warn-50/40")}>
                <Field label={`${r.type}${r.confidence != null ? ` · ${Math.round(r.confidence * 100)}%` : ""}${low ? " · low confidence" : ""}`} htmlFor={`rg-${r.id}`}>
                  <Textarea id={`rg-${r.id}`} value={edits[r.id] ?? r.text ?? ""} disabled={!can("write")} onFocus={() => setRegion(r.id)}
                    onChange={(e) => setEdits({ ...edits, [r.id]: e.target.value })} className="min-h-[60px] font-mono text-[13px]" />
                </Field>
              </div>
            );
          })}
          {page.tables.length > 0 && <Notice tone="blue">{page.tables.length} table(s) detected on this page; cells are editable via their regions above.</Notice>}
        </div>
        {can("write") && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
            <span className="text-label text-muted">{changed.length} change{changed.length === 1 ? "" : "s"}</span>
            <Button onClick={() => setEdits({})} disabled={!changed.length}>Discard</Button>
            <Button variant="teal" icon={<Check className="h-4 w-4" />} loading={m.isPending}
              onClick={() => m.mutate({ page_number: item.page_number, corrections: changed.map(([region_id, after]) => ({ region_id, before: regions.find((r) => r.id === region_id)?.text ?? "", after })), mark_reviewed: true })}>
              {changed.length ? "Save corrections" : "Mark reviewed"}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
