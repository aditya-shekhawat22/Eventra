"use client";

import { ChevronLeft, ChevronRight, Download, MessageSquareText, RefreshCw, Share2, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { HighlightedText, PageCanvas, type PageData } from "@/components/doc-page";
import { BookmarkButton, CommentsPanel, JobProgress, Markdown, useMembers } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, Dialog, EmptyState, ErrorState, Field, Input, KeyValue, Notice, PageHeader, Select, SkeletonRows,
  Spinner, StatusBadge, Table, Tabs, Td, Th, useDisclosure,
} from "@/components/ui";
import { download, request, wsPath, type ApiError } from "@/lib/api";
import { bytes, dateTime, pct } from "@/lib/format";
import { useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type DocDetail = {
  id: string; title: string; mime: string; status: string; error?: string | null; tags: string[]; folder?: { id: string; name: string } | null;
  owner: { id: string; name: string }; summary?: string | null; page_count?: number | null; sheets?: string[]; can_manage: boolean; shared: boolean;
  synthetic?: boolean; needs_ocr_review?: boolean; job_id?: string | null;
  versions: { id: string; version: number; sha256: string; size: number; page_count?: number | null; created_at: string; uploaded_by: string; current: boolean }[];
  acl: { user_id: string; name: string; permission: "read" | "edit" | "owner" }[];
};
type Tab = "preview" | "summary" | "versions" | "access";

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const { slug } = useSession();
  const toast = useToast();
  const q = useWsQuery<DocDetail>(`/documents/${id}`, undefined, { refetchInterval: (qq) => (["processing", "uploaded", "queued"].includes(qq.state.data?.data.status ?? "") ? 3000 : false) });
  const [tab, setTab] = useState<Tab>("preview");
  const [page, setPage] = useState(Number(sp.get("page") ?? 1) || 1);
  const sheet = sp.get("sheet");
  const cite = sp.get("cite");
  const [reindexJob, setReindexJob] = useState<string | null>(null);
  const newVersion = useDisclosure();

  if (q.isLoading) return <SkeletonRows rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!.data;
  const pages = d.page_count ?? 0;
  const go = (n: number) => { const p = Math.min(Math.max(1, n), Math.max(1, pages)); setPage(p); router.replace(`/documents/${id}?page=${p}${cite ? `&cite=${cite}` : ""}`); };

  return (
    <>
      <PageHeader crumbs={[{ label: "Knowledge hub", href: "/documents" }, ...(d.folder ? [{ label: d.folder.name, href: `/documents?folder=${d.folder.id}` }] : []), { label: d.title }]}
        title={<span className="flex flex-wrap items-center gap-2">{d.title}<StatusBadge status={d.status} />{d.synthetic && <Badge tone="teal">Synthetic</Badge>}</span>}
        subtitle={<>{d.owner.name} · {d.shared ? "Shared with workspace" : "Private"} · {d.tags.map((t) => `#${t}`).join(" ")}</>}
        actions={<>
          <BookmarkButton resourceType="document" resourceId={d.id} label={d.title} />
          <Link href={`/copilot?mode=documents&docs=${d.id}`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-4 text-body font-medium hover:bg-canvas focus-ring"><MessageSquareText className="h-4 w-4" />Ask this document</Link>
          <Button icon={<Download className="h-4 w-4" />} onClick={() => download(wsPath(slug, `/documents/${d.id}/download`), d.title).catch((e) => toast.error("Download failed", e.message))}>Download</Button>
          {d.can_manage && <Button icon={<RefreshCw className="h-4 w-4" />} onClick={async () => {
            try { const r = await request<{ data: { job_id: string } }>(wsPath(slug, `/documents/${d.id}/reindex`), { method: "POST", body: {} }); setReindexJob(r.data.job_id); }
            catch (e) { toast.error("Reindex failed", (e as ApiError).message); }
          }}>Reindex</Button>}
          {d.can_manage && <Button icon={<UploadCloud className="h-4 w-4" />} onClick={newVersion.onOpen}>New version</Button>}
        </>} />
      {d.status === "failed" && <div className="mb-4"><Notice tone="danger" title="Processing failed">{d.error ?? "The file could not be parsed."} Try reindexing, or upload a new version.</Notice></div>}
      {d.needs_ocr_review && <div className="mb-4"><Notice tone="warn" title="Low-confidence OCR">Some pages were recognised with low confidence. <Link className="link" href={`/documents/ocr?doc=${d.id}`}>Review corrections</Link></Notice></div>}
      {(reindexJob || (d.status === "processing" && d.job_id)) && <div className="mb-4"><JobProgress jobId={reindexJob ?? d.job_id} label="Parsing and indexing" onDone={() => q.refetch()} /></div>}

      <Tabs<Tab> className="mb-4" value={tab} onChange={setTab} tabs={[{ id: "preview", label: "Preview" }, { id: "summary", label: "Summary" }, { id: "versions", label: "Versions", count: d.versions.length }, ...(d.can_manage ? [{ id: "access" as Tab, label: "Access" }] : [])]} />
      {tab === "preview" && (
        d.status !== "ready" && d.status !== "ocr_review" ? <Card><EmptyState illustration="documents" title="Preview not ready" body="Pages appear once parsing finishes." /></Card> : (
          <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
                {d.sheets?.length ? (
                  <div className="flex flex-wrap gap-1">{d.sheets.map((s, i) => <button key={s} onClick={() => go(i + 1)} className={`rounded-md px-2 py-1 text-label focus-ring ${page === i + 1 ? "bg-teal-50 font-semibold text-teal-700" : "hover:bg-canvas"}`}>{s}</button>)}</div>
                ) : <span className="text-label text-muted">{d.mime.includes("presentation") ? "Slide" : "Page"} {page} of {pages || "?"}</span>}
                <div className="flex items-center gap-1">
                  <Button size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                  <label className="sr-only" htmlFor="pg">Go to page</label>
                  <Input id="pg" type="number" min={1} max={pages} value={page} onChange={(e) => go(Number(e.target.value))} className="h-8 w-16 text-center" />
                  <Button size="sm" aria-label="Next page" disabled={page >= pages} onClick={() => go(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
              <PageView documentId={d.id} page={page} cite={cite} sheet={sheet} />
            </Card>
            <CommentsPanel resourceType="document" resourceId={d.id} />
          </div>
        )
      )}
      {tab === "summary" && <Card className="p-4">{d.summary ? <><Markdown text={d.summary} /><p className="mt-3 text-label text-muted">Extractive summary generated from the document text.</p></> : <EmptyState compact title="No summary yet" body="Summaries are generated after indexing." />}</Card>}
      {tab === "versions" && (
        <Card>
          <Table caption="Versions">
            <thead><tr><Th>Version</Th><Th>Uploaded</Th><Th>By</Th><Th className="text-right">Pages</Th><Th className="text-right">Size</Th><Th>SHA-256</Th></tr></thead>
            <tbody>{d.versions.map((v) => (
              <tr key={v.id}><Td className="font-medium">v{v.version}{v.current && <Badge className="ml-2" tone="ok">Current</Badge>}</Td><Td>{dateTime(v.created_at)}</Td><Td>{v.uploaded_by}</Td>
                <Td className="text-right tabular">{v.page_count ?? "—"}</Td><Td className="text-right tabular">{bytes(v.size)}</Td><Td><code className="text-[11px]" title={v.sha256}>{v.sha256.slice(0, 16)}…</code></Td></tr>
            ))}</tbody>
          </Table>
        </Card>
      )}
      {tab === "access" && <AccessTab doc={d} />}
      <NewVersionDialog open={newVersion.open} onClose={newVersion.onClose} docId={d.id} onUploaded={(j) => { setReindexJob(j); void q.refetch(); }} />
    </>
  );
}

function PageView({ documentId, page, cite, sheet }: { documentId: string; page: number; cite: string | null; sheet: string | null }) {
  const q = useWsQuery<PageData>(`/documents/${documentId}/pages/${page}`, { cite: cite ?? undefined, sheet: sheet ?? undefined });
  useEffect(() => { if (q.data?.data.highlights.length) setTimeout(() => document.getElementById("cite-anchor")?.scrollIntoView({ block: "center" }), 50); }, [q.data]);
  if (q.isLoading) return <div className="p-6"><Spinner label="Loading page" /></div>;
  if (q.isError) return <ErrorState compact error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data!.data;
  return (
    <div className="space-y-4 p-4">
      {p.highlights.length > 0 && <Notice tone="blue">Highlighted: the passage cited in an answer.</Notice>}
      <div className="flex flex-wrap gap-2 text-label text-muted">
        {p.ocr && <Badge tone="blue">OCR</Badge>}{p.confidence != null && <span>Confidence {pct(p.confidence)}</span>}
        {p.language && <span>Language: {p.language}</span>}{p.rotation ? <span>Rotated {p.rotation}°</span> : null}{p.deskew_angle ? <span>Deskewed {p.deskew_angle.toFixed(1)}°</span> : null}
      </div>
      <PageCanvas documentId={documentId} page={p} showRegions={p.ocr} />
      {p.tables.map((t) => (
        <div key={t.id} className="overflow-x-auto">
          <table className="w-full border-collapse text-label">
            <tbody>{t.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`border border-line px-2 py-1 ${c.confidence != null && c.confidence < (p.low_confidence_threshold ?? 0.8) ? "bg-warn-50" : ""}`}>{c.text}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ))}
      <div className="rounded-lg bg-canvas/60 p-4"><HighlightedText text={p.text} highlights={p.highlights} /></div>
    </div>
  );
}

function AccessTab({ doc }: { doc: DocDetail }) {
  const toast = useToast();
  const members = useMembers();
  const [acl, setAcl] = useState(doc.acl);
  const [shared, setShared] = useState(doc.shared);
  const [add, setAdd] = useState("");
  useEffect(() => { setAcl(doc.acl); setShared(doc.shared); }, [doc]);
  const m = useWsMutation<any>("PUT", `/documents/${doc.id}/acl`, { onSuccess: () => toast.ok("Access updated") });
  return (
    <Card>
      <CardHeader title={<span className="inline-flex items-center gap-2"><Share2 className="h-4 w-4" />Who can access</span>} subtitle="Access is checked before search ranking, chat retrieval and every download." />
      <div className="space-y-4 p-4">
        <Field label="Workspace sharing" htmlFor="acl-shared"><Select id="acl-shared" value={String(shared)} onChange={(e) => setShared(e.target.value === "true")}>
          <option value="false">Private: only people listed below</option><option value="true">Everyone in the workspace can read</option></Select></Field>
        <Table caption="Access list">
          <thead><tr><Th>Person</Th><Th>Permission</Th><Th><span className="sr-only">Remove</span></Th></tr></thead>
          <tbody>{acl.map((a) => (
            <tr key={a.user_id}><Td>{a.name}</Td>
              <Td>{a.permission === "owner" ? <Badge tone="navy">Owner</Badge> : (
                <Select aria-label={`Permission for ${a.name}`} value={a.permission} className="h-8 w-32" onChange={(e) => setAcl(acl.map((x) => x.user_id === a.user_id ? { ...x, permission: e.target.value as any } : x))}>
                  <option value="read">Can read</option><option value="edit">Can edit</option></Select>)}</Td>
              <Td>{a.permission !== "owner" && <Button size="sm" variant="ghost" onClick={() => setAcl(acl.filter((x) => x.user_id !== a.user_id))}>Remove</Button>}</Td></tr>
          ))}</tbody>
        </Table>
        <div className="flex items-end gap-2">
          <Field label="Add person" htmlFor="acl-add"><Select id="acl-add" value={add} onChange={(e) => setAdd(e.target.value)} className="min-w-[220px]">
            <option value="">Choose a member…</option>{members.data?.data.filter((u) => !acl.some((a) => a.user_id === u.user_id)).map((u) => <option key={u.user_id} value={u.user_id}>{u.display_name || u.email} ({u.role})</option>)}</Select></Field>
          <Button disabled={!add} onClick={() => { const u = members.data?.data.find((x) => x.user_id === add); if (u) setAcl([...acl, { user_id: u.user_id, name: u.display_name || u.email, permission: "read" }]); setAdd(""); }}>Add</Button>
        </div>
        {m.error && <Notice tone="danger">{m.error.message}</Notice>}
        <div className="flex justify-end"><Button variant="primary" loading={m.isPending} onClick={() => m.mutate({ shared, acl: acl.filter((a) => a.permission !== "owner").map(({ user_id, permission }) => ({ user_id, permission })) })}>Save access</Button></div>
      </div>
    </Card>
  );
}

function NewVersionDialog({ open, onClose, docId, onUploaded }: { open: boolean; onClose: () => void; docId: string; onUploaded: (jobId: string) => void }) {
  const { slug } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setFile(null); setErr(null); } }, [open]);
  return (
    <Dialog open={open} onClose={onClose} title="Upload new version" description="The previous version stays in history; search and citations switch to the new one after indexing."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!file} onClick={async () => {
        setBusy(true); setErr(null);
        const form = new FormData(); form.append("file", file!);
        try { const r = await request<{ data: { job_id: string } }>(wsPath(slug, `/documents/${docId}/versions`), { form }); onUploaded(r.data.job_id); onClose(); }
        catch (e) { setErr((e as ApiError).message); } finally { setBusy(false); }
      }}>Upload</Button></>}>
      <div className="space-y-3">
        {err && <Notice tone="danger">{err}</Notice>}
        <Field label="File" htmlFor="nv-file"><input id="nv-file" type="file" className="block text-body" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        {file && <KeyValue items={[{ k: "Name", v: file.name }, { k: "Size", v: bytes(file.size) }]} />}
      </div>
    </Dialog>
  );
}
