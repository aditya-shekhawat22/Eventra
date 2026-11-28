"use client";

import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import clsx from "clsx";

type Toast = { id: number; tone: "ok" | "error" | "info"; title: string; body?: string };
const Ctx = createContext<{ push: (t: Omit<Toast, "id">) => void } | null>(null);
let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq;
    setItems((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(() => dismiss(id), t.tone === "error" ? 8000 : 4500);
  }, [dismiss]);
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} role={t.tone === "error" ? "alert" : "status"}
            className={clsx("pointer-events-auto flex gap-3 rounded-lg border bg-white px-4 py-3 shadow-pop",
              t.tone === "error" ? "border-danger/30" : t.tone === "ok" ? "border-ok/30" : "border-line")}>
            {t.tone === "ok" ? <CheckCircle2 className="h-5 w-5 shrink-0 text-ok" aria-hidden /> : t.tone === "error" ? <XCircle className="h-5 w-5 shrink-0 text-danger" aria-hidden /> : <Info className="h-5 w-5 shrink-0 text-brand" aria-hidden />}
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold text-ink">{t.title}</p>
              {t.body && <p className="mt-0.5 text-label text-muted">{t.body}</p>}
            </div>
            <button aria-label="Dismiss notification" onClick={() => dismiss(t.id)} className="text-muted hover:text-ink focus-ring rounded"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useToast outside ToastProvider");
  return {
    ok: (title: string, body?: string) => c.push({ tone: "ok", title, body }),
    error: (title: string, body?: string) => c.push({ tone: "error", title, body }),
    info: (title: string, body?: string) => c.push({ tone: "info", title, body }),
  };
}
