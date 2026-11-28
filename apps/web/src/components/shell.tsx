"use client";

import {
  Bell, BookOpenText, Bot, Building2, CalendarRange, ChartColumnBig, ChevronDown, ClipboardCheck, FileText, FlaskConical,
  Globe2, LayoutDashboard, LineChart, ListChecks, LogOut, Menu, Radar, ScanText, Search, Settings, Swords, Target, Users, Workflow, X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { request, wsPath } from "@/lib/api";
import { initials, relTime } from "@/lib/format";
import { useDebounced, useWsQuery } from "@/lib/hooks";
import { featureForPath, useLiveFeatures } from "@/lib/features";
import { useSession, type Cap } from "@/lib/session";
import { Badge, ErrorState, Spinner, StatusBadge, cx } from "./ui";

type NavItem = { href: string; label: string; icon: any; cap?: Cap };
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Overview", items: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/copilot", label: "AI Copilot", icon: Bot },
    { href: "/research", label: "Deep Research", icon: FlaskConical },
  ] },
  { group: "Market", items: [
    { href: "/events", label: "Events", icon: CalendarRange },
    { href: "/competitors", label: "Competitors", icon: Swords },
    { href: "/map", label: "Global Map", icon: Globe2 },
    { href: "/conflicts", label: "Conflicts", icon: Radar },
    { href: "/opportunities", label: "Opportunities", icon: Target },
    { href: "/forecasts", label: "Forecasts", icon: LineChart },
    { href: "/analytics", label: "Analytics", icon: ChartColumnBig },
  ] },
  { group: "Knowledge", items: [
    { href: "/documents", label: "Knowledge Hub", icon: BookOpenText },
    { href: "/documents/ocr", label: "OCR Review", icon: ScanText },
  ] },
  { group: "Monitoring", items: [
    { href: "/sources", label: "Data Sources", icon: Workflow },
    { href: "/review", label: "Review Queue", icon: ClipboardCheck, cap: "review" },
    { href: "/alerts", label: "Alerts", icon: Bell },
    { href: "/jobs", label: "Jobs", icon: ListChecks },
  ] },
  { group: "Workspace", items: [
    { href: "/reports", label: "Reports", icon: FileText },
    { href: "/team", label: "Team", icon: Users },
    { href: "/settings", label: "Settings", icon: Settings },
  ] },
];

function isActive(path: string, href: string) {
  if (href === "/documents") return path === "/documents" || (path.startsWith("/documents/") && !path.startsWith("/documents/ocr"));
  return path === href || path.startsWith(href + "/");
}

function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5 rounded-md px-2 focus-ring">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-mark.svg" alt="" className="h-8 w-8" />
      <span className="text-[17px] font-semibold tracking-tight text-white">Eventra</span>
    </Link>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  const { can } = useSession();
  const live = useLiveFeatures();
  const unread = useWsQuery<{ unread: number }>("/alerts/summary", undefined, { refetchInterval: 60_000 });
  return (
    <div className="flex h-full flex-col bg-navy text-slate-300">
      <div className="flex h-header items-center border-b border-white/10 px-3"><Logo /></div>
      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
        {NAV.map((g) => (
          <div key={g.group} className="mb-5">
            <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{g.group}</p>
            <ul className="space-y-0.5">
              {g.items.filter((i) => !i.cap || can(i.cap)).map((i) => {
                const active = isActive(path, i.href);
                const Icon = i.icon;
                const fk = featureForPath(i.href)?.key;
                const soon = !!fk && !live.has(fk);
                return (
                  <li key={i.href}>
                    <Link href={i.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
                      className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal",
                        active ? "bg-white/10 font-medium text-white" : "hover:bg-white/5 hover:text-white")}>
                      <Icon className={cx("h-4 w-4 shrink-0", active ? "text-teal-100" : "text-slate-400")} aria-hidden />
                      <span className="flex-1 truncate">{i.label}</span>
                      {soon && <span className="rounded bg-white/10 px-1.5 text-[10px] font-medium uppercase tracking-wide text-slate-400" title="Coming soon">Soon</span>}
                      {i.href === "/alerts" && (unread.data?.data?.unread ?? 0) > 0 && (
                        <span className="rounded-full bg-teal px-1.5 text-[11px] font-semibold text-white">{unread.data!.data.unread}</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 px-4 py-3 text-[11px] leading-4 text-slate-500">
        Independent exhibition-intelligence software. Not affiliated with any organiser.
      </div>
    </div>
  );
}

function useClickOutside(ref: React.RefObject<HTMLElement | null>, onOut: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onOut(); };
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [ref, onOut, active]);
}

function WorkspaceSwitcher() {
  const { me, ws, switchWorkspace } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  if (!me || !ws) return null;
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3 text-body focus-ring hover:bg-canvas">
        <Building2 className="h-4 w-4 text-muted" aria-hidden />
        <span className="max-w-[160px] truncate font-medium">{ws.name}</span>
        <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
      </button>
      {open && (
        <ul role="listbox" aria-label="Workspaces" className="absolute left-0 z-40 mt-1 w-72 rounded-lg border border-line bg-white p-1 shadow-pop">
          {me.workspaces.map((w) => (
            <li key={w.slug}>
              <button role="option" aria-selected={w.slug === ws.slug} onClick={() => { setOpen(false); if (w.slug !== ws.slug) switchWorkspace(w.slug); }}
                className={cx("flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-body hover:bg-canvas focus-ring", w.slug === ws.slug && "bg-canvas")}>
                <span className="min-w-0"><span className="block truncate font-medium">{w.name}</span><span className="text-label text-muted">{w.slug}</span></span>
                <span className="flex gap-1">{w.mode === "demo" && <Badge tone="teal">Demo</Badge>}<Badge>{w.role}</Badge></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type SearchHit = { type: string; id: string; title: string; subtitle?: string; href: string };

function GlobalSearch() {
  const { slug } = useSession();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [err, setErr] = useState<Error | null>(null);
  const [active, setActive] = useState(0);
  const dq = useDebounced(q.trim(), 250);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useClickOutside(ref, () => setOpen(false), open);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputRef.current?.focus(); setOpen(true); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  useEffect(() => {
    if (!slug || dq.length < 2) { setHits(null); return; }
    const ac = new AbortController();
    setErr(null);
    request<{ data: SearchHit[] }>(wsPath(slug, "/search"), { query: { q: dq, limit: 8 }, signal: ac.signal })
      .then((r) => { setHits(r.data); setActive(0); })
      .catch((e) => { if (e.name !== "AbortError") setErr(e); });
    return () => ac.abort();
  }, [dq, slug]);

  const go = (h: SearchHit) => { setOpen(false); setQ(""); router.push(h.href); };

  return (
    <div ref={ref} className="relative w-full max-w-md">
      <label htmlFor="global-search" className="sr-only">Search events, organisers and documents</label>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
      <input ref={inputRef} id="global-search" value={q} placeholder="Search events, competitors, documents…" autoComplete="off"
        role="combobox" aria-expanded={open && !!hits} aria-controls="global-search-results"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!hits?.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === "Enter") { e.preventDefault(); go(hits[active]); }
        }}
        className="h-9 w-full rounded-lg border border-line bg-canvas pl-9 pr-14 text-body placeholder:text-slate-400 focus-ring focus:bg-white" />
      <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-white px-1.5 text-[11px] text-muted sm:block">⌘K</kbd>
      {open && dq.length >= 2 && (
        <div id="global-search-results" role="listbox" className="absolute left-0 right-0 z-40 mt-1 max-h-96 overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-pop">
          {err ? <p className="px-3 py-3 text-body text-danger">{err.message}</p>
            : hits === null ? <div className="px-3 py-3"><Spinner label="Searching" /></div>
            : hits.length === 0 ? <p className="px-3 py-3 text-body text-muted">No matches for “{dq}”.</p>
            : hits.map((h, i) => (
              <button key={h.type + h.id} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(h)}
                className={cx("flex w-full items-center gap-3 rounded-md px-3 py-2 text-left", i === active && "bg-canvas")}>
                <Badge tone={h.type === "document" ? "blue" : h.type === "organiser" ? "teal" : "neutral"}>{h.type}</Badge>
                <span className="min-w-0"><span className="block truncate text-body font-medium text-ink">{h.title}</span>
                  {h.subtitle && <span className="block truncate text-label text-muted">{h.subtitle}</span>}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const summary = useWsQuery<{ unread: number }>("/alerts/summary", undefined, { refetchInterval: 60_000 });
  const list = useWsQuery<any[]>(open ? "/alerts" : null, { state: "unread", limit: 6 });
  const unread = summary.data?.data?.unread ?? 0;
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label={`Notifications, ${unread} unread`} aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-soft hover:bg-canvas focus-ring">
        <Bell className="h-5 w-5" aria-hidden />
        {unread > 0 && <span className="absolute right-1 top-1 min-w-[16px] rounded-full bg-danger px-1 text-center text-[10px] font-bold leading-4 text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-[min(360px,calc(100vw-32px))] rounded-lg border border-line bg-white shadow-pop">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <p className="text-body font-semibold">Notifications</p>
            <Link href="/alerts" onClick={() => setOpen(false)} className="link text-label">View all</Link>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {list.isLoading ? <div className="p-4"><Spinner /></div>
              : list.isError ? <ErrorState compact error={list.error} onRetry={() => list.refetch()} />
              : (list.data?.data?.length ?? 0) === 0 ? <p className="px-4 py-6 text-center text-body text-muted">You&apos;re all caught up.</p>
              : list.data!.data.map((a) => (
                <Link key={a.id} href={`/alerts?focus=${a.id}`} onClick={() => setOpen(false)} className="block border-b border-line/60 px-4 py-3 hover:bg-canvas focus-ring">
                  <div className="flex items-center gap-2"><StatusBadge status={a.severity} /><span className="text-label text-muted">{relTime(a.created_at)}</span></div>
                  <p className="mt-1 text-body font-medium text-ink">{a.title}</p>
                </Link>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { me, ws, logout } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  if (!me) return null;
  const name = me.user.display_name || me.user.email;
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label="Account menu" aria-expanded={open}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-teal text-label font-semibold text-white focus-ring">
        {initials(name)}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-64 rounded-lg border border-line bg-white p-1 shadow-pop">
          <div className="border-b border-line px-3 py-2.5">
            <p className="truncate text-body font-semibold">{name}</p>
            <p className="truncate text-label text-muted">{me.user.email}</p>
            {ws && <p className="mt-1 text-label text-muted">Role in {ws.name}: <span className="font-medium capitalize text-ink">{ws.role}</span></p>}
          </div>
          <Link href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-body hover:bg-canvas focus-ring"><Settings className="h-4 w-4" />Settings</Link>
          <button onClick={() => void logout()} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-body text-danger hover:bg-danger-50 focus-ring"><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
    </div>
  );
}

function DemoBanner() {
  const { ws } = useSession();
  if (ws?.mode !== "demo") return null;
  return (
    <div role="note" className="flex items-center justify-center gap-2 bg-teal px-4 py-1.5 text-center text-label font-medium text-white">
      <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Demo workspace — every organiser, event and figure here is fictional synthetic data (seed 42), not market intelligence.
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { me, loading, error, ws, refresh } = useSession();
  const [drawer, setDrawer] = useState(false);
  const path = usePathname();
  useEffect(() => setDrawer(false), [path]);

  if (loading && !me) {
    return <div className="flex min-h-screen items-center justify-center"><Spinner label="Loading Eventra" /></div>;
  }
  if (error) {
    return <div className="flex min-h-screen items-center justify-center"><ErrorState error={error} onRetry={() => void refresh()} /></div>;
  }
  if (!me) return null;
  if (!ws) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div><h1 className="text-section font-semibold">No workspace access</h1>
          <p className="mt-2 text-body text-muted">Your account isn&apos;t a member of any workspace yet. Ask an administrator to invite you.</p></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <DemoBanner />
      <div className="flex">
        <aside className="sticky top-0 hidden h-screen w-sidebar shrink-0 min-[900px]:block"><Sidebar /></aside>
        {drawer && (
          <div className="fixed inset-0 z-50 min-[900px]:hidden">
            <div className="absolute inset-0 bg-navy/50" onClick={() => setDrawer(false)} aria-hidden />
            <div className="relative h-full w-[260px] max-w-[85vw]" role="dialog" aria-modal="true" aria-label="Navigation">
              <button onClick={() => setDrawer(false)} aria-label="Close navigation" className="absolute right-2 top-4 z-10 rounded-md p-1.5 text-slate-300 hover:bg-white/10 focus-ring">
                <X className="h-5 w-5" />
              </button>
              <Sidebar onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-header items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur min-[900px]:px-6">
            <button className="rounded-md p-2 text-ink-soft hover:bg-canvas focus-ring min-[900px]:hidden" onClick={() => setDrawer(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden md:block"><WorkspaceSwitcher /></div>
            <div className="flex flex-1 justify-center"><GlobalSearch /></div>
            <Notifications />
            <UserMenu />
          </header>
          <div className="border-b border-line bg-white px-4 py-2 md:hidden"><WorkspaceSwitcher /></div>
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 p-4 outline-none sm:p-6">{children}</main>
        </div>
      </div>
    </div>
  );
}

