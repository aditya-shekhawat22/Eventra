"use client";

// Shared domain components reused across modules: lookups and filter selects, saved views,
// a safe Markdown renderer (no raw HTML), evidence + citation display, job progress, and the
// comments / bookmark / task panel used for collaboration on any resource.
import { Bookmark, BookmarkCheck, ExternalLink, FileText, MessageSquare, Save, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { request, wsPath } from "@/lib/api";
import { COUNTRY_OPTIONS, countryName } from "@/lib/countries";
import { dateOnly, dateTime, initials, relTime, titleCase } from "@/lib/format";
import { useJob, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { useToast } from "./toast";
import {
  Badge, Button, Card, CardHeader, Dialog, EmptyState, ErrorState, Field, Input, Notice, ProgressBar, Select, Spinner,
  StatusBadge, Textarea, cx, useDisclosure,
} from "./ui";

/* ------------------------------------------------------------------ Lookups */
export type Sector = { id: string; name: string; parent_id?: string | null };
export type OrganiserLite = { id: string; name: string };

export function useSectors() {
  return useWsQuery<Sector[]>("/sectors", undefined, { staleTime: 5 * 60_000 });
}
export function useOrganiserOptions() {
  return useWsQuery<OrganiserLite[]>("/organisers", { fields: "lite", limit: 500 }, { staleTime: 5 * 60_000 });
}
export function useMembers() {
  return useWsQuery<{ user_id: string; display_name: string; email: string; role: string }[]>("/members", undefined, { staleTime: 5 * 60_000 });
}

export function SectorSelect({ value, onChange, id = "f-sector", label = "Sector", allLabel = "All sectors" }: {
  value: string; onChange: (v: string) => void; id?: string; label?: string; allLabel?: string;
}) {
  const q = useSectors();
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={q.isLoading} className="min-w-[160px]">
        <option value="">{q.isLoading ? "Loading…" : allLabel}</option>
        {q.data?.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
    </Field>
  );
}

export function CountrySelect({ value, onChange, id = "f-country", label = "Country", allLabel = "All countries", only }: {
  value: string; onChange: (v: string) => void; id?: string; label?: string; allLabel?: string; only?: string[];
}) {
  const opts = only ? COUNTRY_OPTIONS.filter(([c]) => only.includes(c)) : COUNTRY_OPTIONS;
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="min-w-[160px]">
        <option value="">{allLabel}</option>
        {opts.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
      </Select>
    </Field>
  );
}

export function OrganiserSelect({ value, onChange, id = "f-organiser", label = "Organiser", allLabel = "All organisers" }: {
  value: string; onChange: (v: string) => void; id?: string; label?: string; allLabel?: string;
}) {
  const q = useOrganiserOptions();
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={q.isLoading} className="min-w-[180px]">
        <option value="">{q.isLoading ? "Loading…" : allLabel}</option>
        {q.data?.data.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </Select>
    </Field>
  );
}

export function DateRangeFields({ from, to, onChange, idPrefix = "f" }: {
  from: string; to: string; onChange: (p: { from?: string; to?: string }) => void; idPrefix?: string;
}) {
  const invalid = !!from && !!to && from > to;
  return (
    <>
      <Field label="From" htmlFor={`${idPrefix}-from`}>
        <Input id={`${idPrefix}-from`} type="date" value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value })} invalid={invalid} />
      </Field>
      <Field label="To" htmlFor={`${idPrefix}-to`} error={invalid ? "End is before start" : undefined}>
        <Input id={`${idPrefix}-to`} type="date" value={to} min={from || undefined} onChange={(e) => onChange({ to: e.target.value })} invalid={invalid} />
      </Field>
    </>
  );
}

/* ------------------------------------------------------------------ Record status */
/** Verified / unverified / stale / synthetic / forecast must always be distinguishable (BRD §5). */
export function RecordFlags({ verification, stale, synthetic, forecast }: { verification?: string | null; stale?: boolean; synthetic?: boolean; forecast?: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {verification && <StatusBadge status={verification} />}
      {stale && <StatusBadge status="stale" />}
      {synthetic && <Badge tone="teal" title="Fictional demo data generated with seed 42">Synthetic</Badge>}
      {forecast && <Badge tone="navy">Forecast</Badge>}
    </span>
  );
}

export function Freshness({ at, staleAfterDays = 30 }: { at?: string | null; staleAfterDays?: number }) {
  if (!at) return <span className="text-label text-muted">Never checked</span>;
  const days = (Date.now() - new Date(at).getTime()) / 86_400_000;
  return <span className={cx("text-label", days > staleAfterDays ? "text-warn" : "text-muted")} title={dateTime(at)}>Checked {relTime(at)}</span>;
}

/* ------------------------------------------------------------------ Saved views */
type SavedView = { id: string; name: string; module: string; filters_json: Record<string, string> };

export function SavedViews({ module, current, onApply }: { module: string; current: Record<string, string>; onApply: (f: Record<string, string>) => void }) {
  const toast = useToast();
  const { can } = useSession();
  const q = useWsQuery<SavedView[]>("/saved-views", { module });
  const dlg = useDisclosure();
  const [name, setName] = useState("");
  const create = useWsMutation<any>("POST", "/saved-views", {
    onSuccess: () => { toast.ok("View saved"); dlg.onClose(); setName(""); },
  });
  const del = useWsMutation<{ id: string }>("DELETE", (b) => `/saved-views/${b.id}`, { onSuccess: () => toast.ok("View deleted") });
  const views = q.data?.data ?? [];
  const active = Object.values(current).some(Boolean);
  return (
    <div className="flex items-end gap-2">
      <Field label="Saved views" htmlFor={`sv-${module}`}>
        <Select id={`sv-${module}`} value="" className="min-w-[150px]" disabled={q.isLoading}
          onChange={(e) => { const v = views.find((x) => x.id === e.target.value); if (v) onApply(v.filters_json); }}>
          <option value="">{q.isLoading ? "Loading…" : views.length ? "Apply a view…" : "No saved views"}</option>
          {views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </Select>
      </Field>
      {can("read") && (
        <Button size="sm" className="mb-0.5" icon={<Save className="h-4 w-4" />} onClick={dlg.onOpen} disabled={!active} title={active ? "Save current filters" : "Set a filter first"}>
          Save view
        </Button>
      )}
      <Dialog open={dlg.open} onClose={dlg.onClose} title="Save view" description="Saves the current filters so you can re-apply them later."
        footer={<><Button onClick={dlg.onClose}>Cancel</Button>
          <Button variant="primary" loading={create.isPending} disabled={!name.trim()}
            onClick={() => create.mutate({ name: name.trim(), module, filters_json: current })}>Save</Button></>}>
        <div className="space-y-3">
          <Field label="Name" htmlFor="sv-name" error={create.error?.fieldErrors?.name ?? (create.error && !create.error.fieldErrors?.name ? create.error.message : undefined)}>
            <Input id="sv-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <div className="flex flex-wrap gap-1">
            {Object.entries(current).filter(([, v]) => v).map(([k, v]) => <Badge key={k}>{titleCase(k)}: {k === "country" ? countryName(v) : v}</Badge>)}
          </div>
          {views.length > 0 && (
            <div>
              <p className="mb-1 text-label font-medium text-muted">Existing views</p>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {views.map((v) => (
                  <li key={v.id} className="flex items-center justify-between px-3 py-1.5 text-body">
                    {v.name}
                    <button className="rounded p-1 text-muted hover:text-danger focus-ring" aria-label={`Delete view ${v.name}`} onClick={() => del.mutate({ id: v.id })}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ Safe Markdown */
// Minimal Markdown → React. Never uses dangerouslySetInnerHTML; retrieved/model text is untrusted.
// Supports headings, paragraphs, lists, tables, bold/italic/code, links (http/https/relative only)
// and citation markers like [1] or [c:abc123] which render as clickable chips.
type CiteFn = (marker: string) => ReactNode | null;

function safeHref(h: string): string | null {
  if (h.startsWith("/") && !h.startsWith("//")) return h;
  try {
    const u = new URL(h);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function inline(text: string, cite?: CiteFn, keyBase = ""): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\[(?:\d{1,3}|c:[A-Za-z0-9_-]{1,40})\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${keyBase}-${i++}`;
    if (t.startsWith("**")) out.push(<strong key={k}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("*")) out.push(<em key={k}>{t.slice(1, -1)}</em>);
    else if (/^\[[^\]]+\]\(/.test(t)) {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t) ?? [];
      const h = href ? safeHref(href) : null;
      out.push(h ? <a key={k} href={h} className="link" target={h.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer nofollow">{label}</a> : <span key={k}>{label}</span>);
    } else {
      const marker = t.slice(1, -1);
      const node = cite?.(marker);
      out.push(node ? <Fragment key={k}>{node}</Fragment> : t);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text, cite, className }: { text: string; cite?: CiteFn; className?: string }) {
  const blocks = useMemo(() => {
    const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");
    const nodes: ReactNode[] = [];
    let i = 0;
    let key = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      const h = /^(#{1,3})\s+(.*)$/.exec(line);
      if (h) {
        const Tag = (`h${h[1].length}` as "h1" | "h2" | "h3");
        nodes.push(<Tag key={key++}>{inline(h[2], cite, `h${key}`)}</Tag>);
        i++; continue;
      }
      if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const row = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        const head = row(line);
        i += 2;
        const body: string[][] = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) body.push(row(lines[i++]));
        nodes.push(
          <div key={key++} className="overflow-x-auto"><table>
            <thead><tr>{head.map((c, j) => <th key={j}>{inline(c, cite, `th${j}`)}</th>)}</tr></thead>
            <tbody>{body.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c, cite, `td${ri}-${j}`)}</td>)}</tr>)}</tbody>
          </table></div>,
        );
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
        const ordered = /^\s*\d+\./.test(line);
        const items: string[] = [];
        while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ""));
        const L = ordered ? "ol" : "ul";
        nodes.push(<L key={key++}>{items.map((it, j) => <li key={j}>{inline(it, cite, `li${key}-${j}`)}</li>)}</L>);
        continue;
      }
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,3})\s|^\s*([-*]|\d+\.)\s+|^\s*\|/.test(lines[i])) para.push(lines[i++]);
      nodes.push(<p key={key++}>{inline(para.join(" "), cite, `p${key}`)}</p>);
    }
    return nodes;
  }, [text, cite]);
  return <div className={cx("prose-er", className)}>{blocks}</div>;
}

/* ------------------------------------------------------------------ Evidence & citations */
export type EvidenceRef = {
  id: string; url?: string | null; title?: string | null; observed_at?: string | null; verification_status?: string | null;
  source_name?: string | null; excerpt?: string | null; synthetic?: boolean;
};

export type CitationRef = {
  id: string; marker?: string; document_id?: string | null; document_title?: string | null; page?: number | null;
  sheet?: string | null; slide?: number | null; evidence_id?: string | null; url?: string | null; excerpt?: string | null;
};

export function citationHref(c: CitationRef): string | null {
  if (c.document_id) {
    const p = new URLSearchParams();
    if (c.page) p.set("page", String(c.page));
    if (c.sheet) p.set("sheet", c.sheet);
    if (c.slide) p.set("slide", String(c.slide));
    p.set("cite", c.id);
    return `/documents/${c.document_id}?${p.toString()}`;
  }
  return c.url ? safeHref(c.url) : null;
}

export function citationLocator(c: CitationRef): string {
  if (c.page) return `p. ${c.page}`;
  if (c.sheet) return `sheet ${c.sheet}`;
  if (c.slide) return `slide ${c.slide}`;
  return "";
}

export function CitationChip({ c, n }: { c: CitationRef; n: number | string }) {
  const href = citationHref(c);
  const label = `[${n}]`;
  const title = [c.document_title ?? c.url, citationLocator(c)].filter(Boolean).join(" · ");
  if (!href) return <sup className="mx-0.5 text-[11px] font-semibold text-muted" title={title}>{label}</sup>;
  const external = !href.startsWith("/");
  return (
    <a href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer nofollow" : undefined} title={title}
      className="mx-0.5 inline-flex items-center rounded bg-teal-50 px-1 align-super text-[11px] font-semibold text-teal-700 hover:bg-teal-100 focus-ring">
      {label}
    </a>
  );
}

export function CitationList({ citations }: { citations: CitationRef[] }) {
  if (!citations.length) return null;
  return (
    <ol className="mt-3 space-y-1.5 border-t border-line pt-3">
      {citations.map((c, i) => {
        const href = citationHref(c);
        const ext = href && !href.startsWith("/");
        return (
          <li key={c.id} className="flex gap-2 text-label">
            <span className="font-semibold text-teal-700">[{c.marker ?? i + 1}]</span>
            <span className="min-w-0">
              {href ? <a href={href} target={ext ? "_blank" : undefined} rel={ext ? "noopener noreferrer nofollow" : undefined} className="link">
                {c.document_title ?? c.url}{ext && <ExternalLink className="ml-0.5 inline h-3 w-3" aria-hidden />}
              </a> : <span className="text-ink-soft">{c.document_title ?? "Source"}</span>}
              {citationLocator(c) && <span className="text-muted"> · {citationLocator(c)}</span>}
              {c.excerpt && <span className="mt-0.5 line-clamp-2 block text-muted">“{c.excerpt}”</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function EvidenceItem({ e }: { e: EvidenceRef }) {
  const href = e.url ? safeHref(e.url) : null;
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-teal" aria-hidden />
        <span className="text-body font-medium text-ink">{e.title ?? e.source_name ?? "Evidence"}</span>
        <RecordFlags verification={e.verification_status} synthetic={e.synthetic} />
      </div>
      {e.excerpt && <p className="mt-2 text-body text-ink-soft">“{e.excerpt}”</p>}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-label text-muted">
        {e.observed_at && <span>Observed {dateTime(e.observed_at)}</span>}
        {e.source_name && <span>Source: {e.source_name}</span>}
        {href && (
          <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="link inline-flex items-center gap-1">
            Open original <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </div>
    </div>
  );
}

export function EvidenceList({ items, empty = "No evidence attached yet." }: { items: EvidenceRef[]; empty?: string }) {
  if (!items.length) return <p className="py-4 text-body text-muted">{empty}</p>;
  return <div className="space-y-2">{items.map((e) => <EvidenceItem key={e.id} e={e} />)}</div>;
}

/* ------------------------------------------------------------------ Jobs */
export type Job = {
  id: string; kind: string; status: string; progress?: number | null; message?: string | null; error?: string | null;
  attempts: number; max_attempts?: number; retryable?: boolean; created_at: string; started_at?: string | null; finished_at?: string | null;
  result?: any;
};

export function JobProgress({ jobId, onDone, label }: { jobId: string | null | undefined; onDone?: (j: Job) => void; label?: string }) {
  const q = useJob(jobId);
  const toast = useToast();
  const { slug } = useSession();
  const fired = useRef<string | null>(null);
  const j = q.data?.data as Job | undefined;
  useEffect(() => {
    if (j && ["succeeded", "failed", "cancelled"].includes(j.status) && fired.current !== j.id + j.status) {
      fired.current = j.id + j.status;
      onDone?.(j);
    }
  }, [j, onDone]);
  if (!jobId) return null;
  if (q.isLoading) return <Spinner label="Starting job" />;
  if (q.isError) return <ErrorState compact error={q.error} onRetry={() => q.refetch()} />;
  if (!j) return null;
  const terminal = ["succeeded", "failed", "cancelled"].includes(j.status);
  return (
    <div className="space-y-2 rounded-lg border border-line bg-canvas/50 p-3" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <span className="text-body font-medium text-ink">{label ?? titleCase(j.kind)}</span>
        <StatusBadge status={j.status} />
      </div>
      {!terminal && <ProgressBar value={j.progress ?? 0} label={label ?? j.kind} />}
      {j.message && <p className="text-label text-muted">{j.message}</p>}
      {j.error && <p className="text-label text-danger">{j.error}</p>}
      <div className="flex items-center justify-between text-label text-muted">
        <span>Attempt {j.attempts}{j.max_attempts ? ` of ${j.max_attempts}` : ""}</span>
        <span className="flex gap-2">
          {!terminal && (
            <Button size="sm" variant="ghost" onClick={async () => {
              try { await request(wsPath(slug, `/jobs/${j.id}/cancel`), { method: "POST" }); void q.refetch(); }
              catch (e) { toast.error("Couldn't cancel", (e as Error).message); }
            }}>Cancel</Button>
          )}
          {j.status === "failed" && j.retryable && (
            <Button size="sm" onClick={async () => {
              try { await request(wsPath(slug, `/jobs/${j.id}/retry`), { method: "POST" }); void q.refetch(); }
              catch (e) { toast.error("Couldn't retry", (e as Error).message); }
            }}>Retry</Button>
          )}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Collaboration */
export function BookmarkButton({ resourceType, resourceId, label }: { resourceType: string; resourceId: string; label?: string }) {
  const toast = useToast();
  const q = useWsQuery<{ id: string }[]>("/bookmarks", { resource_type: resourceType, resource_id: resourceId });
  const existing = q.data?.data?.[0];
  const add = useWsMutation<any>("POST", "/bookmarks", { onSuccess: () => toast.ok("Bookmarked") });
  const del = useWsMutation<{ id: string }>("DELETE", (b) => `/bookmarks/${b.id}`, { onSuccess: () => toast.ok("Bookmark removed") });
  const busy = add.isPending || del.isPending || q.isLoading;
  return (
    <Button size="sm" loading={busy} aria-pressed={!!existing}
      icon={existing ? <BookmarkCheck className="h-4 w-4 text-teal" /> : <Bookmark className="h-4 w-4" />}
      onClick={() => (existing ? del.mutate({ id: existing.id }) : add.mutate({ resource_type: resourceType, resource_id: resourceId, label }))}>
      {existing ? "Bookmarked" : "Bookmark"}
    </Button>
  );
}

type CommentT = { id: string; author_id: string; author_name: string; body: string; created_at: string };

export function CommentsPanel({ resourceType, resourceId, title = "Comments" }: { resourceType: string; resourceId: string; title?: string }) {
  const { can, me } = useSession();
  const toast = useToast();
  const q = useWsQuery<CommentT[]>("/comments", { resource_type: resourceType, resource_id: resourceId });
  const [body, setBody] = useState("");
  const add = useWsMutation<any>("POST", "/comments", { onSuccess: () => setBody("") });
  const del = useWsMutation<{ id: string }>("DELETE", (b) => `/comments/${b.id}`, { onSuccess: () => toast.ok("Comment deleted") });
  return (
    <Card>
      <CardHeader title={<span className="inline-flex items-center gap-2"><MessageSquare className="h-4 w-4 text-muted" />{title}</span>} />
      <div className="space-y-3 p-4">
        {q.isLoading ? <Spinner /> : q.isError ? <ErrorState compact error={q.error} onRetry={() => q.refetch()} />
          : (q.data?.data.length ?? 0) === 0 ? <p className="text-body text-muted">No comments yet.</p>
          : (
            <ul className="space-y-3">
              {q.data!.data.map((c) => (
                <li key={c.id} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-canvas text-[11px] font-semibold text-ink-soft">{initials(c.author_name)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-label text-muted"><span className="font-semibold text-ink">{c.author_name}</span> · {relTime(c.created_at)}</p>
                    <p className="whitespace-pre-wrap break-words text-body text-ink">{c.body}</p>
                  </div>
                  {c.author_id === me?.user.id && (
                    <button aria-label="Delete comment" className="self-start rounded p-1 text-muted hover:text-danger focus-ring" onClick={() => del.mutate({ id: c.id })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        {can("read") && (
          <form className="space-y-2" onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) add.mutate({ resource_type: resourceType, resource_id: resourceId, body: body.trim() });
          }}>
            <label htmlFor={`c-${resourceId}`} className="sr-only">Add a comment</label>
            <Textarea id={`c-${resourceId}`} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} placeholder="Add a comment…" className="min-h-[64px]" />
            {add.error && <p className="text-label text-danger">{add.error.message}</p>}
            <div className="flex justify-end"><Button type="submit" size="sm" variant="primary" loading={add.isPending} disabled={!body.trim()}>Comment</Button></div>
          </form>
        )}
      </div>
    </Card>
  );
}

export function CreateTaskButton({ resourceType, resourceId, defaultTitle }: { resourceType: string; resourceId: string; defaultTitle?: string }) {
  const { can } = useSession();
  const toast = useToast();
  const dlg = useDisclosure();
  const members = useMembers();
  const [f, setF] = useState({ title: defaultTitle ?? "", assignee_id: "", due_date: "" });
  const m = useWsMutation<any>("POST", "/tasks", { onSuccess: () => { toast.ok("Task created"); dlg.onClose(); } });
  if (!can("write")) return null;
  return (
    <>
      <Button size="sm" onClick={dlg.onOpen}>Create task</Button>
      <Dialog open={dlg.open} onClose={dlg.onClose} title="Create task"
        footer={<><Button onClick={dlg.onClose}>Cancel</Button>
          <Button variant="primary" loading={m.isPending} disabled={!f.title.trim()}
            onClick={() => m.mutate({ ...f, title: f.title.trim(), assignee_id: f.assignee_id || null, due_date: f.due_date || null, resource_type: resourceType, resource_id: resourceId })}>
            Create</Button></>}>
        <div className="space-y-3">
          {m.error && <Notice tone="danger">{m.error.message}</Notice>}
          <Field label="Title" htmlFor="t-title" required error={m.error?.fieldErrors?.title}><Input id="t-title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Assignee" htmlFor="t-assignee">
            <Select id="t-assignee" value={f.assignee_id} onChange={(e) => setF({ ...f, assignee_id: e.target.value })}>
              <option value="">Unassigned</option>
              {members.data?.data.map((u) => <option key={u.user_id} value={u.user_id}>{u.display_name || u.email}</option>)}
            </Select>
          </Field>
          <Field label="Due date" htmlFor="t-due"><Input id="t-due" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
        </div>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------------ Misc */
export function SourceLink({ url, children }: { url?: string | null; children?: ReactNode }) {
  const h = url ? safeHref(url) : null;
  if (!h) return <span className="text-muted">—</span>;
  let host = h;
  try { host = new URL(h).host; } catch { /* relative */ }
  return (
    <a href={h} target="_blank" rel="noopener noreferrer nofollow" className="link inline-flex items-center gap-1">
      {children ?? host}<ExternalLink className="h-3 w-3" aria-hidden />
    </a>
  );
}

export function DocLink({ id, title }: { id: string; title: string }) {
  return <Link href={`/documents/${id}`} className="link inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" aria-hidden />{title}</Link>;
}

export function DateCell({ start, end }: { start?: string | null; end?: string | null }) {
  return <span className="whitespace-nowrap tabular">{start && end && start !== end ? `${dateOnly(start)} – ${dateOnly(end)}` : dateOnly(start)}</span>;
}

export function NotReady({ title = "Insufficient evidence", children }: { title?: string; children?: ReactNode }) {
  return <EmptyState compact illustration="search" title={title} body={children} />;
}
