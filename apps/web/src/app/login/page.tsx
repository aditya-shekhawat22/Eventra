"use client";

import { Eye, EyeOff, FlaskConical } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { ApiError, request } from "@/lib/api";

const DEMO_USERS = [
  { role: "Admin", email: "admin@northwind.demo" },
  { role: "Analyst", email: "analyst@northwind.demo" },
  { role: "Manager", email: "manager@northwind.demo" },
  { role: "Viewer", email: "viewer@northwind.demo" },
];

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState<boolean | null>(null);

  useEffect(() => {
    // Demo hint is shown only when the API reports demo mode.
    request<{ data: { demo_mode: boolean } }>("/api/v1/public/config").then((r) => setDemo(r.data.demo_mode)).catch(() => setDemo(false));
  }, []);

  const next = params.get("next");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") && !/[\\\x00-\x1f]/.test(next) ? next : "/dashboard";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await request("/api/v1/auth/login", { method: "POST", body: { email, password } });
      router.replace(safeNext);
    } catch (err) {
      const a = err as ApiError;
      setError(a.status === 401 ? "Invalid email or password." : a.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {params.get("expired") && <Notice tone="warn">Your session expired. Please sign in again.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Work email" htmlFor="email" required>
        <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      </Field>
      <Field label="Password" htmlFor="password" required>
        <div className="relative">
          <Input id="password" type={show ? "text" : "password"} autoComplete="current-password" required value={password}
            onChange={(e) => setPassword(e.target.value)} className="pr-10" />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink focus-ring">
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </Field>
      <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!email || !password}>Sign in</Button>

      {demo && (
        <div className="rounded-lg border border-teal/30 bg-teal-50 p-3 text-label text-ink-soft">
          <p className="mb-2 flex items-center gap-1.5 font-semibold text-teal-700"><FlaskConical className="h-3.5 w-3.5" />Demo mode — fictional data only</p>
          <p className="mb-2">Password for all demo accounts: <code className="rounded bg-white px-1">Demo!2026</code></p>
          <div className="grid grid-cols-2 gap-1.5">
            {DEMO_USERS.map((u) => (
              <button key={u.email} type="button" onClick={() => { setEmail(u.email); setPassword("Demo!2026"); }}
                className="rounded-md border border-teal/20 bg-white px-2 py-1.5 text-left hover:border-teal focus-ring">
                <span className="block font-semibold text-ink">{u.role}</span>
                <span className="block truncate text-muted">{u.email}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(480px,560px)]">
      <div className="relative hidden overflow-hidden bg-navy lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/illustrations/login.svg" alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" />
        <div className="relative z-10 flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-mark.svg" alt="" className="h-10 w-10" />
            <span className="text-[22px] font-semibold text-white">Eventra</span>
          </div>
          <div className="max-w-lg">
            <h2 className="text-[32px] font-semibold leading-tight text-white">Exhibition intelligence, backed by evidence.</h2>
            <p className="mt-3 text-[15px] leading-6 text-slate-300">
              Track competitor portfolios, catch scheduling conflicts, and test expansion hypotheses — every figure traceable to its source.
            </p>
          </div>
          <p className="text-label text-slate-500">Independent software. Not affiliated with any exhibition organiser.</p>
        </div>
      </div>
      <div className="flex items-center justify-center bg-white px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-mark.svg" alt="" className="h-9 w-9" />
            <span className="text-[20px] font-semibold">Eventra</span>
          </div>
          <h1 className="text-title font-semibold">Sign in</h1>
          <p className="mb-6 mt-1 text-body text-muted">Use your workspace account.</p>
          <Suspense><LoginForm /></Suspense>
        </div>
      </div>
    </div>
  );
}
