"use client";

import { CheckCheck, Eye, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DateCell, EvidenceList, useOrganiserOptions, useSectors, type EvidenceRef } from "@/components/domain";
import { ComingSoonInline } from "@/components/coming-soon";
import { useToast } from "@/components/toast";
import { useFeature } from "@/lib/features";
import {
  Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, Dialog, Drawer, EmptyState, Field, FilterBar, Input, KeyValue, Notice, PageHeader,
  Pager, QueryState, Select, Spinner, StatusBadge, Tabs, Toggle, cx, useCursorPager,
} from "@/components/ui";
import { request, wsPath } from "@/lib/api";
import { COUNTRY_OPTIONS, countryName } from "@/lib/countries";
import { dateTime, relTime, titleCase } from "@/lib/format";
import { useDebounced, useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { useQueryClient } from "@tanstack/react-query";

type AlertT = {
  id: string; title: string; body?: string | null; severity: string; type: string; created_at: string; read_at?: string | null; dismissed_at?: string | null;
  watchlist?: { id: string; name: string } | null;
  change?: { id: string; entity_type: string; summary: string; before?: any; after?: any; href?: string | null } | null;
  evidence?: EvidenceRef[];
};
type Criteria = { sectors: string[]; countries: string[]; organisers: string[]; keywords: string[]; change_types: string[]; min_severity: string };
type Watchlist = { id: string; name: string; shared: boolean; owner_id: string; owner_name: string; filters_json: Criteria; match_count?: number; created_at: string };

const CHANGE_TYPES = ["date_change", "venue_change", "new_edition", "cancellation", "new_claim", "metric_change", "conflict"];
type Tab = "unread" | "read" | "dismissed" | "watchlists" | "digest";

export default function AlertsPage() {
  const [f, setF] = useUrlFilters({ tab: "unread", severity: "", type: "", focus: "" });
  const tab = (f.tab || "unread") as Tab;
  const summary = useWsQuery<{ unread: number; read: number; dismissed: number; watchlists: number }>("/alerts/summary");
  const s = summary.data?.data;
  const full = useFeature("alerts.full");
  return (
    <>
      <PageHeader title="Alerts & watchlists" subtitle="In-app notifications for material changes that match your watchlists." crumbs={[{ label: "Monitoring" }, { label: "Alerts" }]} />
      <Tabs<Tab> className="mb-4" value={tab} onChange={(t) => setF({ tab: t })} tabs={[
        { id: "unread", label: "Unread", count: s?.unread }, { id: "read", label: full ? "Read" : "All", count: s?.read },
        ...(full ? [{ id: "dismissed" as Tab, label: "Dismissed", count: s?.dismissed }] : []),
        { id: "watchlists", label: "Watchlists", count: s?.watchlists }, { id: "digest", label: "Weekly digest" },
      ]} />
      {(tab === "unread" || tab === "read" || tab === "dismissed") && <AlertList legacy={!full} state={tab} severity={f.severity} type={f.type} setF={setF} focus={f.focus} />}
      {tab === "watchlists" && (full ? <Watchlists /> : <ComingSoonInline label="Personal and shared watchlists with matching-event preview" />)}
      {tab === "digest" && (full ? <Digest /> : <ComingSoonInline label="Weekly digest and delivery preferences" />)}
    </>
  );
}

function AlertList({ state, severity, type, setF, focus, legacy }: { state: string; severity: string; type: string; setF: (p: any) => void; focus: string; legacy: boolean }) {
  const toast = useToast();
  const { slug } = useSession();
  const qc = useQueryClient();
  const pager = useCursorPager();
  useEffect(() => pager.reset(), [state, severity, type]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useWsQuery<AlertT[]>("/alerts", legacy ? { state: state === "unread" ? "unread" : "all", cursor: pager.cursor, limit: 25 } : { state, severity, type, cursor: pager.cursor, limit: 25 });
  const [legacyOpen, setLegacyOpen] = useState<AlertT | null>(null);
  const markReadLegacy = async (ids: string[]) => {
    for (const id of ids) await request(wsPath(slug, `/alerts/${id}/read`), { method: "POST", body: {} });
    void qc.invalidateQueries({ queryKey: ["ws", slug] });
  };
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => setSel([]), [state, severity, type, pager.cursor]);
  const [open, setOpen] = useState<string | null>(focus || null);
  const bulk = useWsMutation<{ ids: string[]; action: string }>("POST", "/alerts/bulk", { onSuccess: (_, b) => { toast.ok(`${b.ids.length} alert(s) ${b.action === "read" ? "marked read" : b.action === "unread" ? "marked unread" : "dismissed"}`); setSel([]); } });
  const rows = q.data?.data ?? [];
  const all = rows.length > 0 && rows.every((r) => sel.includes(r.id));

  const openAlert = async (a: AlertT) => {
    if (legacy) {
      setLegacyOpen(a);
      if (!a.read_at) { try { await markReadLegacy([a.id]); } catch { /* non-fatal */ } }
      return;
    }
    setOpen(a.id);
    if (!a.read_at && state === "unread") {
      try { await request(wsPath(slug, `/alerts/${a.id}`), { method: "PATCH", body: { read: true } }); void qc.invalidateQueries({ queryKey: ["ws", slug] }); } catch { /* non-fatal */ }
    }
  };

  return (
    <>
      {legacy ? <div className="mb-4"><ComingSoonInline label="Severity and type filters, dismiss, and evidence details" /></div> : <FilterBar onReset={() => setF({ severity: "", type: "" })}>
        <Field label="Severity" htmlFor="al-sev"><Select id="al-sev" value={severity} onChange={(e) => setF({ severity: e.target.value })}>
          <option value="">Any</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
        <Field label="Type" htmlFor="al-type"><Select id="al-type" value={type} onChange={(e) => setF({ type: e.target.value })}>
          <option value="">Any</option>{CHANGE_TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
      </FilterBar>}
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2">
          <Checkbox label={<span className="text-label">Select all on page</span>} checked={all} onChange={() => setSel(all ? [] : rows.map((r) => r.id))} disabled={!rows.length} />
          {sel.length > 0 && <>
            <span className="text-label text-muted">{sel.length} selected</span>
            {legacy && <Button size="sm" icon={<CheckCheck className="h-4 w-4" />} onClick={async () => {
              try { await markReadLegacy(sel); toast.ok(`${sel.length} alert(s) marked read`); setSel([]); } catch (e) { toast.error("Couldn't mark read", (e as Error).message); }
            }}>Mark read</Button>}
            {!legacy && state !== "read" && <Button size="sm" icon={<CheckCheck className="h-4 w-4" />} loading={bulk.isPending} onClick={() => bulk.mutate({ ids: sel, action: "read" })}>Mark read</Button>}
            {!legacy && state === "read" && <Button size="sm" loading={bulk.isPending} onClick={() => bulk.mutate({ ids: sel, action: "unread" })}>Mark unread</Button>}
            {!legacy && state !== "dismissed" && <Button size="sm" icon={<X className="h-4 w-4" />} loading={bulk.isPending} onClick={() => bulk.mutate({ ids: sel, action: "dismiss" })}>Dismiss</Button>}
          </>}
        </div>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0}
          empty={<EmptyState title={state === "unread" ? "You're all caught up" : `No ${state} alerts`} body="Alerts are created when a material change matches one of your watchlists."
            action={<button className="link" onClick={() => setF({ tab: "watchlists" })}>Manage watchlists</button>} />}>
          {(d) => (<>
            <ul className="divide-y divide-line">
              {d.data.map((a) => (
                <li key={a.id} className={cx("flex items-start gap-3 px-4 py-3 hover:bg-canvas/50", !a.read_at && state === "unread" && "bg-brand-50/30")}>
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-teal focus-ring" aria-label={`Select ${a.title}`} checked={sel.includes(a.id)}
                    onChange={() => setSel((s) => s.includes(a.id) ? s.filter((x) => x !== a.id) : [...s, a.id])} />
                  <button className="min-w-0 flex-1 rounded text-left focus-ring" onClick={() => void openAlert(a)}>
                    <div className="flex flex-wrap items-center gap-2"><StatusBadge status={a.severity} /><Badge>{titleCase(a.type)}</Badge>
                      {a.watchlist && <span className="text-label text-muted">via {a.watchlist.name}</span>}<span className="text-label text-muted">· {relTime(a.created_at)}</span></div>
                    <p className="mt-1 text-body font-medium text-ink">{a.title}</p>
                    {a.body && <p className="line-clamp-2 text-label text-muted">{a.body}</p>}
                  </button>
                </li>
              ))}
            </ul>
            <Pager pager={pager} nextCursor={d.meta?.next_cursor} total={d.meta?.total} shown={d.data.length} />
          </>)}
        </QueryState>
      </Card>
      {!legacy && <AlertDrawer id={open} onClose={() => { setOpen(null); if (focus) setF({ focus: "" }); }} />}
      <Drawer open={!!legacyOpen} onClose={() => setLegacyOpen(null)} title="Alert details">
        {legacyOpen && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2"><StatusBadge status={legacyOpen.severity} /><Badge>{titleCase(legacyOpen.type)}</Badge></div>
            <h3 className="text-[16px] font-semibold">{legacyOpen.title}</h3>
            {legacyOpen.body && <p className="text-body text-ink-soft">{legacyOpen.body}</p>}
            <p className="text-label text-muted">{dateTime(legacyOpen.created_at)}</p>
            <ComingSoonInline label="Change details and evidence" />
          </div>
        )}
      </Drawer>
    </>
  );
}

function AlertDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const toast = useToast();
  const q = useWsQuery<AlertT>(id ? `/alerts/${id}` : null);
  const m = useWsMutation<any>("PATCH", `/alerts/${id}`, { onSuccess: () => toast.ok("Alert updated") });
  const a = q.data?.data;
  return (
    <Drawer open={!!id} onClose={onClose} title="Alert details"
      footer={a && <>
        {a.read_at ? <Button loading={m.isPending} onClick={() => m.mutate({ read: false })}>Mark unread</Button> : <Button loading={m.isPending} onClick={() => m.mutate({ read: true })}>Mark read</Button>}
        {!a.dismissed_at && <Button variant="primary" loading={m.isPending} onClick={() => { m.mutate({ dismissed: true }); onClose(); }}>Dismiss</Button>}
      </>}>
      {q.isLoading ? <Spinner /> : q.isError ? <Notice tone="danger">{q.error.message}</Notice> : a && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2"><StatusBadge status={a.severity} /><Badge>{titleCase(a.type)}</Badge></div>
          <h3 className="text-[16px] font-semibold">{a.title}</h3>
          {a.body && <p className="text-body text-ink-soft">{a.body}</p>}
          <KeyValue items={[{ k: "Created", v: dateTime(a.created_at) }, { k: "Watchlist", v: a.watchlist?.name ?? "—" }]} />
          {a.change && (
            <Card className="p-3">
              <p className="text-label font-semibold uppercase text-muted">Change</p>
              <p className="mt-1 text-body">{a.change.summary}</p>
              <div className="mt-2 grid gap-2 text-label sm:grid-cols-2">
                <div className="rounded bg-danger-50 px-2 py-1"><b className="text-danger">Before:</b> {fmt(a.change.before)}</div>
                <div className="rounded bg-ok-50 px-2 py-1"><b className="text-ok">After:</b> {fmt(a.change.after)}</div>
              </div>
              {a.change.href && <Link href={a.change.href} className="link mt-2 inline-block text-label">Open record</Link>}
            </Card>
          )}
          <div><h4 className="mb-2 text-body font-semibold">Evidence</h4><EvidenceList items={a.evidence ?? []} /></div>
        </div>
      )}
    </Drawer>
  );
}
const fmt = (v: any) => (v === null || v === undefined || v === "" ? "Unknown" : typeof v === "object" ? JSON.stringify(v) : String(v));

function Watchlists() {
  const { me } = useSession();
  const toast = useToast();
  const q = useWsQuery<Watchlist[]>("/watchlists");
  const [editing, setEditing] = useState<Watchlist | null | "new">(null);
  const [del, setDel] = useState<Watchlist | null>(null);
  const rm = useWsMutation<any>("DELETE", () => `/watchlists/${del?.id}`, { onSuccess: () => { toast.ok("Watchlist deleted"); setDel(null); } });
  return (
    <>
      <div className="mb-3 flex justify-end"><Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>New watchlist</Button></div>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0}
        empty={<Card><EmptyState title="No watchlists yet" body="A watchlist tracks events, organisers, sectors or countries and alerts you on material changes." action={<Button variant="primary" onClick={() => setEditing("new")}>Create watchlist</Button>} /></Card>}>
        {(d) => (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {d.data.map((w) => (
              <Card key={w.id} className="flex flex-col">
                <CardHeader title={w.name} subtitle={<>{w.shared ? <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" />Shared</span> : "Personal"} · by {w.owner_name}</>}
                  actions={w.owner_id === me?.user.id && <>
                    <button className="rounded p-1 text-muted hover:text-ink focus-ring" aria-label={`Edit ${w.name}`} onClick={() => setEditing(w)}><Pencil className="h-4 w-4" /></button>
                    <button className="rounded p-1 text-muted hover:text-danger focus-ring" aria-label={`Delete ${w.name}`} onClick={() => setDel(w)}><Trash2 className="h-4 w-4" /></button>
                  </>} />
                <div className="flex flex-1 flex-wrap content-start gap-1 p-4">
                  <CriteriaBadges c={w.filters_json} />
                </div>
                <p className="border-t border-line px-4 py-2 text-label text-muted">{w.match_count ?? 0} matching events</p>
              </Card>
            ))}
          </div>
        )}
      </QueryState>
      <WatchlistDialog value={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => rm.mutate({})} loading={rm.isPending} destructive title="Delete watchlist?"
        confirmLabel="Delete" body={`“${del?.name}” will stop generating alerts. Existing alerts are kept.`} />
    </>
  );
}

function CriteriaBadges({ c }: { c: Criteria }) {
  const sectors = useSectors();
  const orgs = useOrganiserOptions();
  const sn = (id: string) => sectors.data?.data.find((s) => s.id === id)?.name ?? "Sector";
  const on = (id: string) => orgs.data?.data.find((o) => o.id === id)?.name ?? "Organiser";
  const any = c.sectors.length + c.countries.length + c.organisers.length + c.keywords.length + c.change_types.length;
  if (!any) return <span className="text-label text-muted">Matches all changes</span>;
  return <>
    {c.sectors.map((s) => <Badge key={s} tone="teal">{sn(s)}</Badge>)}
    {c.countries.map((s) => <Badge key={s} tone="blue">{countryName(s)}</Badge>)}
    {c.organisers.map((s) => <Badge key={s} tone="navy">{on(s)}</Badge>)}
    {c.keywords.map((s) => <Badge key={s}>“{s}”</Badge>)}
    {c.change_types.map((s) => <Badge key={s} tone="warn">{titleCase(s)}</Badge>)}
    {c.min_severity && <Badge>≥ {c.min_severity}</Badge>}
  </>;
}

function MultiPick({ label, id, options, value, onChange }: { label: string; id: string; options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  const [pick, setPick] = useState("");
  return (
    <Field label={label} htmlFor={id}>
      <div className="space-y-1.5">
        <Select id={id} value={pick} onChange={(e) => { const v = e.target.value; if (v && !value.includes(v)) onChange([...value, v]); setPick(""); }}>
          <option value="">Add…</option>{options.filter(([k]) => !value.includes(k)).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </Select>
        {value.length > 0 && <div className="flex flex-wrap gap-1">{value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-canvas px-2 py-0.5 text-label">{options.find(([k]) => k === v)?.[1] ?? v}
            <button type="button" aria-label={`Remove ${v}`} className="rounded-full focus-ring" onClick={() => onChange(value.filter((x) => x !== v))}><X className="h-3 w-3" /></button></span>
        ))}</div>}
      </div>
    </Field>
  );
}

function WatchlistDialog({ value, onClose }: { value: Watchlist | null | "new"; onClose: () => void }) {
  const toast = useToast();
  const sectors = useSectors();
  const orgs = useOrganiserOptions();
  const empty: Criteria = { sectors: [], countries: [], organisers: [], keywords: [], change_types: [], min_severity: "" };
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [c, setC] = useState<Criteria>(empty);
  const [kw, setKw] = useState("");
  useEffect(() => {
    if (value === "new") { setName(""); setShared(false); setC(empty); }
    else if (value) { setName(value.name); setShared(value.shared); setC({ ...empty, ...value.filters_json }); }
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const isNew = value === "new";
  const m = useWsMutation<any>(isNew ? "POST" : "PATCH", isNew ? "/watchlists" : `/watchlists/${(value as Watchlist | null)?.id}`, {
    onSuccess: () => { toast.ok(isNew ? "Watchlist created" : "Watchlist saved"); onClose(); },
  });
  const dc = useDebounced(c, 400);
  const preview = useWsQuery<{ total: number; sample: { id: string; name: string; start_date?: string; end_date?: string; country?: string }[] }>(
    value ? "/watchlists/preview" : null, { filters: JSON.stringify(dc) });
  return (
    <Dialog open={!!value} onClose={onClose} title={isNew ? "New watchlist" : "Edit watchlist"} size="xl"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} disabled={!name.trim()} onClick={() => m.mutate({ name: name.trim(), shared, filters_json: c })}>Save</Button></>}>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          {m.error && <Notice tone="danger">{m.error.message}</Notice>}
          <Field label="Name" htmlFor="wl-name" required error={m.error?.fieldErrors?.name}><Input id="wl-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
          <Toggle checked={shared} onChange={setShared} label="Share with workspace" />
          <MultiPick label="Sectors" id="wl-sec" options={(sectors.data?.data ?? []).map((s) => [s.id, s.name])} value={c.sectors} onChange={(v) => setC({ ...c, sectors: v })} />
          <MultiPick label="Countries" id="wl-cty" options={COUNTRY_OPTIONS} value={c.countries} onChange={(v) => setC({ ...c, countries: v })} />
          <MultiPick label="Organisers" id="wl-org" options={(orgs.data?.data ?? []).map((o) => [o.id, o.name])} value={c.organisers} onChange={(v) => setC({ ...c, organisers: v })} />
          <MultiPick label="Change types" id="wl-ct" options={CHANGE_TYPES.map((t) => [t, titleCase(t)])} value={c.change_types} onChange={(v) => setC({ ...c, change_types: v })} />
          <Field label="Keywords" htmlFor="wl-kw" hint="Press Enter to add">
            <Input id="wl-kw" value={kw} onChange={(e) => setKw(e.target.value)} onKeyDown={(e) => {
              if (e.key === "Enter" && kw.trim()) { e.preventDefault(); if (!c.keywords.includes(kw.trim())) setC({ ...c, keywords: [...c.keywords, kw.trim()] }); setKw(""); }
            }} />
          </Field>
          {c.keywords.length > 0 && <div className="flex flex-wrap gap-1">{c.keywords.map((k) => <button key={k} type="button" className="rounded-full bg-canvas px-2 py-0.5 text-label focus-ring" onClick={() => setC({ ...c, keywords: c.keywords.filter((x) => x !== k) })}>“{k}” ×</button>)}</div>}
          <Field label="Minimum severity" htmlFor="wl-sev"><Select id="wl-sev" value={c.min_severity} onChange={(e) => setC({ ...c, min_severity: e.target.value })}>
            <option value="">Any</option><option value="medium">Medium and above</option><option value="high">High only</option></Select></Field>
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-body font-semibold"><Eye className="h-4 w-4 text-muted" />Matching events preview</p>
          {preview.isLoading ? <Spinner /> : preview.isError ? <Notice tone="danger">{preview.error.message}</Notice> : preview.data && (
            <div className="rounded-lg border border-line">
              <p className="border-b border-line px-3 py-2 text-label text-muted">{preview.data.data.total} events currently match</p>
              {preview.data.data.sample.length === 0 ? <p className="p-3 text-body text-muted">No events match these criteria.</p> : (
                <ul className="max-h-[420px] divide-y divide-line overflow-y-auto">{preview.data.data.sample.map((e) => (
                  <li key={e.id} className="px-3 py-2"><p className="text-body font-medium">{e.name}</p><p className="text-label text-muted"><DateCell start={e.start_date} end={e.end_date} /> · {countryName(e.country)}</p></li>
                ))}</ul>
              )}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Digest() {
  const toast = useToast();
  const prefs = useWsQuery<{ digest: "weekly" | "off"; min_severity: string; email_available: boolean; email_enabled: boolean }>("/alerts/preferences");
  const q = useWsQuery<{ period_start: string; period_end: string; sections: { watchlist: string; items: { id: string; title: string; severity: string; href?: string | null }[] }[] }>("/alerts/digest-preview");
  const save = useWsMutation<any>("PATCH", "/alerts/preferences", { onSuccess: () => toast.ok("Preferences saved") });
  const p = prefs.data?.data;
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader title="Weekly digest preview" subtitle={q.data ? `${q.data.data.period_start} – ${q.data.data.period_end}` : undefined} />
        <div className="p-4">
          <QueryState q={q} isEmpty={(d) => d.data.sections.length === 0} empty={<EmptyState compact title="Nothing to report this week" />}>
            {(d) => (
              <div className="space-y-4">
                {d.data.sections.map((s) => (
                  <section key={s.watchlist}><h3 className="mb-1 text-body font-semibold">{s.watchlist}</h3>
                    <ul className="space-y-1">{s.items.map((i) => <li key={i.id} className="flex items-center gap-2 text-body"><StatusBadge status={i.severity} />{i.href ? <Link className="link" href={i.href}>{i.title}</Link> : i.title}</li>)}</ul>
                  </section>
                ))}
              </div>
            )}
          </QueryState>
        </div>
      </Card>
      <Card>
        <CardHeader title="Delivery preferences" />
        <div className="space-y-3 p-4">
          {!p ? <Spinner /> : <>
            <Field label="Weekly digest" htmlFor="pr-dig"><Select id="pr-dig" value={p.digest} onChange={(e) => save.mutate({ digest: e.target.value })}><option value="weekly">Weekly (in-app)</option><option value="off">Off</option></Select></Field>
            <Field label="Notify me from" htmlFor="pr-sev"><Select id="pr-sev" value={p.min_severity} onChange={(e) => save.mutate({ min_severity: e.target.value })}><option value="low">All severities</option><option value="medium">Medium and above</option><option value="high">High only</option></Select></Field>
            {p.email_available ? <Toggle checked={p.email_enabled} onChange={(v) => save.mutate({ email_enabled: v })} label="Also send by email" />
              : <Notice tone="blue">Email delivery is off: no approved email transport is configured for this deployment. Alerts are in-app only.</Notice>}
          </>}
        </div>
      </Card>
    </div>
  );
}
