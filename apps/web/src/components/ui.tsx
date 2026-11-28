"use client";

import clsx from "clsx";
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Lock, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import {
  forwardRef, useCallback, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import type { ApiError } from "@/lib/api";

export const cx = clsx;

/* ------------------------------------------------------------------ Button */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "teal";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand text-white hover:bg-brand-600 shadow-sm",
  teal: "bg-teal text-white hover:bg-teal-600 shadow-sm",
  secondary: "bg-white text-ink border border-line hover:bg-canvas",
  ghost: "text-ink-soft hover:bg-canvas",
  danger: "bg-danger text-white hover:opacity-90",
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant; size?: "sm" | "md"; loading?: boolean; icon?: ReactNode;
}>(function Button({ variant = "secondary", size = "md", loading, icon, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-ring disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-label" : "h-9 px-4 text-body",
        VARIANTS[variant], className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button aria-label={label} title={label}
      className={cx("inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-soft hover:bg-canvas focus-ring", className)} {...rest}>
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ Card */
export function Card({ className, children, as: As = "section", ...rest }: { className?: string; children: ReactNode; as?: any } & Record<string, any>) {
  return <As className={cx("rounded-card border border-line bg-white shadow-card", className)} {...rest}>{children}</As>;
}

export function CardHeader({ title, subtitle, actions, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-start justify-between gap-3 border-b border-line px-4 py-3", className)}>
      <div className="min-w-0">
        <h2 className="truncate text-[15px] font-semibold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-label text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Badge */
type Tone = "neutral" | "teal" | "blue" | "ok" | "warn" | "danger" | "navy";
const TONES: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700",
  teal: "bg-teal-50 text-teal-700",
  blue: "bg-brand-50 text-brand-600",
  ok: "bg-ok-50 text-ok",
  warn: "bg-warn-50 text-warn",
  danger: "bg-danger-50 text-danger",
  navy: "bg-navy text-white",
};
export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold", TONES[tone], className)}>{children}</span>;
}

const STATUS_TONE: Record<string, Tone> = {
  verified: "ok", VERIFIED: "ok", fresh: "ok", approved: "ok", succeeded: "ok", ready: "ok", published: "ok", scored: "ok", complete: "ok", done: "ok",
  pending: "warn", PENDING: "warn", queued: "warn", running: "blue", processing: "blue", submitted: "blue", draft: "neutral", in_progress: "blue", open: "blue",
  stale: "warn", unverified: "neutral", synthetic: "teal", forecast: "navy",
  rejected: "danger", REJECTED: "danger", failed: "danger", cancelled: "neutral", CANCELLED: "danger", dismissed: "neutral", resolved: "neutral",
  SCHEDULED: "blue", POSTPONED: "warn", COMPLETED: "neutral", UNKNOWN: "neutral",
  high: "danger", medium: "warn", low: "neutral", insufficient_evidence: "warn", unavailable: "warn", error: "danger", merged: "teal",
  possible: "neutral", confirmed: "danger",
};
export function StatusBadge({ status, label }: { status: string | null | undefined; label?: string }) {
  if (!status) return <Badge>—</Badge>;
  const text = label ?? status.toLowerCase().replace(/_/g, " ");
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{text.charAt(0).toUpperCase() + text.slice(1)}</Badge>;
}

export function SyntheticTag() {
  return <Badge tone="teal" title="Fictional demo data generated with seed 42">Synthetic</Badge>;
}

/* ------------------------------------------------------------------ Form fields */
export function Field({ label, hint, error, children, htmlFor, required }: {
  label: string; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string; required?: boolean;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-label font-medium text-ink-soft">
        {label}{required && <span className="text-danger" aria-hidden> *</span>}
      </label>
      {children}
      {error ? <p role="alert" className="text-label text-danger">{error}</p> : hint ? <p className="text-label text-muted">{hint}</p> : null}
    </div>
  );
}

const inputCls = "h-9 w-full rounded-lg border border-line bg-white px-3 text-body text-ink placeholder:text-slate-400 focus-ring disabled:bg-canvas";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input({ className, invalid, ...rest }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cx(inputCls, invalid && "border-danger", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(inputCls, "h-auto min-h-[80px] py-2", className)} {...rest} />;
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(inputCls, "pr-8", className)} {...rest}>{children}</select>;
}

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={rest.id ?? id} className="inline-flex cursor-pointer items-center gap-2 text-body text-ink">
      <input id={rest.id ?? id} type="checkbox" className="h-4 w-4 rounded border-line accent-teal focus-ring" {...rest} />
      {label}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 text-body text-ink focus-ring rounded-md">
      <span className={cx("relative h-5 w-9 rounded-full transition-colors", checked ? "bg-teal" : "bg-slate-300")}>
        <span className={cx("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform motion-reduce:transition-none", checked ? "translate-x-4" : "translate-x-0.5")} />
      </span>
      {label}
    </button>
  );
}

/* ------------------------------------------------------------------ Tabs */
export function Tabs<T extends string>({ tabs, value, onChange, className }: {
  tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role="tablist" className={cx("flex gap-1 overflow-x-auto border-b border-line", className)}>
      {tabs.map((t, i) => (
        <button key={t.id} ref={(el) => { refs.current[i] = el; }} role="tab" aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            const n = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
            refs.current[n]?.focus();
            onChange(tabs[n].id);
          }}
          className={cx("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-body font-medium focus-ring rounded-t-md",
            value === t.id ? "border-teal text-teal-700" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded-full bg-canvas px-1.5 text-[11px] text-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Feedback states */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none", className)} />;
}

export function SkeletonRows({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 p-4" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3">
          {Array.from({ length: cols }).map((__, c) => <Skeleton key={c} className={cx("h-5", c === 0 ? "w-1/3" : "flex-1")} />)}
        </div>
      ))}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-body text-muted">
      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> {label}
    </span>
  );
}

export function EmptyState({ title, body, action, illustration = "empty", compact }: {
  title: string; body?: ReactNode; action?: ReactNode; illustration?: "empty" | "search" | "documents" | "chart" | "map"; compact?: boolean;
}) {
  return (
    <div className={cx("flex flex-col items-center justify-center text-center", compact ? "px-4 py-8" : "px-6 py-14")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/illustrations/${illustration}.svg`} alt="" aria-hidden className={cx(compact ? "h-20" : "h-32", "mb-4 w-auto")} />
      <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
      {body && <p className="mt-1 max-w-md text-body text-muted">{body}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact }: { error: ApiError | Error | null | undefined; onRetry?: () => void; compact?: boolean }) {
  const e = error as ApiError | undefined;
  if (e?.status === 403) return <PermissionDenied />;
  return (
    <div role="alert" className={cx("flex flex-col items-center text-center", compact ? "px-4 py-6" : "px-6 py-12")}>
      <div className="mb-3 rounded-full bg-danger-50 p-3"><AlertTriangle className="h-6 w-6 text-danger" aria-hidden /></div>
      <h3 className="text-[15px] font-semibold text-ink">{e?.status === 404 ? "Not found" : "Something went wrong"}</h3>
      <p className="mt-1 max-w-md text-body text-muted">{error?.message ?? "Unknown error"}</p>
      {e?.requestId && <p className="mt-1 text-label text-muted">Request ID: <code>{e.requestId}</code></p>}
      {onRetry && <Button className="mt-4" onClick={onRetry} icon={<RefreshCw className="h-4 w-4" />}>Retry</Button>}
    </div>
  );
}

export function PermissionDenied({ message }: { message?: string }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-3 rounded-full bg-slate-100 p-3"><Lock className="h-6 w-6 text-muted" aria-hidden /></div>
      <h3 className="text-[15px] font-semibold text-ink">You don&apos;t have access</h3>
      <p className="mt-1 max-w-md text-body text-muted">{message ?? "Your role in this workspace doesn't allow this. Ask a workspace admin if you need access."}</p>
    </div>
  );
}

/** Render loading / error / empty / data for a query in one place. */
export function QueryState<T>({ q, empty, isEmpty, children, skeleton }: {
  q: { isLoading: boolean; isError: boolean; error: any; data?: T; refetch: () => void };
  empty?: ReactNode; isEmpty?: (d: T) => boolean; children: (d: T) => ReactNode; skeleton?: ReactNode;
}) {
  if (q.isLoading) return <>{skeleton ?? <SkeletonRows />}</>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return null;
  if (isEmpty?.(q.data)) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return <>{children(q.data)}</>;
}

export function Notice({ tone = "blue", title, children, icon }: { tone?: "blue" | "warn" | "danger" | "teal" | "ok"; title?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  const cls = { blue: "border-brand/20 bg-brand-50 text-brand-600", warn: "border-warn/20 bg-warn-50 text-warn", danger: "border-danger/20 bg-danger-50 text-danger",
    teal: "border-teal/20 bg-teal-50 text-teal-700", ok: "border-ok/20 bg-ok-50 text-ok" }[tone];
  return (
    <div className={cx("flex gap-3 rounded-lg border px-3 py-2.5 text-body", cls)} role={tone === "danger" ? "alert" : "note"}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0">{title && <p className="font-semibold">{title}</p>}{children && <div className="text-ink-soft">{children}</div>}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ Page header */
export type Crumb = { label: string; href?: string };
export function PageHeader({ title, subtitle, actions, crumbs }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: Crumb[] }) {
  return (
    <div className="mb-6">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2">
          <ol className="flex flex-wrap items-center gap-1 text-label text-muted">
            {crumbs.map((c, i) => (
              <li key={i} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3" aria-hidden />}
                {c.href ? <Link href={c.href} className="hover:text-ink hover:underline focus-ring rounded">{c.label}</Link>
                  : <span aria-current="page" className="text-ink-soft">{c.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-title font-semibold tracking-tight text-ink">{title}</h1>
          {subtitle && <p className="mt-1 text-body text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Table */
export function Table({ children, className, caption }: { children: ReactNode; className?: string; caption?: string }) {
  return (
    <div className={cx("overflow-x-auto", className)}>
      <table className="w-full border-collapse text-left text-body">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}
export function Th({ children, className, ...rest }: { children?: ReactNode; className?: string } & Record<string, any>) {
  return <th scope="col" className={cx("whitespace-nowrap border-b border-line bg-canvas/60 px-4 py-2.5 text-label font-semibold uppercase tracking-wide text-muted", className)} {...rest}>{children}</th>;
}
export function Td({ children, className, ...rest }: { children?: ReactNode; className?: string } & Record<string, any>) {
  return <td className={cx("border-b border-line/70 px-4 py-2.5 align-middle text-ink", className)} {...rest}>{children}</td>;
}

/** Cursor pagination (server returns meta.next_cursor). Keeps a stack for "previous". */
export function useCursorPager() {
  const [stack, setStack] = useState<string[]>([]);
  const cursor = stack[stack.length - 1] ?? "";
  return {
    cursor,
    page: stack.length + 1,
    next: (c: string | null | undefined) => c && setStack((s) => [...s, c]),
    prev: () => setStack((s) => s.slice(0, -1)),
    reset: () => setStack([]),
  };
}

export function Pager({ pager, nextCursor, total, shown }: { pager: ReturnType<typeof useCursorPager>; nextCursor?: string | null; total?: number; shown: number }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-label text-muted">
      <span>{total !== undefined ? `${total.toLocaleString()} result${total === 1 ? "" : "s"}` : `${shown} shown`} · page {pager.page}</span>
      <div className="flex gap-2">
        <Button size="sm" onClick={pager.prev} disabled={pager.page <= 1} icon={<ChevronLeft className="h-4 w-4" />}>Previous</Button>
        <Button size="sm" onClick={() => pager.next(nextCursor)} disabled={!nextCursor}>Next<ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Overlays */
function useFocusTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])') ?? []);
    (focusables()[0] ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev?.focus?.(); };
  }, [open, onClose]);
  return ref;
}

function Portal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? createPortal(children, document.body) : null;
}

export function Dialog({ open, onClose, title, description, children, footer, size = "md" }: {
  open: boolean; onClose: () => void; title: string; description?: ReactNode; children?: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl";
}) {
  const ref = useFocusTrap(open, onClose);
  const id = useId();
  if (!open) return null;
  const w = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-navy/40" onClick={onClose} aria-hidden />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
          className={cx("relative flex max-h-[90vh] w-full flex-col rounded-card bg-white shadow-pop outline-none", w)}>
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 id={id} className="text-[16px] font-semibold text-ink">{title}</h2>
              {description && <p className="mt-0.5 text-body text-muted">{description}</p>}
            </div>
            <IconButton label="Close dialog" onClick={onClose}><X className="h-4 w-4" /></IconButton>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      </div>
    </Portal>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel = "Confirm", destructive, loading, requireText }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; body: ReactNode; confirmLabel?: string;
  destructive?: boolean; loading?: boolean; requireText?: string;
}) {
  const [typed, setTyped] = useState("");
  useEffect(() => { if (!open) setTyped(""); }, [open]);
  return (
    <Dialog open={open} onClose={onClose} title={title} size="sm"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant={destructive ? "danger" : "primary"} loading={loading} onClick={onConfirm}
          disabled={!!requireText && typed !== requireText}>{confirmLabel}</Button>
      </>}>
      <div className="space-y-3 text-body text-ink-soft">
        {body}
        {requireText && (
          <Field label={`Type "${requireText}" to confirm`} htmlFor="confirm-text">
            <Input id="confirm-text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </Field>
        )}
      </div>
    </Dialog>
  );
}

export function Drawer({ open, onClose, title, children, footer, width = "max-w-xl" }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; width?: string;
}) {
  const ref = useFocusTrap(open, onClose);
  const id = useId();
  if (!open) return null;
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex justify-end">
        <div className="absolute inset-0 bg-navy/30" onClick={onClose} aria-hidden />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
          className={cx("relative flex h-full w-full flex-col bg-white shadow-pop outline-none", width)}>
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 id={id} className="text-[16px] font-semibold text-ink">{title}</h2>
            <IconButton label="Close panel" onClick={onClose}><X className="h-4 w-4" /></IconButton>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      </div>
    </Portal>
  );
}

/* ------------------------------------------------------------------ Misc */
export function KeyValue({ items, cols = 2 }: { items: { k: string; v: ReactNode }[]; cols?: 1 | 2 | 3 }) {
  return (
    <dl className={cx("grid gap-x-6 gap-y-3", cols === 1 ? "grid-cols-1" : cols === 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-3")}>
      {items.map((i) => (
        <div key={i.k} className="min-w-0">
          <dt className="text-label text-muted">{i.k}</dt>
          <dd className="mt-0.5 break-words text-body text-ink">{i.v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label ?? "Progress"}>
        <div className="h-full rounded-full bg-teal transition-[width] motion-reduce:transition-none" style={{ width: `${v * 100}%` }} />
      </div>
    </div>
  );
}

export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial);
  return { open, onOpen: useCallback(() => setOpen(true), []), onClose: useCallback(() => setOpen(false), []), setOpen };
}

export function FilterBar({ children, onReset }: { children: ReactNode; onReset?: () => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-3 rounded-card border border-line bg-white p-3 shadow-card">
      {children}
      {onReset && <Button variant="ghost" size="sm" onClick={onReset} className="ml-auto">Reset filters</Button>}
    </div>
  );
}
