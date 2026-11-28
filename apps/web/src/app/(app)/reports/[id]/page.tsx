"use client";

import { Download, FileDown, RefreshCw, Send } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CitationChip, CitationList, CommentsPanel, JobProgress, Markdown, type CitationRef } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, KeyValue, Notice, PageHeader, QueryState, Select, SkeletonRows, StatusBadge, Table, Td, Textarea, Th, useDisclosure,
} from "@/components/ui";
import { download, request, wsPath, type ApiError } from "@/lib/api";
import { bytes, dateTime, titleCase } from "@/lib/format";
import { useWsMutation, useWsQuery } from "@/lib/hooks";
import { REPORT_TYPES } from "@/lib/reports";
import { useSession } from "@/lib/session";

type Section = { id: string; heading: string; markdown: string; citations: CitationRef[] };
type Report = {
  id: string; title: string; type: string; status: "draft" | "published"; version: number; owner_id: string; owner_name: string; summary?: string | null; notes?: string | null;
  params: Record<string, any>; filters_label?: string | null; generated_at?: string | null; job_id?: string | null; watermark?: string | null; generation_status?: string | null;
  snapshot?: { sections: Section[] } | null; versions: { version: number; generated_at: string; status: string }[];
};
type Export = { id: string; format: string; status: string; created_at: string; size?: number | null; job_id?: string | null; error?: string | null };
const FORMATS = [["pdf", "PDF"], ["docx", "Word (DOCX)"], ["xlsx", "Excel (XLSX)"], ["csv", "CSV (data tables)"]];

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const { slug, can, me } = useSession();
  const toast = useToast();
  const [version, setVersion] = useState<string>("");
  const q = useWsQuery<Report>(`/reports/${id}`, { version }, { refetchInterval: (qq) => (["queued", "running"].includes(qq.state.data?.data.generation_status ?? "") ? 2500 : false) });
  const exportsQ = useWsQuery<Export[]>(`/reports/${id}/exports`, undefined, { refetchInterval: (qq) => (qq.state.data?.data.some((e) => ["queued", "running"].includes(e.status)) ? 2500 : false) });
  const [notes, setNotes] = useState("");
  const [fmt, setFmt] = useState("pdf");
  const [genJob, setGenJob] = useState<string | null>(null);
  const publish = useDisclosure();
  const r = q.data?.data;
  useEffect(() => { if (r) setNotes(r.notes ?? ""); }, [r]);
  const saveNotes = useWsMutation<any>("PATCH", `/reports/${id}`, { onSuccess: () => toast.ok("Notes saved") });
  const pub = useWsMutation<any>("POST", `/reports/${id}/publish`, { onSuccess: () => { toast.ok("Report published"); publish.onClose(); } });
  const exp = useWsMutation<{ format: string }>("POST", `/reports/${id}/exports`, { onSuccess: () => toast.ok("Export queued") });

  if (q.isLoading) return <SkeletonRows rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const rep = r!;
  const owner = rep.owner_id === me?.user.id;
  const regenerate = async () => {
    try { const res = await request<{ data: { job_id: string } }>(wsPath(slug, `/reports/${id}/generate`), { method: "POST", body: {} }); setGenJob(res.data.job_id); }
    catch (e) { toast.error("Couldn't regenerate", (e as ApiError).message); }
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Reports", href: "/reports" }, { label: rep.title }]}
        title={<span className="flex flex-wrap items-center gap-2">{rep.title}<StatusBadge status={rep.status} /></span>}
        subtitle={`${REPORT_TYPES.find(([k]) => k === rep.type)?.[1] ?? titleCase(rep.type)} · ${rep.owner_name} · v${rep.version}`}
        actions={<>
          {rep.versions.length > 1 && <><label htmlFor="rp-ver" className="sr-only">Version</label>
            <Select id="rp-ver" value={version} onChange={(e) => setVersion(e.target.value)} className="w-40">
              <option value="">Latest (v{rep.versions[0]?.version})</option>{rep.versions.slice(1).map((v) => <option key={v.version} value={v.version}>v{v.version} · {dateTime(v.generated_at)}</option>)}
            </Select></>}
          {(owner || can("admin")) && rep.status === "draft" && <Button icon={<RefreshCw className="h-4 w-4" />} onClick={regenerate}>Regenerate</Button>}
          {can("approve") && rep.status === "draft" && rep.snapshot && <Button variant="primary" icon={<Send className="h-4 w-4" />} onClick={publish.onOpen}>Publish</Button>}
        </>} />
      {(genJob || ["queued", "running"].includes(rep.generation_status ?? "")) && <div className="mb-4"><JobProgress jobId={genJob ?? rep.job_id} label="Generating snapshot" onDone={() => { setGenJob(null); void q.refetch(); }} /></div>}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="border-b border-line px-6 py-4">
            {rep.watermark && <p className="mb-2 inline-block rounded bg-teal-50 px-2 py-0.5 text-label font-semibold uppercase tracking-wide text-teal-700">{rep.watermark}</p>}
            <h2 className="text-section font-semibold">{rep.title}</h2>
            {rep.summary && <p className="mt-1 text-body text-ink-soft">{rep.summary}</p>}
            <KeyValue cols={3} items={[{ k: "Generated", v: dateTime(rep.generated_at) }, { k: "Filters", v: rep.filters_label ?? "—" }, { k: "Version", v: `v${version || rep.version}` }]} />
          </div>
          <div className="space-y-8 px-6 py-5">
            {!rep.snapshot ? <EmptyState compact illustration="documents" title="No snapshot yet" body="The report is generated from workspace data in the background." /> :
              rep.snapshot.sections.map((s) => (
                <section key={s.id} aria-labelledby={`sec-${s.id}`}>
                  <h3 id={`sec-${s.id}`} className="mb-2 text-[16px] font-semibold">{s.heading}</h3>
                  <Markdown text={s.markdown} cite={(mk) => { const i = Number(mk) - 1; const c = s.citations[i]; return c ? <CitationChip c={c} n={i + 1} /> : null; }} />
                  <CitationList citations={s.citations} />
                </section>
              ))}
          </div>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Download" subtitle="Exports render this exact snapshot, including citations and the demo watermark" />
            <div className="space-y-3 p-4">
              <div className="flex gap-2">
                <label htmlFor="rp-fmt" className="sr-only">Format</label>
                <Select id="rp-fmt" value={fmt} onChange={(e) => setFmt(e.target.value)}>{FORMATS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>
                <Button variant="primary" icon={<FileDown className="h-4 w-4" />} loading={exp.isPending} disabled={!rep.snapshot} onClick={() => exp.mutate({ format: fmt })}>Export</Button>
              </div>
              <QueryState q={exportsQ} isEmpty={(d) => d.data.length === 0} empty={<p className="text-label text-muted">No exports yet.</p>}>
                {(d) => (
                  <Table caption="Exports">
                    <thead><tr><Th>Format</Th><Th>Status</Th><Th>Size</Th><Th /></tr></thead>
                    <tbody>{d.data.map((e) => (
                      <tr key={e.id}><Td><Badge>{e.format.toUpperCase()}</Badge></Td><Td><StatusBadge status={e.status} />{e.error && <p className="text-label text-danger">{e.error}</p>}</Td><Td className="text-label">{bytes(e.size)}</Td>
                        <Td>{e.status === "succeeded" && <button aria-label={`Download ${e.format}`} className="rounded p-1 text-brand hover:bg-canvas focus-ring" onClick={() => download(wsPath(slug, `/reports/${id}/exports/${e.id}/download`), `report.${e.format}`).catch((x) => toast.error("Download failed", x.message))}><Download className="h-4 w-4" /></button>}</Td></tr>
                    ))}</tbody>
                  </Table>
                )}
              </QueryState>
            </div>
          </Card>
          <Card>
            <CardHeader title="Analyst notes" subtitle="Included in exports under “Notes”" />
            <div className="space-y-2 p-4">
              <Textarea aria-label="Analyst notes" value={notes} maxLength={10000} disabled={!can("write") || rep.status === "published"} onChange={(e) => setNotes(e.target.value)} className="min-h-[120px]" />
              {can("write") && rep.status === "draft" && <div className="flex justify-end"><Button size="sm" loading={saveNotes.isPending} disabled={notes === (rep.notes ?? "")} onClick={() => saveNotes.mutate({ notes })}>Save notes</Button></div>}
            </div>
          </Card>
          <CommentsPanel resourceType="report" resourceId={rep.id} />
        </div>
      </div>
      {pub.error && <Notice tone="danger">{pub.error.message}</Notice>}
      <ConfirmDialog open={publish.open} onClose={publish.onClose} onConfirm={() => pub.mutate({ version: rep.version })} loading={pub.isPending} title="Publish report?" confirmLabel="Publish"
        body="Published reports are visible to everyone in the workspace, including viewers. The snapshot is frozen; regenerating creates a new draft version." />
    </>
  );
}
