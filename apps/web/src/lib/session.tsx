"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, request } from "./api";

export type Role = "admin" | "analyst" | "manager" | "viewer";
export type Workspace = { id: string; slug: string; name: string; mode: "demo" | "live"; role: Role };
export type Me = {
  user: { id: string; email: string; display_name: string };
  workspaces: Workspace[];
  csrf_token: string;
  demo_mode: boolean;
};

// Mirrors server-side CAPS in services/api/app/deps.py. UI hides controls; the API enforces.
const CAPS: Record<string, Role[]> = {
  read: ["admin", "analyst", "manager", "viewer"],
  chat: ["admin", "analyst", "manager", "viewer"],
  write: ["admin", "analyst", "manager"],
  import: ["admin", "analyst"],
  review: ["admin", "analyst", "manager"],
  approve: ["admin", "manager"],
  admin: ["admin"],
};
export type Cap = keyof typeof CAPS;

export function roleCan(role: Role | undefined, cap: Cap): boolean {
  return !!role && CAPS[cap].includes(role);
}

type SessionCtx = {
  me: Me | null;
  loading: boolean;
  error: ApiError | null;
  ws: Workspace | null;
  slug: string;
  can: (cap: Cap) => boolean;
  switchWorkspace: (slug: string) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const Ctx = createContext<SessionCtx | null>(null);
const WS_KEY = "eventra.workspace";

function readStoredSlug(): string | null {
  try {
    return window.localStorage.getItem(WS_KEY);
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [slug, setSlug] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const r = await request<{ data: Me }>("/api/v1/auth/me");
      setMe(r.data);
      setError(null);
      const stored = readStoredSlug();
      const pick = r.data.workspaces.find((w) => w.slug === stored) ?? r.data.workspaces[0];
      setSlug(pick?.slug ?? "");
    } catch (e) {
      const err = e as ApiError;
      setMe(null);
      if (err.status === 401) router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      else setError(err);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void refresh();
    const onUnauth = () => router.replace("/login?expired=1");
    window.addEventListener("eventra:unauthenticated", onUnauth);
    return () => window.removeEventListener("eventra:unauthenticated", onUnauth);
  }, [refresh, router]);

  const ws = useMemo(() => me?.workspaces.find((w) => w.slug === slug) ?? null, [me, slug]);

  const switchWorkspace = useCallback(
    (s: string) => {
      try {
        window.localStorage.setItem(WS_KEY, s);
      } catch {
        /* storage unavailable */
      }
      qc.clear(); // never show one tenant's cached data in another
      setSlug(s);
      router.push("/dashboard");
    },
    [qc, router],
  );

  const logout = useCallback(async () => {
    try {
      await request("/api/v1/auth/logout", { method: "POST" });
    } finally {
      qc.clear();
      router.replace("/login");
    }
  }, [qc, router]);

  const value: SessionCtx = {
    me, loading, error, ws, slug,
    can: (cap) => roleCan(ws?.role, cap),
    switchWorkspace, refresh, logout,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession outside SessionProvider");
  return c;
}
