"use client";

import { Bookmark, Trash2 } from "lucide-react";
import Link from "next/link";
import { useToast } from "@/components/toast";
import { Badge, Card, CardHeader, EmptyState, Field, PageHeader, QueryState, Select, StatusBadge, Table, Tabs, Td, Th, cx } from "@/components/ui";
import { dateOnly, dateTime, initials, relTime, titleCase } from "@/lib/format";
import { useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type Task = { id: string; title: string; status: "open" | "in_progress" | "done"; assignee_id?: string | null; assignee_name?: string | null; due_date?: string | null; resource_type?: string | null; resource_id?: string | null; resource_title?: string | null; resource_href?: string | null; version: number; created_by: string };
type BookmarkT = { id: string; resource_type: string; resource_id: string; label: string; href: string; created_at: string };
type Activity = { id: string; actor: string; action: string; summary: string; href?: string | null; created_at: string };
type Decision = { id: string; resource_type: string; resource_title: string; href: string; actor: string; decision: string; reason: string; at: string };
type Member = { user_id: string; display_name: string; email: string; role: string; last_active_at?: string | null };
type Tab = "activity" | "tasks" | "approvals" | "bookmarks" | "decisions" | "members";

export default function TeamPage() {
  const { can } = useSession();
  const [f, setF] = useUrlFilters({ tab: "activity", scope: "mine", status: "" });
  const tab = (f.tab || "activity") as Tab;
  return (
    <>
      <PageHeader title="Team" subtitle="Shared research, tasks, approvals and decision history for this workspace." crumbs={[{ label: "Workspace" }, { label: "Team" }]} />
      <Tabs<Tab> className="mb-4" value={tab} onChange={(t) => setF({ tab: t })} tabs={[
        { id: "activity", label: "Shared activity" }, { id: "tasks", label: "Tasks" }, ...(can("review") ? [{ id: "approvals" as Tab, label: "Approvals" }] : []),
        { id: "bookmarks", label: "My bookmarks" }, { id: "decisions", label: "Decision history" }, { id: "members", label: "Members" },
      ]} />
      {tab === "activity" && <ActivityFeed />}
      {tab === "tasks" && <Tasks scope={f.scope} status={f.status} setF={setF} />}
      {tab === "approvals" && <Approvals />}
      {tab === "bookmarks" && <Bookmarks />}
      {tab === "decisions" && <Decisions />}
      {tab === "members" && <Members />}
    </>
  );
}

function ActivityFeed() {
  const q = useWsQuery<Activity[]>("/activity", { limit: 50 });
  return (
    <Card>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="No shared activity yet" body="Research runs, published reports, approvals and comments from your team appear here." />}>
        {(d) => (
          <ol className="divide-y divide-line">{d.data.map((a) => (
            <li key={a.id} className="flex gap-3 px-4 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-canvas text-label font-semibold text-ink-soft">{initials(a.actor)}</span>
              <div className="min-w-0"><p className="text-body"><b>{a.actor}</b> {a.summary}</p>
                <p className="text-label text-muted">{titleCase(a.action)} · {relTime(a.created_at)}{a.href && <> · <Link className="link" href={a.href}>Open</Link></>}</p></div>
            </li>
          ))}</ol>
        )}
      </QueryState>
    </Card>
  );
}

function Tasks({ scope, status, setF }: { scope: string; status: string; setF: (p: any) => void }) {
  const toast = useToast();
  const q = useWsQuery<Task[]>("/tasks", { scope, status, limit: 100 });
  const upd = useWsMutation<{ id: string; status: string; version: number }>("PATCH", (b) => `/tasks/${b.id}`, {
    onSuccess: () => toast.ok("Task updated"),
  });
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Show" htmlFor="tk-scope"><Select id="tk-scope" value={scope} onChange={(e) => setF({ scope: e.target.value })}><option value="mine">Assigned to me</option><option value="created">Created by me</option><option value="all">All tasks</option></Select></Field>
        <Field label="Status" htmlFor="tk-st"><Select id="tk-st" value={status} onChange={(e) => setF({ status: e.target.value })}><option value="">Open & in progress</option><option value="done">Done</option><option value="all">All</option></Select></Field>
      </div>
      {upd.error && <p role="alert" className="mb-2 text-label text-danger">{upd.error.status === 409 ? "This task changed since you loaded it. Refresh and try again." : upd.error.message}</p>}
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No tasks" body="Create tasks from an event, competitor, opportunity or document page." />}>
          {(d) => (
            <Table caption="Tasks">
              <thead><tr><Th>Task</Th><Th>Linked to</Th><Th>Assignee</Th><Th>Due</Th><Th>Status</Th></tr></thead>
              <tbody>{d.data.map((t) => {
                const overdue = t.due_date && t.status !== "done" && t.due_date < new Date().toISOString().slice(0, 10);
                return (
                  <tr key={t.id}>
                    <Td className={cx("font-medium", t.status === "done" && "text-muted line-through")}>{t.title}</Td>
                    <Td>{t.resource_href ? <Link className="link" href={t.resource_href}>{t.resource_title ?? titleCase(t.resource_type)}</Link> : "—"}</Td>
                    <Td>{t.assignee_name ?? <span className="text-muted">Unassigned</span>}</Td>
                    <Td className={cx("whitespace-nowrap", overdue && "font-semibold text-danger")}>{t.due_date ? dateOnly(t.due_date) : "—"}{overdue && " (overdue)"}</Td>
                    <Td><label className="sr-only" htmlFor={`ts-${t.id}`}>Status of {t.title}</label>
                      <Select id={`ts-${t.id}`} value={t.status} className="h-8 w-36" onChange={(e) => upd.mutate({ id: t.id, status: e.target.value, version: t.version })}>
                        <option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option></Select></Td>
                  </tr>
                );
              })}</tbody>
            </Table>
          )}
        </QueryState>
      </Card>
    </>
  );
}

function Approvals() {
  const opp = useWsQuery<{ id: string; title: string; owner_name: string; score: number | null; updated_at: string }[]>("/opportunities", { status: "submitted", limit: 50 });
  const rev = useWsQuery<{ pending: number }>("/review/summary");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Opportunities awaiting decision" />
        <QueryState q={opp} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="Nothing to approve" />}>
          {(d) => <ul className="divide-y divide-line">{d.data.map((o) => (
            <li key={o.id} className="flex items-center justify-between px-4 py-3"><div><Link className="link" href={`/opportunities/${o.id}`}>{o.title}</Link><p className="text-label text-muted">{o.owner_name} · {relTime(o.updated_at)}</p></div>
              {o.score == null ? <Badge tone="warn">No score</Badge> : <span className="font-semibold tabular">{o.score}</span>}</li>
          ))}</ul>}
        </QueryState>
      </Card>
      <Card>
        <CardHeader title="Review queue" />
        <div className="p-4"><p className="text-body">{rev.data ? <><b className="tabular">{rev.data.data.pending}</b> candidates pending review.</> : "—"}</p><Link className="link mt-2 inline-block" href="/review">Open review queue</Link></div>
      </Card>
    </div>
  );
}

function Bookmarks() {
  const toast = useToast();
  const q = useWsQuery<BookmarkT[]>("/bookmarks", { limit: 200 });
  const del = useWsMutation<{ id: string }>("DELETE", (b) => `/bookmarks/${b.id}`, { onSuccess: () => toast.ok("Bookmark removed") });
  return (
    <Card>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No bookmarks" body="Use the Bookmark button on events, competitors, documents, research and opportunities." />}>
        {(d) => <ul className="divide-y divide-line">{d.data.map((b) => (
          <li key={b.id} className="flex items-center gap-3 px-4 py-3"><Bookmark className="h-4 w-4 text-teal" aria-hidden />
            <Link className="link flex-1" href={b.href}>{b.label}</Link><Badge>{titleCase(b.resource_type)}</Badge><span className="text-label text-muted">{relTime(b.created_at)}</span>
            <button aria-label={`Remove bookmark ${b.label}`} className="rounded p-1 text-muted hover:text-danger focus-ring" onClick={() => del.mutate({ id: b.id })}><Trash2 className="h-4 w-4" /></button></li>
        ))}</ul>}
      </QueryState>
    </Card>
  );
}

function Decisions() {
  const q = useWsQuery<Decision[]>("/decisions", { limit: 100 });
  return (
    <Card>
      <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState compact title="No decisions recorded" />}>
        {(d) => (
          <Table caption="Decision history">
            <thead><tr><Th>When</Th><Th>Item</Th><Th>Decision</Th><Th>By</Th><Th>Reason</Th></tr></thead>
            <tbody>{d.data.map((x) => (
              <tr key={x.id}><Td className="whitespace-nowrap text-label">{dateTime(x.at)}</Td><Td><Link className="link" href={x.href}>{x.resource_title}</Link><p className="text-label text-muted">{titleCase(x.resource_type)}</p></Td>
                <Td><StatusBadge status={x.decision} /></Td><Td>{x.actor}</Td><Td className="max-w-md text-label text-ink-soft">{x.reason}</Td></tr>
            ))}</tbody>
          </Table>
        )}
      </QueryState>
    </Card>
  );
}

function Members() {
  const q = useWsQuery<Member[]>("/members");
  return (
    <Card>
      <QueryState q={q}>
        {(d) => (
          <Table caption="Members">
            <thead><tr><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Last active</Th></tr></thead>
            <tbody>{d.data.map((m) => <tr key={m.user_id}><Td className="font-medium">{m.display_name}</Td><Td>{m.email}</Td><Td><Badge tone={m.role === "admin" ? "navy" : "neutral"}>{m.role}</Badge></Td><Td className="text-label text-muted">{relTime(m.last_active_at)}</Td></tr>)}</tbody>
          </Table>
        )}
      </QueryState>
      <p className="border-t border-line px-4 py-2 text-label text-muted">Admins manage membership in <Link className="link" href="/settings?tab=members">Settings</Link>.</p>
    </Card>
  );
}
