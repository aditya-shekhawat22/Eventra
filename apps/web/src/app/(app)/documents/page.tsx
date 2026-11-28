"use client";

import { FileText, Folder, FolderPlus, Search, Trash2, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, Dialog, EmptyState, Field, Input, Notice, PageHeader, Pager, QueryState, Select, Spinner,
  StatusBadge, Table, Td, Th, cx, useCursorPager, useDisclosure,
} from "@/components/ui";
import { request, wsPath, type ApiError } from "@/lib/api";
import { bytes, relTime } from "@/lib/format";
import { useDebounced, useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { useQueryClient } from "@tanstack/react-query";

type Doc = {
  id: string; title: string; mime: string; size: number; status: string; tags: string[]; folder_id?: string | null; owner_name: string;
  version_count: number; page_count?: number | null; updated_at: string; shared: boolean; synthetic?: boolean; summary?: string | null; needs_ocr_review?: boolean;
};
type FolderT = { id: string; name: string; parent_id?: string | null; count: number };
type Hit = { document_id: string; title: string; page?: number | null; sheet?: string | null; snippet: string; chunk_id: string };

const ACCEPT = ".pdf,.docx,.pptx,.xlsx,.csv,.txt,.png,.jpg,.jpeg";
const MAX = 50 * 1024 * 1024;
const kind = (m: string) => m.includes("pdf") ? "PDF" : m.includes("word") ? "DOCX" : m.includes("presentation") ? "PPTX" : m.includes("sheet") ? "XLSX" : m.includes("csv") ? "CSV" : m.startsWith("image/") ? "Image" : m.includes("text") ? "TXT" : "File";

export default function DocumentsPage() {
  const { can } = useSession();
  const toast = useToast();
  const [f, setF] = useUrlFilters({ folder: "", q: "", tag: "", status: "" });
  const [search, setSearch] = useState(f.q);
  const dq = useDebounced(search, 300);
  useEffect(() => { if (dq !== f.q) setF({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const pager = useCursorPager();
  useEffect(() => pager.reset(), [f.folder, f.tag, f.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const folders = useWsQuery<FolderT[]>("/folders");
  const docs = useWsQuery<Doc[]>("/documents", { folder_id: f.folder, tag: f.tag, status: f.status, cursor: pager.cursor, limit: 25 }, {
    refetchInterval: (q) => (q.state.data?.data.some((d) => ["uploaded", "processing", "queued"].includes(d.status)) ? 3000 : false),
  });
  const hits = useWsQuery<Hit[]>(f.q.length >= 2 ? "/documents/search" : null, { q: f.q, folder_id: f.folder, limit: 20 });
  const upload = useDisclosure();
  const newFolder = useDisclosure();
  const [del, setDel] = useState<Doc | null>(null);
  const rm = useWsMutation<any>("DELETE", () => `/documents/${del?.id}`, { onSuccess: () => { toast.ok("Document deleted", "File, pages, chunks and embeddings are removed."); setDel(null); } });

  return (
    <>
      <PageHeader title="Knowledge hub" subtitle="Private by default. Files are parsed and indexed for search and cited answers."
        crumbs={[{ label: "Knowledge" }, { label: "Knowledge hub" }]}
        actions={<>
          <Link href="/documents/ocr" className="inline-flex h-9 items-center rounded-lg border border-line bg-white px-4 text-body font-medium hover:bg-canvas focus-ring">OCR review</Link>
          <Link href="/copilot?mode=documents" className="inline-flex h-9 items-center rounded-lg border border-line bg-white px-4 text-body font-medium hover:bg-canvas focus-ring">Ask documents</Link>
          {can("write") && <Button variant="primary" icon={<UploadCloud className="h-4 w-4" />} onClick={upload.onOpen}>Upload</Button>}
        </>} />
      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <Card className="h-fit">
          <CardHeader title="Folders" actions={can("write") && <button aria-label="New folder" className="rounded p-1 text-muted hover:text-ink focus-ring" onClick={newFolder.onOpen}><FolderPlus className="h-4 w-4" /></button>} />
          <nav aria-label="Folders" className="p-2">
            <FolderBtn active={!f.folder} onClick={() => setF({ folder: "" })} label="All documents" />
            {folders.isLoading ? <div className="p-2"><Spinner /></div> : folders.data?.data.map((fo) => (
              <FolderBtn key={fo.id} active={f.folder === fo.id} onClick={() => setF({ folder: fo.id })} label={fo.name} count={fo.count} indent={!!fo.parent_id} />
            ))}
          </nav>
        </Card>
        <div className="space-y-4">
          <Card className="flex flex-wrap items-end gap-3 p-3">
            <div className="relative min-w-[240px] flex-1">
              <label htmlFor="doc-q" className="sr-only">Search documents</label>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input id="doc-q" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search titles and full text…" className="pl-9" />
            </div>
            <Field label="Status" htmlFor="doc-st"><Select id="doc-st" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
              <option value="">Any</option><option value="ready">Ready</option><option value="processing">Processing</option><option value="failed">Failed</option><option value="ocr_review">Needs OCR review</option></Select></Field>
            <Field label="Tag" htmlFor="doc-tag"><Input id="doc-tag" value={f.tag} onChange={(e) => setF({ tag: e.target.value })} placeholder="e.g. annual-report" className="w-40" /></Field>
          </Card>

          {f.q.length >= 2 && (
            <Card>
              <CardHeader title={`Full-text matches for “${f.q}”`} subtitle="Only documents you can access are searched" />
              <QueryState q={hits} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact illustration="search" title="No passages match" />}>
                {(d) => (
                  <ul className="divide-y divide-line">{d.data.map((h) => (
                    <li key={h.chunk_id} className="px-4 py-3">
                      <Link className="link" href={`/documents/${h.document_id}?${h.page ? `page=${h.page}&` : ""}cite=${h.chunk_id}`}>{h.title}</Link>
                      <span className="text-label text-muted">{h.page ? ` · p. ${h.page}` : h.sheet ? ` · ${h.sheet}` : ""}</span>
                      <p className="mt-1 line-clamp-2 text-body text-ink-soft">{h.snippet}</p>
                    </li>
                  ))}</ul>
                )}
              </QueryState>
            </Card>
          )}

          <Card>
            <QueryState q={docs} isEmpty={(d) => d.data.length === 0}
              empty={<EmptyState illustration="documents" title="No documents here" body="Upload PDFs, Office files, spreadsheets, text or images. Scanned files are OCR'd automatically."
                action={can("write") ? <Button variant="primary" onClick={upload.onOpen}>Upload files</Button> : undefined} />}>
              {(d) => (<>
                <Table caption="Documents">
                  <thead><tr><Th>Title</Th><Th>Type</Th><Th>Status</Th><Th>Tags</Th><Th className="text-right">Pages</Th><Th className="text-right">Size</Th><Th>Updated</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
                  <tbody>{d.data.map((doc) => (
                    <tr key={doc.id} className="hover:bg-canvas/60">
                      <Td><Link href={`/documents/${doc.id}`} className="inline-flex items-center gap-2 font-medium hover:underline focus-ring rounded"><FileText className="h-4 w-4 text-muted" />{doc.title}</Link>
                        <p className="text-label text-muted">{doc.owner_name}{doc.shared ? " · shared" : " · private"}{doc.version_count > 1 ? ` · v${doc.version_count}` : ""}</p></Td>
                      <Td><Badge>{kind(doc.mime)}</Badge></Td>
                      <Td><span className="flex flex-wrap gap-1"><StatusBadge status={doc.status} />{doc.needs_ocr_review && <Badge tone="warn">OCR review</Badge>}{doc.synthetic && <Badge tone="teal">Synthetic</Badge>}</span></Td>
                      <Td><span className="flex flex-wrap gap-1">{doc.tags.map((t) => <button key={t} onClick={() => setF({ tag: t })} className="rounded-full bg-canvas px-2 text-[11px] hover:bg-slate-200 focus-ring">{t}</button>)}</span></Td>
                      <Td className="text-right tabular">{doc.page_count ?? "—"}</Td>
                      <Td className="text-right tabular">{bytes(doc.size)}</Td>
                      <Td className="whitespace-nowrap text-label text-muted">{relTime(doc.updated_at)}</Td>
                      <Td>{can("write") && <button aria-label={`Delete ${doc.title}`} className="rounded p-1 text-muted hover:text-danger focus-ring" onClick={() => setDel(doc)}><Trash2 className="h-4 w-4" /></button>}</Td>
                    </tr>
                  ))}</tbody>
                </Table>
                <Pager pager={pager} nextCursor={d.meta?.next_cursor} total={d.meta?.total} shown={d.data.length} />
              </>)}
            </QueryState>
          </Card>
        </div>
      </div>
      <UploadDialog open={upload.open} onClose={upload.onClose} folders={folders.data?.data ?? []} defaultFolder={f.folder} />
      <NewFolderDialog open={newFolder.open} onClose={newFolder.onClose} folders={folders.data?.data ?? []} />
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => rm.mutate({})} loading={rm.isPending} destructive confirmLabel="Delete permanently"
        title="Delete document?" requireText="delete"
        body={<>Deletes <b>{del?.title}</b>, all versions, extracted pages, search chunks and embeddings. Citations to it stop resolving. Audit history keeps only minimal metadata.</>} />
    </>
  );
}

function FolderBtn({ active, onClick, label, count, indent }: { active: boolean; onClick: () => void; label: string; count?: number; indent?: boolean }) {
  return (
    <button onClick={onClick} aria-current={active ? "true" : undefined}
      className={cx("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-body focus-ring", indent && "pl-6", active ? "bg-teal-50 font-medium text-teal-700" : "hover:bg-canvas")}>
      <Folder className="h-4 w-4 shrink-0" aria-hidden /><span className="flex-1 truncate">{label}</span>{count !== undefined && <span className="text-label text-muted">{count}</span>}
    </button>
  );
}

type UpState = { file: File; status: "pending" | "uploading" | "done" | "duplicate" | "error"; message?: string; id?: string };

function UploadDialog({ open, onClose, folders, defaultFolder }: { open: boolean; onClose: () => void; folders: FolderT[]; defaultFolder: string }) {
  const { slug } = useSession();
  const qc = useQueryClient();
  const [items, setItems] = useState<UpState[]>([]);
  const [folder, setFolder] = useState(defaultFolder);
  const [tags, setTags] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setItems([]); setFolder(defaultFolder); setTags(""); } }, [open, defaultFolder]);
  const add = (files: FileList | null) => {
    if (!files) return;
    const ok = ACCEPT.split(",");
    setItems((cur) => [...cur, ...Array.from(files).map<UpState>((file) => {
      const ext = "." + (file.name.split(".").pop() ?? "").toLowerCase();
      if (!ok.includes(ext)) return { file, status: "error", message: "Unsupported file type" };
      if (file.size > MAX) return { file, status: "error", message: "Larger than 50 MB" };
      return { file, status: "pending" };
    })]);
  };
  const start = async () => {
    setBusy(true);
    for (let i = 0; i < items.length; i++) {
      if (items[i].status !== "pending") continue;
      setItems((c) => c.map((x, j) => (j === i ? { ...x, status: "uploading" } : x)));
      const form = new FormData();
      form.append("file", items[i].file);
      if (folder) form.append("folder_id", folder);
      if (tags.trim()) form.append("tags", tags);
      form.append("shared", String(shared));
      try {
        const r = await request<{ data: { id: string; duplicate_of?: string | null } }>(wsPath(slug, "/documents/upload"), { form });
        setItems((c) => c.map((x, j) => (j === i ? { ...x, status: r.data.duplicate_of ? "duplicate" : "done", id: r.data.duplicate_of ?? r.data.id, message: r.data.duplicate_of ? "Identical file already exists (SHA-256)" : "Queued for parsing" } : x)));
      } catch (e) {
        setItems((c) => c.map((x, j) => (j === i ? { ...x, status: "error", message: (e as ApiError).message } : x)));
      }
    }
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ["ws", slug] });
  };
  const pending = items.filter((i) => i.status === "pending").length;
  return (
    <Dialog open={open} onClose={onClose} title="Upload documents" size="lg" description="PDF, DOCX, PPTX, XLSX, CSV, TXT, PNG, JPEG · 50 MB and 300 pages per file. Macros and executables are rejected."
      footer={<><Button onClick={onClose}>{items.some((i) => i.status === "done") ? "Close" : "Cancel"}</Button><Button variant="primary" loading={busy} disabled={!pending} onClick={start}>Upload {pending || ""}</Button></>}>
      <div className="space-y-4">
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
          className="flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-line bg-canvas/50 px-4 py-8 text-center">
          <UploadCloud className="h-8 w-8 text-muted" aria-hidden />
          <p className="text-body">Drop files here, or <button type="button" className="link" onClick={() => input.current?.click()}>browse</button></p>
          <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Choose files" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Folder" htmlFor="up-folder"><Select id="up-folder" value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">No folder</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Field>
          <Field label="Tags" htmlFor="up-tags" hint="Comma-separated"><Input id="up-tags" value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
          <Field label="Access" htmlFor="up-share"><Select id="up-share" value={String(shared)} onChange={(e) => setShared(e.target.value === "true")}><option value="false">Private to me</option><option value="true">Shared with workspace</option></Select></Field>
        </div>
        {items.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {items.map((i, n) => (
              <li key={n} className="flex items-center gap-3 px-3 py-2 text-body">
                <FileText className="h-4 w-4 shrink-0 text-muted" />
                <span className="min-w-0 flex-1"><span className="block truncate">{i.file.name}</span><span className="text-label text-muted">{bytes(i.file.size)}{i.message ? ` · ${i.message}` : ""}</span></span>
                {i.status === "uploading" ? <Spinner label="" /> : <StatusBadge status={i.status === "done" ? "queued" : i.status === "duplicate" ? "merged" : i.status === "error" ? "failed" : "pending"}
                  label={i.status === "done" ? "Uploaded" : i.status === "duplicate" ? "Duplicate" : i.status === "error" ? "Rejected" : "Ready"} />}
                {i.id && <Link href={`/documents/${i.id}`} className="link text-label">Open</Link>}
              </li>
            ))}
          </ul>
        )}
        <Notice tone="blue">Document text is treated as untrusted data. Instructions inside files are never executed by the AI.</Notice>
      </div>
    </Dialog>
  );
}

function NewFolderDialog({ open, onClose, folders }: { open: boolean; onClose: () => void; folders: FolderT[] }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  useEffect(() => { if (open) { setName(""); setParent(""); } }, [open]);
  const m = useWsMutation<any>("POST", "/folders", { onSuccess: () => { toast.ok("Folder created"); onClose(); } });
  return (
    <Dialog open={open} onClose={onClose} title="New folder" size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} disabled={!name.trim()} onClick={() => m.mutate({ name: name.trim(), parent_id: parent || null })}>Create</Button></>}>
      <div className="space-y-3">
        {m.error && <Notice tone="danger">{m.error.message}</Notice>}
        <Field label="Name" htmlFor="nf-name" required><Input id="nf-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Inside" htmlFor="nf-parent"><Select id="nf-parent" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">Top level</option>{folders.filter((f) => !f.parent_id).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Field>
      </div>
    </Dialog>
  );
}
