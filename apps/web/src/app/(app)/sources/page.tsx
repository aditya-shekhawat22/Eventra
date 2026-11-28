"use client";

import { Play, Plus, Power, ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Freshness, JobProgress, SourceLink } from "@/components/domain";
import { useToast } from "@/components/toast";
import {
  Badge, Button, Card, ConfirmDialog, Dialog, Drawer, EmptyState, Field, FilterBar, Input, KeyValue, Notice, PageHeader, QueryState, Select,
  Spinner, StatusBadge, Table, Td, Textarea, Th, useDisclosure,
} from "@/components/ui";
import { request, wsPath, type ApiError } from "@/lib/api";
import { dateTime, num, relTime, titleCase } from "@/lib/format";
import { useDebounced, useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type Run = { id: string; status: string; started_at?: string | null; finished_at?: string | null; items_seen?: number; items_new?: number; items_duplicate?: number; changes?: number; error?: string | null };
type Source = {
  id: string; name: string; url: string; type: "csv" | "rss" | "json" | "website" | "file"; permission_basis: string; permission_status: "approved" | "pending" | "denied";
  enabled: boolean; interval_minutes: number; rate_limit_per_min: number; allowed_host: string; last_run?: Run | null; freshness_at?: string | null; next_run_at?: string | null;
  notes?: string | null;
};

const INTERVALS: [number, string][] = [[60, "Hourly"], [360, "Every 6 hours"], [1440, "Daily"], [10080, "Weekly"], [0, "Manual only"]];
const BASES = [["public_terms_allow", "Public site, terms allow monitoring"], ["licensed_feed", "Licensed data feed"], ["owned_data", "Our own data"], ["written_permission", "Written permission from owner"], ["public_feed", "Public RSS/JSON feed"]];

export default function SourcesPage() {
  const { can } = useSession();
  const [f, setF, reset] = useUrlFilters({ type: "", enabled: "", status: "" });
  const q = useWsQuery<Source[]>("/sources", f);
  const [edit, setEdit] = useState<Source | "new" | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Automated data collection" subtitle="Registered sources with a recorded permission basis. Disabled sources never fetch."
        crumbs={[{ label: "Monitoring" }, { label: "Data sources" }]}
        actions={<>
          <Link href="/jobs" className="inline-flex h-9 items-center rounded-lg border border-line bg-white px-4 text-body font-medium hover:bg-canvas focus-ring">Jobs</Link>
          {can("import") && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit("new")}>Add source</Button>}
        </>} />
      <Notice tone="blue" title="Collection policy">Only allowlisted hosts are fetched, at the configured rate limit, honouring robots.txt and site terms. No login walls are bypassed. Private and reserved IP addresses and unsafe redirects are blocked. Raw responses are stored as immutable evidence and deduplicated by content hash.</Notice>
      <div className="h-4" />
      <FilterBar onReset={reset}>
        <Field label="Type" htmlFor="src-type"><Select id="src-type" value={f.type} onChange={(e) => setF({ type: e.target.value })}><option value="">Any</option>{["csv", "rss", "json", "website", "file"].map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}</Select></Field>
        <Field label="Enabled" htmlFor="src-en"><Select id="src-en" value={f.enabled} onChange={(e) => setF({ enabled: e.target.value })}><option value="">Any</option><option value="true">Enabled</option><option value="false">Disabled</option></Select></Field>
        <Field label="Last run" htmlFor="src-st"><Select id="src-st" value={f.status} onChange={(e) => setF({ status: e.target.value })}><option value="">Any</option><option value="succeeded">Succeeded</option><option value="failed">Failed</option><option value="running">Running</option></Select></Field>
      </FilterBar>
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0}
          empty={<EmptyState illustration="documents" title="No sources registered" body="Add a CSV, RSS or JSON feed, or a permitted website to monitor." action={can("import") ? <Button variant="primary" onClick={() => setEdit("new")}>Add source</Button> : undefined} />}>
          {(d) => (
            <Table caption="Sources">
              <thead><tr><Th>Source</Th><Th>Method</Th><Th>Permission</Th><Th>Interval</Th><Th>Last run</Th><Th>Freshness</Th><Th>Enabled</Th></tr></thead>
              <tbody>{d.data.map((s) => (
                <tr key={s.id} className="cursor-pointer hover:bg-canvas/60" onClick={() => setOpen(s.id)}>
                  <Td><button className="font-medium hover:underline focus-ring rounded text-left" onClick={(e) => { e.stopPropagation(); setOpen(s.id); }}>{s.name}</button><p className="max-w-xs truncate text-label text-muted">{s.url}</p></Td>
                  <Td><Badge>{s.type.toUpperCase()}</Badge></Td>
                  <Td><PermissionBadge s={s} /></Td>
                  <Td>{INTERVALS.find(([m]) => m === s.interval_minutes)?.[1] ?? `${s.interval_minutes} min`}</Td>
                  <Td>{s.last_run ? <span className="flex flex-col gap-0.5"><StatusBadge status={s.last_run.status} /><span className="text-label text-muted">{relTime(s.last_run.started_at)}</span></span> : <span className="text-label text-muted">Never</span>}</Td>
                  <Td><Freshness at={s.freshness_at} staleAfterDays={Math.max(1, (s.interval_minutes || 10080) / 1440 * 2)} /></Td>
                  <Td>{s.enabled ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}</Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </QueryState>
      </Card>
      <SourceDrawer id={open} onClose={() => setOpen(null)} onEdit={(s) => { setOpen(null); setEdit(s); }} />
      <SourceForm value={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function PermissionBadge({ s }: { s: Source }) {
  const label = BASES.find(([k]) => k === s.permission_basis)?.[1] ?? titleCase(s.permission_basis);
  if (s.permission_status === "approved") return <Badge tone="ok" title={label}><ShieldCheck className="h-3 w-3" />Approved</Badge>;
  if (s.permission_status === "denied") return <Badge tone="danger" title={label}><ShieldAlert className="h-3 w-3" />Denied</Badge>;
  return <Badge tone="warn" title={label}>Pending</Badge>;
}

function SourceDrawer({ id, onClose, onEdit }: { id: string | null; onClose: () => void; onEdit: (s: Source) => void }) {
  const { can, slug } = useSession();
  const toast = useToast();
  const q = useWsQuery<Source>(id ? `/sources/${id}` : null);
  const runs = useWsQuery<Run[]>(id ? `/sources/${id}/runs` : null, { limit: 20 });
  const [job, setJob] = useState<string | null>(null);
  const disable = useDisclosure();
  useEffect(() => setJob(null), [id]);
  const toggle = useWsMutation<{ enabled: boolean }>("PATCH", `/sources/${id}`, { onSuccess: (_, b) => { toast.ok(b.enabled ? "Source enabled" : "Source disabled"); disable.onClose(); } });
  const approve = useWsMutation<{ permission_status: string }>("PATCH", `/sources/${id}`, { onSuccess: () => toast.ok("Permission updated") });
  const s = q.data?.data;
  const runNow = async () => {
    try { const r = await request<{ data: { job_id: string } }>(wsPath(slug, `/sources/${id}/run`), { method: "POST", body: {} }); setJob(r.data.job_id); }
    catch (e) { toast.error("Couldn't start run", (e as ApiError).message); }
  };
  return (
    <Drawer open={!!id} onClose={onClose} title={s?.name ?? "Source"} width="max-w-2xl"
      footer={s && can("import") && <>
        <Button onClick={() => onEdit(s)}>Edit</Button>
        {s.enabled ? <Button icon={<Power className="h-4 w-4" />} onClick={disable.onOpen}>Disable</Button> : <Button icon={<Power className="h-4 w-4" />} loading={toggle.isPending} onClick={() => toggle.mutate({ enabled: true })}>Enable</Button>}
        <Button variant="primary" icon={<Play className="h-4 w-4" />} disabled={!s.enabled || s.permission_status !== "approved"}
          title={!s.enabled ? "Source is disabled" : s.permission_status !== "approved" ? "Permission must be approved first" : undefined} onClick={runNow}>Run now</Button>
      </>}>
      {q.isLoading ? <Spinner /> : q.isError ? <Notice tone="danger">{q.error.message}</Notice> : s && (
        <div className="space-y-5">
          <KeyValue items={[
            { k: "URL", v: <SourceLink url={s.url}>{s.url}</SourceLink> }, { k: "Allowed host", v: <code>{s.allowed_host}</code> },
            { k: "Method", v: s.type.toUpperCase() }, { k: "Permission basis", v: BASES.find(([k]) => k === s.permission_basis)?.[1] ?? s.permission_basis },
            { k: "Permission", v: <PermissionBadge s={s} /> }, { k: "Rate limit", v: `${s.rate_limit_per_min} req/min` },
            { k: "Next run", v: s.enabled && s.next_run_at ? dateTime(s.next_run_at) : "Not scheduled" }, { k: "Notes", v: s.notes || "—" },
          ]} />
          {can("approve") && s.permission_status !== "approved" && (
            <Notice tone="warn" title="Permission not approved">This source won't fetch until a manager confirms the permission basis.
              <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" loading={approve.isPending} onClick={() => approve.mutate({ permission_status: "approved" })}>Approve permission</Button>
                <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate({ permission_status: "denied" })}>Deny</Button></div></Notice>
          )}
          {job && <JobProgress jobId={job} label="Source run" onDone={() => { void runs.refetch(); void q.refetch(); }} />}
          <div>
            <h3 className="mb-2 text-body font-semibold">Run history</h3>
            <QueryState q={runs} isEmpty={(d) => d.data.length === 0} empty={<p className="text-body text-muted">No runs yet.</p>}>
              {(d) => (
                <Table caption="Run history">
                  <thead><tr><Th>Started</Th><Th>Status</Th><Th className="text-right">Seen</Th><Th className="text-right">New</Th><Th className="text-right">Duplicates</Th><Th className="text-right">Changes</Th></tr></thead>
                  <tbody>{d.data.map((r) => (
                    <tr key={r.id}><Td className="whitespace-nowrap">{dateTime(r.started_at)}</Td><Td><StatusBadge status={r.status} />{r.error && <p className="max-w-[220px] text-label text-danger">{r.error}</p>}</Td>
                      <Td className="text-right tabular">{num(r.items_seen)}</Td><Td className="text-right tabular">{num(r.items_new)}</Td><Td className="text-right tabular">{num(r.items_duplicate)}</Td><Td className="text-right tabular">{num(r.changes)}</Td></tr>
                  ))}</tbody>
                </Table>
              )}
            </QueryState>
          </div>
        </div>
      )}
      <ConfirmDialog open={disable.open} onClose={disable.onClose} onConfirm={() => toggle.mutate({ enabled: false })} loading={toggle.isPending}
        title="Disable source?" confirmLabel="Disable" body="Scheduled and manual runs stop immediately. Evidence already collected is kept." />
    </Drawer>
  );
}

function SourceForm({ value, onClose }: { value: Source | "new" | null; onClose: () => void }) {
  const { slug } = useSession();
  const toast = useToast();
  const isNew = value === "new";
  const blank = { name: "", url: "", type: "rss", permission_basis: "public_feed", interval_minutes: 1440, rate_limit_per_min: 6, notes: "" };
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (value === "new") setF(blank);
    else if (value) setF({ name: value.name, url: value.url, type: value.type, permission_basis: value.permission_basis, interval_minutes: value.interval_minutes, rate_limit_per_min: value.rate_limit_per_min, notes: value.notes ?? "" });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const durl = useDebounced(f.url, 500);
  const [check, setCheck] = useState<{ ok: boolean; host?: string; reason?: string; robots_allowed?: boolean | null } | null>(null);
  useEffect(() => {
    setCheck(null);
    if (!value || !/^https?:\/\//.test(durl)) return;
    const ac = new AbortController();
    request<{ data: any }>(wsPath(slug, "/sources/validate-url"), { method: "POST", body: { url: durl }, signal: ac.signal }).then((r) => setCheck(r.data)).catch(() => { /* surfaced on save */ });
    return () => ac.abort();
  }, [durl, slug, value]);
  const m = useWsMutation<any>(isNew ? "POST" : "PATCH", isNew ? "/sources" : `/sources/${(value as Source | null)?.id}`, {
    onSuccess: () => { toast.ok(isNew ? "Source added" : "Source saved", isNew ? "A manager must approve the permission basis before it fetches." : undefined); onClose(); },
  });
  const fe = m.error?.fieldErrors ?? {};
  const urlValid = /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(f.url);
  return (
    <Dialog open={!!value} onClose={onClose} title={isNew ? "Add source" : "Edit source"} size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} disabled={!f.name.trim() || !urlValid || check?.ok === false} onClick={() => m.mutate(f)}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && !Object.keys(fe).length && <div className="sm:col-span-2"><Notice tone="danger">{m.error.message}</Notice></div>}
        <Field label="Name" htmlFor="sf-name" required error={fe.name}><Input id="sf-name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Method" htmlFor="sf-type"><Select id="sf-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          <option value="rss">RSS / Atom feed</option><option value="json">JSON API</option><option value="csv">CSV URL</option><option value="website">Website page monitor</option><option value="file">Local fixture file</option></Select></Field>
        <div className="sm:col-span-2">
          <Field label="URL" htmlFor="sf-url" required error={fe.url ?? (f.url && !urlValid ? "Enter a full http(s) URL" : check?.ok === false ? check.reason : undefined)}
            hint={check?.ok ? `Host ${check.host} will be allowlisted${check.robots_allowed === false ? " — robots.txt disallows this path" : ""}` : "Private, loopback and link-local addresses are rejected"}>
            <Input id="sf-url" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" invalid={check?.ok === false} />
          </Field>
          {check?.robots_allowed === false && <div className="mt-2"><Notice tone="warn">robots.txt disallows this path. The source will be saved but runs will be skipped.</Notice></div>}
        </div>
        <Field label="Permission basis" htmlFor="sf-perm" required><Select id="sf-perm" value={f.permission_basis} onChange={(e) => setF({ ...f, permission_basis: e.target.value })}>
          {BASES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></Field>
        <Field label="Interval" htmlFor="sf-int"><Select id="sf-int" value={String(f.interval_minutes)} onChange={(e) => setF({ ...f, interval_minutes: Number(e.target.value) })}>
          {INTERVALS.map(([m, n]) => <option key={m} value={m}>{n}</option>)}</Select></Field>
        <Field label="Rate limit (requests/min)" htmlFor="sf-rate" error={fe.rate_limit_per_min} hint="1–60"><Input id="sf-rate" type="number" min={1} max={60} value={f.rate_limit_per_min} onChange={(e) => setF({ ...f, rate_limit_per_min: Number(e.target.value) })} /></Field>
        <div className="sm:col-span-2"><Field label="Notes (terms reference, contact)" htmlFor="sf-notes"><Textarea id="sf-notes" value={f.notes} maxLength={2000} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      </div>
    </Dialog>
  );
}
