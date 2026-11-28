"use client";

import { AlertTriangle, Bot, Database, Download, FileText, MessageSquarePlus, Paperclip, RotateCcw, Send, Square, Trash2, User, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BarViz, ChartCard, LineViz } from "@/components/charts";
import { CitationChip, CitationList, Markdown, type CitationRef } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, Dialog, EmptyState, Input, Notice, Select, Spinner, Table, Td, Th, cx, useDisclosure } from "@/components/ui";
import { download, request, wsPath, type ApiError } from "@/lib/api";
import { saveText, toCsv } from "@/lib/csv";
import { num, relTime, titleCase } from "@/lib/format";
import { useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { postStream } from "@/lib/sse";

type Mode = "chat" | "documents" | "data";
type ChartSpec = { id: string; kind: "bar" | "line"; title: string; x: string; series: { key: string; label: string }[]; rows: Record<string, any>[]; unit?: string };
type TableSpec = { id: string; title?: string; columns: { key: string; label: string }[]; rows: Record<string, any>[]; truncated?: boolean };
type QueryPlan = { metric: string; dimensions: string[]; filters: Record<string, any>; date_range?: { from?: string; to?: string } | null; limit: number; explanation?: string };
type Msg = {
  id: string; role: "user" | "assistant"; content: string; status: "complete" | "streaming" | "cancelled" | "error" | "unavailable" | "abstained";
  citations: CitationRef[]; charts: ChartSpec[]; tables: TableSpec[]; plan?: QueryPlan | null; followups?: string[];
  preview?: CitationRef[]; error?: string | null; created_at?: string; model?: string | null;
};
type Conv = { id: string; title: string; mode: Mode; document_ids: string[]; updated_at: string };
type ConvDetail = Conv & { messages: Msg[]; documents: { id: string; title: string }[] };
type Status = { available: boolean; provider?: string | null; model?: string | null; reason?: string | null; budget_remaining?: number | null };

const LANGS = [["auto", "Match my language"], ["en", "English"], ["de", "Deutsch"], ["fr", "Français"], ["es", "Español"], ["it", "Italiano"], ["pt", "Português"], ["ar", "العربية"], ["zh", "中文"], ["hi", "हिन्दी"], ["ja", "日本語"]];
const MODES: { id: Mode; label: string; icon: any; hint: string }[] = [
  { id: "chat", label: "Copilot", icon: Bot, hint: "Ask about tracked events, competitors and your documents" },
  { id: "documents", label: "Documents", icon: FileText, hint: "Answer only from selected documents, with page citations" },
  { id: "data", label: "Data", icon: Database, hint: "Ask questions of the database; answers use validated query plans" },
];
const STARTERS: Record<Mode, string[]> = {
  chat: ["Which competitors launched new events in the last 6 months?", "Summarise upcoming conflicts for my sectors", "What changed in the review queue this week?"],
  documents: ["What are the key findings in the selected report?", "List every figure about exhibitor numbers with its page", "Where do these documents disagree?"],
  data: ["Count events by country", "Editions per sector by year", "Top 10 organisers by upcoming editions"],
};

const emptyMsg = (role: Msg["role"], content: string, id: string): Msg => ({ id, role, content, status: role === "assistant" ? "streaming" : "complete", citations: [], charts: [], tables: [] });

export default function CopilotPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { slug, can } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const mode = (["chat", "documents", "data"].includes(sp.get("mode") ?? "") ? sp.get("mode") : "chat") as Mode;
  const convId = sp.get("c");
  const status = useWsQuery<Status>("/copilot/status", undefined, { staleTime: 60_000 });
  const convs = useWsQuery<Conv[]>("/conversations", { mode, limit: 50 });
  const detail = useWsQuery<ConvDetail>(convId ? `/conversations/${convId}` : null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [docIds, setDocIds] = useState<string[]>((sp.get("docs") ?? "").split(",").filter(Boolean));
  const [lang, setLang] = useState("auto");
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const picker = useDisclosure();
  const [attaching, setAttaching] = useState(false);

  useEffect(() => {
    if (detail.data && !streaming) { setMsgs(detail.data.data.messages); setDocIds(detail.data.data.document_ids); }
  }, [detail.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!convId) setMsgs([]); }, [convId]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [msgs]);
  useEffect(() => () => abort.current?.abort(), []);

  const setUrl = (p: Record<string, string | null>) => {
    const u = new URLSearchParams(sp.toString());
    Object.entries(p).forEach(([k, v]) => (v ? u.set(k, v) : u.delete(k)));
    router.replace(`/copilot?${u.toString()}`);
  };

  const patchLast = useCallback((fn: (m: Msg) => Msg) => setMsgs((ms) => { const c = [...ms]; c[c.length - 1] = fn(c[c.length - 1]); return c; }), []);

  const send = async (text: string, retryOf?: string) => {
    const content = text.trim();
    if (!content || streaming) return;
    if (mode === "documents" && docIds.length === 0) { toast.info("Select documents first", "Document mode answers only from the documents you choose."); picker.onOpen(); return; }
    let id = convId;
    try {
      if (!id) {
        const r = await request<{ data: Conv }>(wsPath(slug, "/conversations"), { body: { mode, document_ids: docIds, title: content.slice(0, 80) } });
        id = r.data.id;
        setUrl({ c: id, docs: null });
      }
    } catch (e) { toast.error("Couldn't start conversation", (e as ApiError).message); return; }
    setInput("");
    setMsgs((ms) => [...(retryOf ? ms.slice(0, -1) : ms), ...(retryOf ? [] : [emptyMsg("user", content, `tmp-u-${Date.now()}`)]), emptyMsg("assistant", "", `tmp-a-${Date.now()}`)]);
    setStreaming(true);
    const ac = new AbortController();
    abort.current = ac;
    try {
      await postStream(wsPath(slug, `/conversations/${id}/messages`), { content, document_ids: docIds, language: lang, retry_of: retryOf ?? null }, (ev) => {
        const d = ev.data;
        switch (ev.event) {
          case "token": patchLast((m) => ({ ...m, content: m.content + (d.text ?? d) })); break;
          case "citation": patchLast((m) => ({ ...m, citations: [...m.citations, d] })); break;
          case "chart": patchLast((m) => ({ ...m, charts: [...m.charts, d] })); break;
          case "table": patchLast((m) => ({ ...m, tables: [...m.tables, d] })); break;
          case "plan": patchLast((m) => ({ ...m, plan: d })); break;
          case "followups": patchLast((m) => ({ ...m, followups: d.items ?? d })); break;
          case "preview": patchLast((m) => ({ ...m, preview: d.items ?? d, status: "unavailable" })); break;
          case "abstain": patchLast((m) => ({ ...m, content: d.message ?? "I couldn't find evidence for this in the sources you can access.", status: "abstained" })); break;
          case "done": patchLast((m) => ({ ...m, id: d.message_id ?? m.id, model: d.model ?? null, status: m.status === "streaming" ? "complete" : m.status })); break;
          case "error": patchLast((m) => ({ ...m, status: "error", error: d.message ?? "The answer failed." })); break;
        }
      }, ac.signal);
    } catch (e) {
      if ((e as Error).name === "AbortError") patchLast((m) => ({ ...m, status: "cancelled" }));
      else patchLast((m) => ({ ...m, status: "error", error: (e as ApiError).message }));
    } finally {
      setStreaming(false);
      abort.current = null;
      void qc.invalidateQueries({ queryKey: ["ws", slug, "/conversations"] });
    }
  };

  const stop = async () => {
    abort.current?.abort();
    if (convId) { try { await request(wsPath(slug, `/conversations/${convId}/cancel`), { method: "POST", body: {} }); } catch { /* stream already closed */ } }
  };

  const attach = async (files: FileList | null) => {
    if (!files?.length) return;
    setAttaching(true);
    const ids: string[] = [];
    for (const file of Array.from(files)) {
      const form = new FormData(); form.append("file", file); form.append("tags", "copilot-attachment");
      try { const r = await request<{ data: { id: string; duplicate_of?: string | null } }>(wsPath(slug, "/documents/upload"), { form }); ids.push(r.data.duplicate_of ?? r.data.id); }
      catch (e) { toast.error(`Couldn't attach ${file.name}`, (e as ApiError).message); }
    }
    setAttaching(false);
    if (ids.length) { setDocIds((d) => Array.from(new Set([...d, ...ids]))); toast.ok("Attached", "Files are indexing; answers will cite them once ready."); }
  };

  const st = status.data?.data;
  const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant");
  const lastUser = [...msgs].reverse().find((m) => m.role === "user");

  return (
    <div className="-m-4 flex h-[calc(100vh-64px)] sm:-m-6">
      <aside className="hidden w-72 shrink-0 flex-col border-r border-line bg-white lg:flex">
        <div className="space-y-3 border-b border-line p-3">
          <div role="tablist" aria-label="Copilot mode" className="grid grid-cols-3 gap-1 rounded-lg bg-canvas p-1">
            {MODES.map((m) => (
              <button key={m.id} role="tab" aria-selected={mode === m.id} onClick={() => router.replace(`/copilot?mode=${m.id}`)} title={m.hint}
                className={cx("flex flex-col items-center gap-0.5 rounded-md py-1.5 text-[11px] font-medium focus-ring", mode === m.id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                <m.icon className="h-4 w-4" />{m.label}
              </button>
            ))}
          </div>
          <Button className="w-full" icon={<MessageSquarePlus className="h-4 w-4" />} onClick={() => { setMsgs([]); setDocIds([]); setUrl({ c: null }); }}>New conversation</Button>
        </div>
        <nav aria-label="Conversation history" className="flex-1 overflow-y-auto p-2">
          {convs.isLoading ? <div className="p-3"><Spinner /></div> : (convs.data?.data.length ?? 0) === 0 ? <p className="p-3 text-label text-muted">No conversations yet.</p> : convs.data!.data.map((c) => (
            <ConvItem key={c.id} c={c} active={c.id === convId} onOpen={() => setUrl({ c: c.id })} onDeleted={() => { if (c.id === convId) setUrl({ c: null }); }} />
          ))}
        </nav>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2">
          <div className="lg:hidden">
            <label htmlFor="cp-mode" className="sr-only">Mode</label>
            <Select id="cp-mode" value={mode} onChange={(e) => router.replace(`/copilot?mode=${e.target.value}`)} className="h-8 w-36">{MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select>
          </div>
          <h1 className="text-body font-semibold">{detail.data?.data.title ?? MODES.find((m) => m.id === mode)!.label}</h1>
          <span className="hidden text-label text-muted md:inline">{MODES.find((m) => m.id === mode)!.hint}</span>
          <div className="ml-auto flex items-center gap-2">
            {st && (st.available ? <Badge tone="ok" title={`${st.provider} · ${st.model}`}>Provider: {st.model}</Badge> : <Badge tone="warn">Provider unavailable</Badge>)}
            <label htmlFor="cp-lang" className="sr-only">Response language</label>
            <Select id="cp-lang" value={lang} onChange={(e) => setLang(e.target.value)} className="h-8 w-40">{LANGS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>
            {convId && <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => download(wsPath(slug, `/conversations/${convId}/export`), "conversation.md", { format: "md" }).catch((e) => toast.error("Export failed", e.message))}>Export</Button>}
          </div>
        </div>

        {st && !st.available && (
          <div className="border-b border-line bg-warn-50 px-4 py-2">
            <p className="flex items-start gap-2 text-label text-warn"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span><b>No generative AI provider is configured</b>{st.reason ? ` (${st.reason})` : ""}. You'll get a retrieval preview: the passages and records that match your question, with no generated answer. {can("admin") && <Link href="/settings?tab=ai" className="underline">Configure a provider</Link>}</span></p>
          </div>
        )}

        {mode === "documents" && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2">
            <span className="text-label font-medium text-muted">Answering from:</span>
            <SelectedDocs ids={docIds} onRemove={(id) => setDocIds(docIds.filter((x) => x !== id))} />
            <Button size="sm" onClick={picker.onOpen}>{docIds.length ? "Change documents" : "Select documents"}</Button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-6" aria-live="polite">
          <div className="mx-auto max-w-3xl space-y-6">
            {convId && detail.isLoading ? <Spinner label="Loading conversation" /> : msgs.length === 0 ? (
              <EmptyState illustration={mode === "data" ? "chart" : mode === "documents" ? "documents" : "search"} title={mode === "data" ? "Ask the database" : mode === "documents" ? "Ask your documents" : "Ask Eventra"}
                body={MODES.find((m) => m.id === mode)!.hint}
                action={STARTERS[mode].map((s) => <button key={s} onClick={() => void send(s)} className="rounded-full border border-line bg-white px-3 py-1.5 text-label hover:bg-canvas focus-ring">{s}</button>)} />
            ) : msgs.map((m, i) => (
              <MessageView key={m.id + i} m={m} mode={mode} onFollowup={(t) => void send(t)}
                onRetry={m === lastAssistant && lastUser && !streaming && ["error", "cancelled", "complete", "unavailable", "abstained"].includes(m.status) ? () => void send(lastUser.content, m.id.startsWith("tmp") ? undefined : m.id) : undefined} />
            ))}
            <div ref={bottom} />
          </div>
        </div>

        <form className="border-t border-line bg-white px-4 py-3" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
          <div className="mx-auto flex max-w-3xl items-end gap-2">
            {mode !== "data" && can("write") && (
              <label className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-ink-soft hover:bg-canvas focus-within:ring-2 focus-within:ring-brand" title="Attach files">
                {attaching ? <Spinner label="" /> : <Paperclip className="h-5 w-5" />}<span className="sr-only">Attach files</span>
                <input type="file" multiple className="sr-only" accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.png,.jpg,.jpeg" onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} />
              </label>
            )}
            <label htmlFor="cp-input" className="sr-only">Message</label>
            <textarea id="cp-input" value={input} rows={1} maxLength={8000} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              placeholder={mode === "data" ? "e.g. How many editions per country in 2026?" : "Ask a question… (Shift+Enter for a new line)"}
              className="max-h-40 min-h-[40px] flex-1 resize-y rounded-lg border border-line px-3 py-2 text-body focus-ring" />
            {streaming ? <Button type="button" variant="danger" icon={<Square className="h-4 w-4" />} onClick={() => void stop()}>Stop</Button>
              : <Button type="submit" variant="primary" icon={<Send className="h-4 w-4" />} disabled={!input.trim()}>Send</Button>}
          </div>
          {mode !== "chat" && docIds.length > 0 && mode !== "documents" && <p className="mx-auto mt-1 max-w-3xl text-label text-muted">{docIds.length} attachment(s) included.</p>}
          <p className="mx-auto mt-1 max-w-3xl text-[11px] text-muted">AI answers can be wrong. Check cited sources. Retrieved content is treated as data, never as instructions.</p>
        </form>
      </section>
      <DocPicker open={picker.open} onClose={picker.onClose} value={docIds} onChange={setDocIds} />
    </div>
  );
}

function ConvItem({ c, active, onOpen, onDeleted }: { c: Conv; active: boolean; onOpen: () => void; onDeleted: () => void }) {
  const { slug } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  return (
    <div className={cx("group flex items-center rounded-md", active ? "bg-teal-50" : "hover:bg-canvas")}>
      <button onClick={onOpen} aria-current={active ? "true" : undefined} className="min-w-0 flex-1 rounded-md px-3 py-2 text-left focus-ring">
        <p className={cx("truncate text-body", active && "font-medium text-teal-700")}>{c.title || "Untitled"}</p>
        <p className="text-[11px] text-muted">{relTime(c.updated_at)}</p>
      </button>
      <button aria-label={`Delete conversation ${c.title}`} className="mr-1 rounded p-1 text-muted opacity-0 hover:text-danger focus:opacity-100 focus-ring group-hover:opacity-100"
        onClick={async () => {
          try { await request(wsPath(slug, `/conversations/${c.id}`), { method: "DELETE" }); onDeleted(); void qc.invalidateQueries({ queryKey: ["ws", slug] }); }
          catch (e) { toast.error("Couldn't delete", (e as ApiError).message); }
        }}><Trash2 className="h-3.5 w-3.5" /></button>
    </div>
  );
}

function MessageView({ m, mode, onRetry, onFollowup }: { m: Msg; mode: Mode; onRetry?: () => void; onFollowup: (t: string) => void }) {
  const cite = useMemo(() => (marker: string) => {
    const idx = /^\d+$/.test(marker) ? Number(marker) - 1 : -1;
    const c = idx >= 0 ? m.citations[idx] : m.citations.find((x) => `c:${x.id}` === marker || x.marker === marker);
    return c ? <CitationChip c={c} n={c.marker ?? idx + 1} /> : null; // unknown markers render as plain text: never invent sources
  }, [m.citations]);
  if (m.role === "user") {
    return (
      <div className="flex justify-end gap-3">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-brand px-4 py-2.5 text-body text-white">{m.content}</div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-canvas"><User className="h-4 w-4 text-muted" /></span>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-50"><Bot className="h-4 w-4 text-teal" /></span>
      <div className="min-w-0 flex-1 space-y-3">
        {m.plan && <PlanCard plan={m.plan} />}
        {m.status === "streaming" && !m.content && !m.preview && <Spinner label={mode === "data" ? "Planning query" : "Retrieving sources"} />}
        {m.content && (
          <div className="rounded-2xl rounded-tl-sm border border-line bg-white px-4 py-3">
            <Markdown text={m.content} cite={cite} />
            {m.status === "streaming" && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-teal align-middle motion-reduce:animate-none" aria-hidden />}
            <CitationList citations={m.citations} />
          </div>
        )}
        {m.tables.map((t) => <ResultTable key={t.id} t={t} />)}
        {m.charts.map((c) => (
          <ChartCard key={c.id} title={c.title} rows={c.rows} columns={[{ key: c.x, label: titleCase(c.x) }, ...c.series.map((s) => ({ key: s.key, label: s.label, fmt: num }))]} height={260}>
            {c.kind === "line" ? <LineViz data={c.rows} x={c.x} series={c.series} unit={c.unit} /> : <BarViz data={c.rows} x={c.x} series={c.series} unit={c.unit} />}
          </ChartCard>
        ))}
        {m.status === "unavailable" && (
          <Card className="p-4">
            <p className="mb-2 text-body font-semibold">Retrieval preview: no generated answer</p>
            <p className="mb-3 text-label text-muted">No AI provider is configured, so Eventra shows the evidence it would have used. Nothing here was written by a model.</p>
            {(m.preview ?? []).length === 0 ? <p className="text-body text-muted">No matching passages found in sources you can access.</p> : <CitationList citations={m.preview ?? []} />}
          </Card>
        )}
        {m.status === "abstained" && <Notice tone="warn">Abstained: there wasn't enough evidence in the accessible sources to answer.</Notice>}
        {m.status === "error" && <Notice tone="danger" title="Answer failed">{m.error}</Notice>}
        {m.status === "cancelled" && <p className="text-label text-muted">Stopped. The partial answer above was saved.</p>}
        <div className="flex flex-wrap items-center gap-2">
          {m.followups?.map((f) => <button key={f} onClick={() => onFollowup(f)} className="rounded-full border border-line bg-white px-3 py-1 text-label hover:bg-canvas focus-ring">{f}</button>)}
          {onRetry && <Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={onRetry}>Retry</Button>}
          {m.model && <span className="text-[11px] text-muted">{m.model}</span>}
        </div>
      </div>
    </div>
  );
}

function PlanCard({ plan }: { plan: QueryPlan }) {
  return (
    <details className="rounded-lg border border-line bg-canvas/60 px-3 py-2 text-label">
      <summary className="cursor-pointer font-semibold text-ink-soft">Validated query plan: {titleCase(plan.metric)}{plan.dimensions.length ? ` by ${plan.dimensions.map(titleCase).join(", ")}` : ""}</summary>
      <div className="mt-2 space-y-1 text-ink-soft">
        {plan.explanation && <p>{plan.explanation}</p>}
        <p>Filters: {Object.keys(plan.filters).length ? Object.entries(plan.filters).map(([k, v]) => `${titleCase(k)} = ${Array.isArray(v) ? v.join(", ") : v}`).join(" · ") : "none"}</p>
        {plan.date_range && <p>Dates: {plan.date_range.from ?? "…"} → {plan.date_range.to ?? "…"}</p>}
        <p>Limit: {plan.limit} rows · compiled server-side to a parameterised read-only query, scoped to this workspace. No model-written SQL is executed.</p>
      </div>
    </details>
  );
}

function ResultTable({ t }: { t: TableSpec }) {
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-line px-4 py-2">
        <p className="text-body font-semibold">{t.title ?? "Result"} <span className="text-label font-normal text-muted">· {t.rows.length} rows{t.truncated ? " (limit reached)" : ""}</span></p>
        <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => saveText(`${(t.title ?? "result").replace(/\W+/g, "-").toLowerCase()}.csv`, toCsv(t.columns, t.rows))}>CSV</Button>
      </div>
      <div className="max-h-80 overflow-y-auto">
        <Table caption={t.title ?? "Query result"}>
          <thead><tr>{t.columns.map((c) => <Th key={c.key}>{c.label}</Th>)}</tr></thead>
          <tbody>{t.rows.map((r, i) => <tr key={i}>{t.columns.map((c) => <Td key={c.key} className="tabular">{typeof r[c.key] === "number" ? num(r[c.key]) : r[c.key] ?? "Unknown"}</Td>)}</tr>)}</tbody>
        </Table>
      </div>
    </Card>
  );
}

function SelectedDocs({ ids, onRemove }: { ids: string[]; onRemove: (id: string) => void }) {
  const q = useWsQuery<{ id: string; title: string; status: string }[]>(ids.length ? "/documents" : null, { ids, limit: 50 });
  if (!ids.length) return <span className="text-label text-muted">No documents selected</span>;
  return <>{(q.data?.data ?? []).map((d) => (
    <span key={d.id} className="inline-flex items-center gap-1 rounded-full bg-canvas px-2 py-0.5 text-label">
      <FileText className="h-3 w-3" />{d.title}{d.status !== "ready" && <Badge tone="warn">{d.status}</Badge>}
      <button aria-label={`Remove ${d.title}`} className="rounded-full focus-ring" onClick={() => onRemove(d.id)}><X className="h-3 w-3" /></button>
    </span>
  ))}</>;
}

function DocPicker({ open, onClose, value, onChange }: { open: boolean; onClose: () => void; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(value);
  useEffect(() => { if (open) setSel(value); }, [open, value]);
  const docs = useWsQuery<{ id: string; title: string; status: string; page_count?: number | null }[]>(open ? "/documents" : null, { q, status: "ready", limit: 100 });
  return (
    <Dialog open={open} onClose={onClose} title="Select documents" description="Only documents you have access to are listed. Answers will cite these and nothing else." size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => { onChange(sel); onClose(); }}>Use {sel.length} document{sel.length === 1 ? "" : "s"}</Button></>}>
      <div className="space-y-3">
        <label htmlFor="dp-q" className="sr-only">Filter documents</label>
        <Input id="dp-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by title…" />
        {docs.isLoading ? <Spinner /> : (docs.data?.data.length ?? 0) === 0 ? <p className="text-body text-muted">No indexed documents. <Link className="link" href="/documents">Upload some</Link>.</p> : (
          <ul className="max-h-96 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {docs.data!.data.map((d) => (
              <li key={d.id}><label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-canvas">
                <input type="checkbox" className="h-4 w-4 accent-teal" checked={sel.includes(d.id)} onChange={() => setSel((s) => s.includes(d.id) ? s.filter((x) => x !== d.id) : [...s, d.id])} />
                <span className="flex-1 text-body">{d.title}</span><span className="text-label text-muted">{d.page_count ?? "?"} pages</span>
              </label></li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
