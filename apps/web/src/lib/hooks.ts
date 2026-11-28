"use client";

import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { request, wsPath, type ApiError, type Query } from "./api";
import { useSession } from "./session";

export type Envelope<T> = { data: T; meta?: { next_cursor?: string | null; total?: number; limit?: number } & Record<string, any> };

/** Workspace-scoped GET. Query key includes the workspace slug so tenants never share cache. */
export function useWsQuery<T = any>(path: string | null, query?: Query, opts?: Partial<UseQueryOptions<Envelope<T>, ApiError>>) {
  const { slug } = useSession();
  return useQuery<Envelope<T>, ApiError>({
    queryKey: ["ws", slug, path, query ?? {}],
    queryFn: ({ signal }) => request<Envelope<T>>(wsPath(slug, path!), { query, signal }),
    enabled: !!slug && !!path && (opts?.enabled ?? true),
    ...opts,
  });
}

/** Workspace-scoped mutation that invalidates the workspace cache on success. */
export function useWsMutation<TBody = any, TRes = any>(
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  path: string | ((b: TBody) => string),
  opts?: { onSuccess?: (r: TRes, b: TBody) => void; invalidate?: boolean },
) {
  const { slug } = useSession();
  const qc = useQueryClient();
  return useMutation<TRes, ApiError, TBody>({
    mutationFn: (b) => {
      const p = typeof path === "function" ? path(b) : path;
      return request<TRes>(wsPath(slug, p), { method, body: method === "DELETE" ? undefined : (b ?? {}) });
    },
    onSuccess: (r, b) => {
      if (opts?.invalidate !== false) void qc.invalidateQueries({ queryKey: ["ws", slug] });
      opts?.onSuccess?.(r, b);
    },
  });
}

export function useDebounced<T>(v: T, ms = 300): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

/** Poll a job until it reaches a terminal state. */
export function useJob(jobId: string | null | undefined) {
  return useWsQuery<any>(jobId ? `/jobs/${jobId}` : null, undefined, {
    refetchInterval: (q) => {
      const s = q.state.data?.data?.status;
      return s && ["succeeded", "failed", "cancelled"].includes(s) ? false : 1500;
    },
  });
}

/** URL-synced filter state (shareable, survives reload). */
export function useUrlFilters<T extends Record<string, string>>(defaults: T) {
  const read = useCallback((): T => {
    if (typeof window === "undefined") return defaults;
    const p = new URLSearchParams(window.location.search);
    const out = { ...defaults };
    for (const k of Object.keys(defaults)) {
      const v = p.get(k);
      if (v !== null) (out as any)[k] = v;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [f, setF] = useState<T>(defaults);
  useEffect(() => setF(read()), [read]);
  const update = useCallback((patch: Partial<T>) => {
    setF((prev) => {
      const next = { ...prev, ...patch } as T;
      const p = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(next)) {
        if (v) p.set(k, v as string);
        else p.delete(k);
      }
      const s = p.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${s ? `?${s}` : ""}`);
      return next;
    });
  }, []);
  const reset = useCallback(() => update(Object.fromEntries(Object.keys(defaults).map((k) => [k, ""])) as Partial<T>), [defaults, update]);
  return [f, update, reset] as const;
}
