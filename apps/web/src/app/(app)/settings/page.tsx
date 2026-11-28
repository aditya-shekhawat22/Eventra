"use client";

import { DatabaseBackup, KeyRound, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { JobProgress, useSectors } from "@/components/domain";
import { ComingSoonInline, Live } from "@/components/coming-soon";
import { useToast } from "@/components/toast";
import { useFeature } from "@/lib/features";
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, Dialog, EmptyState, Field, FilterBar, Input, KeyValue, Notice, PageHeader, Pager, PermissionDenied, ProgressBar,
  QueryState, Select, StatusBadge, Table, Tabs, Td, Th, useCursorPager, useDisclosure,
} from "@/components/ui";
import { request, wsPath, type ApiError } from "@/lib/api";
import { bytes, dateTime, num, titleCase } from "@/lib/format";
import { useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession, type Role } from "@/lib/session";

type Tab = "account" | "workspace" | "members" | "taxonomy" | "ai" | "usage" | "audit" | "data";

export default function SettingsPage() {
  const { can, ws } = useSession();
  const [f, setF] = useUrlFilters({ tab: "account" });
  const admin = can("admin");
  const tab = (f.tab || "account") as Tab;
  const adminTabs: Tab[] = ["workspace", "members", "taxonomy", "ai", "usage", "audit", "data"];
  const adminLive = useFeature("settings.admin");
  return (
    <>
      <PageHeader title="Settings" subtitle={`${ws?.name} · your role: ${ws?.role}`} crumbs={[{ label: "Workspace" }, { label: "Settings" }]} />
      <Tabs<Tab> className="mb-4" value={tab} onChange={(t) => setF({ tab: t })} tabs={[
        { id: "account", label: "My account" },
        ...(admin ? [
          { id: "workspace" as Tab, label: "Workspace" }, { id: "members" as Tab, label: "Members & roles" }, { id: "taxonomy" as Tab, label: "Taxonomy" },
          { id: "ai" as Tab, label: "AI provider & budgets" }, { id: "usage" as Tab, label: "Usage" }, { id: "audit" as Tab, label: "Audit log" }, { id: "data" as Tab, label: "Backup & deletion" },
        ] : []),
      ]} />
      {adminTabs.includes(tab) && !admin ? <PermissionDenied message="Workspace administration is only available to admins." />
        : adminTabs.includes(tab) && !adminLive ? <ComingSoonInline label="Workspace administration: members, taxonomy, AI budgets, usage, audit log, backup and deletion" /> : <>
        {tab === "account" && <Account />}
        {tab === "workspace" && <WorkspaceTab />}
        {tab === "members" && <MembersTab />}
        {tab === "taxonomy" && <Taxonomy />}
        {tab === "ai" && <AiTab />}
        {tab === "usage" && <Usage />}
        {tab === "audit" && <Audit />}
        {tab === "data" && <DataTab />}
      </>}
    </>
  );
}

function Account() {
  const { me, ws, logout } = useSession();
  const toast = useToast();
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const mismatch = f.confirm && f.next !== f.confirm;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader title="Profile" /><div className="p-4"><KeyValue items={[
        { k: "Name", v: me?.user.display_name }, { k: "Email", v: me?.user.email }, { k: "Workspace", v: ws?.name }, { k: "Role", v: <Badge>{ws?.role}</Badge> },
        { k: "Workspaces", v: me?.workspaces.map((w) => `${w.name} (${w.role})`).join(", ") },
      ]} /><Button className="mt-4" variant="ghost" onClick={() => void logout()}>Sign out</Button></div></Card>
      <Live feature="auth.password" fallback={<ComingSoonInline label="Change password" />}><Card>
        <CardHeader title={<span className="inline-flex items-center gap-2"><KeyRound className="h-4 w-4" />Change password</span>} subtitle="At least 12 characters. Other sessions are signed out." />
        <form className="space-y-3 p-4" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr(null);
          try { await request("/api/v1/auth/password", { method: "POST", body: { current_password: f.current, new_password: f.next } }); toast.ok("Password changed"); setF({ current: "", next: "", confirm: "" }); }
          catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
        }}>
          {err && <Notice tone="danger">{err.message}</Notice>}
          <Field label="Current password" htmlFor="pw-cur" error={err?.fieldErrors?.current_password}><Input id="pw-cur" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
          <Field label="New password" htmlFor="pw-new" error={err?.fieldErrors?.new_password}><Input id="pw-new" type="password" autoComplete="new-password" minLength={12} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
          <Field label="Confirm new password" htmlFor="pw-conf" error={mismatch ? "Passwords don't match" : undefined}><Input id="pw-conf" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
          <div className="flex justify-end"><Button type="submit" variant="primary" loading={busy} disabled={!f.current || f.next.length < 12 || !!mismatch}>Change password</Button></div>
        </form>
      </Card></Live>
    </div>
  );
}

function WorkspaceTab() {
  const toast = useToast();
  const q = useWsQuery<{ name: string; slug: string; mode: string; settings: { timezone: string; stale_after_days: number; low_confidence_threshold: number; conflict_same_sector: boolean } }>("/settings");
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (q.data) setF({ name: q.data.data.name, ...q.data.data.settings }); }, [q.data]);
  const m = useWsMutation<any>("PATCH", "/settings", { onSuccess: () => toast.ok("Workspace settings saved") });
  return (
    <Card className="max-w-2xl">
      <CardHeader title="Workspace configuration" />
      <QueryState q={q}>{(d) => !f ? null : (
        <div className="space-y-3 p-4">
          {m.error && <Notice tone="danger">{m.error.message}</Notice>}
          <Field label="Name" htmlFor="ws-name"><Input id="ws-name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <KeyValue items={[{ k: "Slug", v: <code>{d.data.slug}</code> }, { k: "Mode", v: d.data.mode === "demo" ? <Badge tone="teal">Demo (synthetic data)</Badge> : <Badge tone="blue">Live</Badge> }]} />
          <Field label="Mark records stale after (days)" htmlFor="ws-stale"><Input id="ws-stale" type="number" min={1} max={365} value={f.stale_after_days} onChange={(e) => setF({ ...f, stale_after_days: Number(e.target.value) })} /></Field>
          <Field label="OCR low-confidence threshold" htmlFor="ws-ocr" hint="Regions below this are flagged for review"><Select id="ws-ocr" value={String(f.low_confidence_threshold)} onChange={(e) => setF({ ...f, low_confidence_threshold: Number(e.target.value) })}>{[0.6, 0.7, 0.8, 0.9].map((v) => <option key={v} value={v}>{v * 100}%</option>)}</Select></Field>
          <div className="flex justify-end"><Button variant="primary" loading={m.isPending} onClick={() => m.mutate({ name: f.name, settings: { stale_after_days: f.stale_after_days, low_confidence_threshold: f.low_confidence_threshold } })}>Save</Button></div>
        </div>
      )}</QueryState>
    </Card>
  );
}

function MembersTab() {
  const { me } = useSession();
  const toast = useToast();
  const q = useWsQuery<{ user_id: string; display_name: string; email: string; role: Role; active: boolean }[]>("/members");
  const invite = useDisclosure();
  const [inv, setInv] = useState({ email: "", display_name: "", role: "viewer" });
  const [remove, setRemove] = useState<{ user_id: string; display_name: string } | null>(null);
  const add = useWsMutation<any, { data: { temporary_password?: string | null } }>("POST", "/members", {
    onSuccess: (r) => { toast.ok("Member added", r.data.temporary_password ? "Share the one-time password securely; it won't be shown again." : undefined); if (!r.data.temporary_password) invite.onClose(); },
  });
  const role = useWsMutation<{ user_id: string; role: string }>("PATCH", (b) => `/members/${b.user_id}`, { onSuccess: () => toast.ok("Role updated") });
  const rm = useWsMutation<any>("DELETE", () => `/members/${remove?.user_id}`, { onSuccess: () => { toast.ok("Member removed"); setRemove(null); } });
  return (
    <>
      <div className="mb-3 flex justify-between gap-3">
        <Notice tone="blue">Admin manages the workspace · Analyst imports and researches · Manager approves · Viewer reads published content and chats with sources they can access.</Notice>
        <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => { setInv({ email: "", display_name: "", role: "viewer" }); add.reset(); invite.onOpen(); }}>Add member</Button>
      </div>
      {role.error && <Notice tone="danger">{role.error.message}</Notice>}
      <Card>
        <QueryState q={q}>{(d) => (
          <Table caption="Members">
            <thead><tr><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th /></tr></thead>
            <tbody>{d.data.map((m) => (
              <tr key={m.user_id}><Td className="font-medium">{m.display_name}{m.user_id === me?.user.id && <Badge className="ml-2">You</Badge>}{!m.active && <Badge className="ml-2" tone="warn">Inactive</Badge>}</Td><Td>{m.email}</Td>
                <Td><label className="sr-only" htmlFor={`rl-${m.user_id}`}>Role for {m.display_name}</label>
                  <Select id={`rl-${m.user_id}`} value={m.role} disabled={m.user_id === me?.user.id} className="h-8 w-32" onChange={(e) => role.mutate({ user_id: m.user_id, role: e.target.value })}>
                    {["admin", "manager", "analyst", "viewer"].map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}</Select></Td>
                <Td>{m.user_id !== me?.user.id && <button aria-label={`Remove ${m.display_name}`} className="rounded p-1 text-muted hover:text-danger focus-ring" onClick={() => setRemove(m)}><Trash2 className="h-4 w-4" /></button>}</Td></tr>
            ))}</tbody>
          </Table>
        )}</QueryState>
      </Card>
      <Dialog open={invite.open} onClose={invite.onClose} title="Add member" description="Adds an existing account, or creates one with a one-time password. No email is sent unless an approved transport is configured."
        footer={add.data?.data.temporary_password ? <Button variant="primary" onClick={invite.onClose}>Done</Button> : <><Button onClick={invite.onClose}>Cancel</Button><Button variant="primary" loading={add.isPending} disabled={!/^\S+@\S+\.\S+$/.test(inv.email)} onClick={() => add.mutate(inv)}>Add</Button></>}>
        {add.data?.data.temporary_password ? (
          <Notice tone="warn" title="One-time password">Share this securely with {inv.email}. It must be changed at first sign-in and won't be shown again.<p className="mt-2"><code className="rounded bg-white px-2 py-1 text-[14px]">{add.data.data.temporary_password}</code></p></Notice>
        ) : (
          <div className="space-y-3">
            {add.error && <Notice tone="danger">{add.error.message}</Notice>}
            <Field label="Email" htmlFor="inv-email" required error={add.error?.fieldErrors?.email}><Input id="inv-email" type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
            <Field label="Display name" htmlFor="inv-name"><Input id="inv-name" value={inv.display_name} onChange={(e) => setInv({ ...inv, display_name: e.target.value })} /></Field>
            <Field label="Role" htmlFor="inv-role"><Select id="inv-role" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>{["viewer", "analyst", "manager", "admin"].map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}</Select></Field>
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={!!remove} onClose={() => setRemove(null)} onConfirm={() => rm.mutate({})} loading={rm.isPending} destructive confirmLabel="Remove"
        title={`Remove ${remove?.display_name}?`} body="They lose access to this workspace immediately, including in-flight jobs and downloads. Their content stays in the workspace." />
    </>
  );
}

function Taxonomy() {
  const toast = useToast();
  const q = useSectors();
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [del, setDel] = useState<{ id: string; name: string } | null>(null);
  const add = useWsMutation<any>("POST", "/sectors", { onSuccess: () => { toast.ok("Sector added"); setName(""); setParent(""); } });
  const rename = useWsMutation<{ id: string; name: string }>("PATCH", (b) => `/sectors/${b.id}`, { onSuccess: () => toast.ok("Sector renamed") });
  const rm = useWsMutation<any>("DELETE", () => `/sectors/${del?.id}`, { onSuccess: () => { toast.ok("Sector removed"); setDel(null); } });
  const sectors = q.data?.data ?? [];
  return (
    <Card className="max-w-3xl">
      <CardHeader title="Sector taxonomy" subtitle="Used for filters, conflict rules, opportunities and analytics" />
      <form className="flex flex-wrap items-end gap-3 border-b border-line p-4" onSubmit={(e) => { e.preventDefault(); add.mutate({ name: name.trim(), parent_id: parent || null }); }}>
        <Field label="New sector" htmlFor="tx-name" error={add.error?.message}><Input id="tx-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Parent" htmlFor="tx-parent"><Select id="tx-parent" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">Top level</option>{sectors.filter((s) => !s.parent_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Button type="submit" variant="primary" disabled={!name.trim()} loading={add.isPending}>Add</Button>
      </form>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No sectors" />}>
        {() => (
          <ul className="divide-y divide-line">
            {sectors.filter((s) => !s.parent_id).flatMap((s) => [s, ...sectors.filter((c) => c.parent_id === s.id)]).map((s) => (
              <li key={s.id} className={`flex items-center gap-2 px-4 py-2 ${s.parent_id ? "pl-10" : ""}`}>
                <label className="sr-only" htmlFor={`sx-${s.id}`}>Rename {s.name}</label>
                <Input id={`sx-${s.id}`} defaultValue={s.name} className="h-8 max-w-xs" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.name) rename.mutate({ id: s.id, name: v }); }} />
                <button aria-label={`Delete ${s.name}`} className="ml-auto rounded p-1 text-muted hover:text-danger focus-ring" onClick={() => setDel(s)}><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => rm.mutate({})} loading={rm.isPending} destructive confirmLabel="Delete" title={`Delete “${del?.name}”?`}
        body="Only unused sectors can be deleted. Reassign events first if the server reports the sector is in use." />
      {rm.error && <div className="p-4"><Notice tone="danger">{rm.error.message}</Notice></div>}
    </Card>
  );
}

type AiSettings = {
  provider_configured: boolean; base_url_host?: string | null; model?: string | null; embedding_model?: string | null; local_embedder: boolean; api_key_set: boolean;
  monthly_token_budget: number | null; tokens_used_this_month: number; per_user_daily_token_budget: number | null; research_max_minutes: number; approved_for_confidential: boolean;
};

function AiTab() {
  const toast = useToast();
  const q = useWsQuery<AiSettings>("/settings/ai");
  const [b, setB] = useState<{ monthly_token_budget: string; per_user_daily_token_budget: string; approved_for_confidential: boolean } | null>(null);
  useEffect(() => { if (q.data) setB({ monthly_token_budget: String(q.data.data.monthly_token_budget ?? ""), per_user_daily_token_budget: String(q.data.data.per_user_daily_token_budget ?? ""), approved_for_confidential: q.data.data.approved_for_confidential }); }, [q.data]);
  const m = useWsMutation<any>("PATCH", "/settings/ai", { onSuccess: () => toast.ok("AI budgets saved") });
  const test = useWsMutation<any, { data: { ok: boolean; message: string; latency_ms?: number } }>("POST", "/settings/ai/test", { invalidate: false });
  return (
    <QueryState q={q}>{({ data: s }) => (
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Provider" subtitle="Configured by the operator via environment variables. Secrets are never shown." />
          <div className="space-y-3 p-4">
            {s.provider_configured ? <Badge tone="ok">Configured</Badge> : <Badge tone="warn">Not configured: fixture mode</Badge>}
            <KeyValue items={[
              { k: "Endpoint host", v: s.base_url_host ?? "—" }, { k: "Chat model", v: s.model ?? "—" }, { k: "API key", v: s.api_key_set ? "Set (redacted)" : "Not set" },
              { k: "Embeddings", v: s.local_embedder ? "Built-in local embedder" : s.embedding_model ?? "—" },
            ]} />
            {!s.provider_configured && <Notice tone="blue">Set <code>LLM_BASE_URL</code>, <code>LLM_MODEL</code> and <code>LLM_API_KEY</code> (any OpenAI-compatible endpoint, or a local Ollama) and restart the API. Without a provider, Copilot shows a retrieval preview and never fabricates answers.</Notice>}
            {s.provider_configured && <div className="flex items-center gap-3"><Button size="sm" loading={test.isPending} onClick={() => test.mutate({})}>Test connection</Button>
              {test.data && <span className={`text-label ${test.data.data.ok ? "text-ok" : "text-danger"}`}>{test.data.data.message}{test.data.data.latency_ms ? ` · ${test.data.data.latency_ms} ms` : ""}</span>}
              {test.error && <span className="text-label text-danger">{test.error.message}</span>}</div>}
          </div>
        </Card>
        <Card>
          <CardHeader title="Usage budgets" subtitle="Requests over budget return 429 and are not sent to the provider" />
          {b && <div className="space-y-3 p-4">
            <div><p className="mb-1 text-label text-muted">This month: {num(s.tokens_used_this_month)} tokens{s.monthly_token_budget ? ` of ${num(s.monthly_token_budget)}` : ""}</p>
              {s.monthly_token_budget ? <ProgressBar value={s.tokens_used_this_month / s.monthly_token_budget} label="Monthly token budget used" /> : null}</div>
            <Field label="Monthly workspace token budget" htmlFor="ai-month" hint="Blank = unlimited"><Input id="ai-month" type="number" min={0} value={b.monthly_token_budget} onChange={(e) => setB({ ...b, monthly_token_budget: e.target.value })} /></Field>
            <Field label="Per-user daily token budget" htmlFor="ai-day" hint="Blank = unlimited"><Input id="ai-day" type="number" min={0} value={b.per_user_daily_token_budget} onChange={(e) => setB({ ...b, per_user_daily_token_budget: e.target.value })} /></Field>
            <Field label="Confidential documents" htmlFor="ai-conf" hint="Only allow if this provider is approved for confidential data"><Select id="ai-conf" value={String(b.approved_for_confidential)} onChange={(e) => setB({ ...b, approved_for_confidential: e.target.value === "true" })}>
              <option value="false">Don't send confidential documents to the provider</option><option value="true">Provider is approved for confidential data</option></Select></Field>
            {m.error && <Notice tone="danger">{m.error.message}</Notice>}
            <div className="flex justify-end"><Button variant="primary" loading={m.isPending} onClick={() => m.mutate({
              monthly_token_budget: b.monthly_token_budget === "" ? null : Number(b.monthly_token_budget),
              per_user_daily_token_budget: b.per_user_daily_token_budget === "" ? null : Number(b.per_user_daily_token_budget), approved_for_confidential: b.approved_for_confidential,
            })}>Save budgets</Button></div>
          </div>}
        </Card>
      </div>
    )}</QueryState>
  );
}

function Usage() {
  const [f, setF] = useUrlFilters({ tab: "usage", group: "user", period: "month" });
  const q = useWsQuery<{ key: string; label: string; requests: number; input_tokens: number; output_tokens: number; cost_estimate: number | null }[]>("/usage", { group: f.group, period: f.period });
  return (
    <>
      <FilterBar>
        <Field label="Group by" htmlFor="us-g"><Select id="us-g" value={f.group} onChange={(e) => setF({ group: e.target.value })}><option value="user">User</option><option value="model">Model</option><option value="feature">Feature</option></Select></Field>
        <Field label="Period" htmlFor="us-p"><Select id="us-p" value={f.period} onChange={(e) => setF({ period: e.target.value })}><option value="day">Today</option><option value="month">This month</option><option value="all">All time</option></Select></Field>
      </FilterBar>
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact illustration="chart" title="No AI usage recorded" />}>
          {(d) => (
            <Table caption="AI usage">
              <thead><tr><Th>{titleCase(f.group)}</Th><Th className="text-right">Requests</Th><Th className="text-right">Input tokens</Th><Th className="text-right">Output tokens</Th><Th className="text-right">Est. cost</Th></tr></thead>
              <tbody>{d.data.map((r) => <tr key={r.key}><Td>{r.label}</Td><Td className="text-right tabular">{num(r.requests)}</Td><Td className="text-right tabular">{num(r.input_tokens)}</Td><Td className="text-right tabular">{num(r.output_tokens)}</Td>
                <Td className="text-right tabular">{r.cost_estimate == null ? "Unknown" : `$${r.cost_estimate.toFixed(2)}`}</Td></tr>)}</tbody>
            </Table>
          )}
        </QueryState>
        <p className="border-t border-line px-4 py-2 text-label text-muted">Cost estimates use the operator's configured per-token prices and may differ from the provider's invoice.</p>
      </Card>
    </>
  );
}

function Audit() {
  const [f, setF, reset] = useUrlFilters({ tab: "audit", action: "", actor: "", resource_type: "" });
  const pager = useCursorPager();
  useEffect(() => pager.reset(), [f.action, f.actor, f.resource_type]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useWsQuery<{ id: string; actor_name: string | null; action: string; resource_type?: string | null; resource_id?: string | null; metadata: Record<string, any>; ip?: string | null; created_at: string }[]>(
    "/audit", { action: f.action, actor: f.actor, resource_type: f.resource_type, cursor: pager.cursor, limit: 50 });
  const members = useWsQuery<{ user_id: string; display_name: string }[]>("/members");
  return (
    <>
      <FilterBar onReset={() => reset()}>
        <Field label="Action contains" htmlFor="au-a"><Input id="au-a" value={f.action} onChange={(e) => setF({ action: e.target.value })} placeholder="e.g. review.decision" /></Field>
        <Field label="Actor" htmlFor="au-u"><Select id="au-u" value={f.actor} onChange={(e) => setF({ actor: e.target.value })}><option value="">Anyone</option>{members.data?.data.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</Select></Field>
        <Field label="Resource" htmlFor="au-r"><Select id="au-r" value={f.resource_type} onChange={(e) => setF({ resource_type: e.target.value })}><option value="">Any</option>{["event", "organiser", "document", "review_item", "opportunity", "report", "source", "member", "settings", "auth"].map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}</Select></Field>
      </FilterBar>
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No audit entries match" />}>
          {(d) => (<>
            <Table caption="Audit log">
              <thead><tr><Th>When</Th><Th>Actor</Th><Th>Action</Th><Th>Resource</Th><Th>Details</Th></tr></thead>
              <tbody>{d.data.map((a) => (
                <tr key={a.id}><Td className="whitespace-nowrap text-label">{dateTime(a.created_at)}</Td><Td>{a.actor_name ?? <span className="text-muted">System</span>}</Td><Td><code className="text-[12px]">{a.action}</code></Td>
                  <Td className="text-label">{a.resource_type ? `${titleCase(a.resource_type)} ${a.resource_id?.slice(0, 8) ?? ""}` : "—"}</Td>
                  <Td className="max-w-md truncate text-label text-muted" title={JSON.stringify(a.metadata)}>{Object.entries(a.metadata).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ") || "—"}</Td></tr>
              ))}</tbody>
            </Table>
            <Pager pager={pager} nextCursor={d.meta?.next_cursor} shown={d.data.length} />
          </>)}
        </QueryState>
      </Card>
    </>
  );
}

function DataTab() {
  const { slug, ws } = useSession();
  const toast = useToast();
  const q = useWsQuery<{ id: string; created_at: string; size: number | null; status: string; created_by: string; tables: number | null; objects: number | null }[]>("/admin/backups");
  const [job, setJob] = useState<string | null>(null);
  const [restore, setRestore] = useState<string | null>(null);
  const del = useDisclosure();
  const run = async (path: string, label: string, body: any = {}) => {
    try { const r = await request<{ data: { job_id: string } }>(wsPath(slug, path), { method: "POST", body }); setJob(r.data.job_id); toast.ok(label); }
    catch (e) { toast.error("Couldn't start", (e as ApiError).message); }
  };
  return (
    <div className="space-y-4">
      {job && <JobProgress jobId={job} label="Background operation" onDone={() => q.refetch()} />}
      <Card>
        <CardHeader title={<span className="inline-flex items-center gap-2"><DatabaseBackup className="h-4 w-4" />Workspace backups</span>} subtitle="Logical export of this workspace's records and stored files. Restores are verified before swapping in."
          actions={<Button variant="primary" onClick={() => run("/admin/backups", "Backup started")}>Create backup</Button>} />
        <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No backups yet" />}>
          {(d) => (
            <Table caption="Backups">
              <thead><tr><Th>Created</Th><Th>By</Th><Th>Status</Th><Th className="text-right">Size</Th><Th className="text-right">Tables / files</Th><Th /></tr></thead>
              <tbody>{d.data.map((b) => (
                <tr key={b.id}><Td>{dateTime(b.created_at)}</Td><Td>{b.created_by}</Td><Td><StatusBadge status={b.status} /></Td><Td className="text-right tabular">{bytes(b.size)}</Td><Td className="text-right tabular">{b.tables ?? "—"} / {b.objects ?? "—"}</Td>
                  <Td>{b.status === "succeeded" && <Button size="sm" onClick={() => setRestore(b.id)}>Restore</Button>}</Td></tr>
              ))}</tbody>
            </Table>
          )}
        </QueryState>
      </Card>
      <Card className="border-danger/30">
        <CardHeader title="Delete workspace data" subtitle="Permanently deletes every record, document, index, embedding, export and stored file in this workspace. Audit history keeps minimal metadata." />
        <div className="p-4"><Button variant="danger" onClick={del.onOpen}>Delete all workspace data</Button></div>
      </Card>
      <ConfirmDialog open={!!restore} onClose={() => setRestore(null)} destructive confirmLabel="Restore" requireText={ws?.slug}
        onConfirm={() => { void run(`/admin/backups/${restore}/restore`, "Restore started"); setRestore(null); }}
        title="Restore this backup?" body="Current workspace data is replaced by the backup. A safety backup is taken first. Users may see stale data until the restore completes." />
      <ConfirmDialog open={del.open} onClose={del.onClose} destructive confirmLabel="Delete everything" requireText={ws?.slug}
        onConfirm={() => { void run("/admin/workspace/delete", "Deletion scheduled", { confirm_slug: ws?.slug }); del.onClose(); }}
        title="Delete all workspace data?" body={<>This cannot be undone. Type the workspace slug <code>{ws?.slug}</code> to confirm.</>} />
    </div>
  );
}
