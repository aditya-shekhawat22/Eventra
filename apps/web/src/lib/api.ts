// Same-origin API client. FastAPI owns auth; we send the session cookie automatically and echo
// the CSRF cookie in a header on mutations (double-submit, also bound to the server session).

export type FieldErrors = Record<string, string>;

export class ApiError extends Error {
  status: number;
  code: string;
  fieldErrors: FieldErrors;
  requestId?: string;
  constructor(status: number, code: string, message: string, fieldErrors: FieldErrors = {}, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.requestId = requestId;
  }
}

export type Query = Record<string, string | number | boolean | null | undefined | (string | number)[]>;

export function qs(q?: Query): string {
  if (!q) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) {
      if (v.length) p.set(k, v.join(","));
    } else p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function csrfToken(): string {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(/(?:^|;\s*)er_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

export async function parseError(res: Response): Promise<ApiError> {
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON */
  }
  const e = body?.error ?? body ?? {};
  const fallback =
    res.status === 401 ? "Your session has expired. Please sign in again." :
    res.status === 403 ? "You don't have permission to do this." :
    res.status === 404 ? "Not found, or you don't have access." :
    res.status === 429 ? "Too many requests or budget exhausted. Try again later." :
    res.status >= 500 ? "The server hit an error. Try again." : `Request failed (${res.status})`;
  return new ApiError(res.status, e.code ?? "error", e.message ?? fallback, e.field_errors ?? {}, e.request_id);
}

type Opts = { method?: string; body?: unknown; query?: Query; signal?: AbortSignal; form?: FormData; idempotencyKey?: string };

export async function request<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") headers["X-CSRF-Token"] = csrfToken();
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(path + qs(opts.query), { method, headers, body, credentials: "same-origin", signal: opts.signal });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "network_error", "Can't reach the Eventra API. Check that the backend is running.");
  }
  if (!res.ok) {
    const e = await parseError(res);
    if (res.status === 401 && typeof window !== "undefined" && !path.includes("/auth/")) {
      window.dispatchEvent(new CustomEvent("eventra:unauthenticated"));
    }
    throw e;
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  return (ct.includes("application/json") ? res.json() : res.text()) as Promise<T>;
}

export const wsPath = (slug: string, path: string) => `/api/v1/workspaces/${encodeURIComponent(slug)}${path}`;

/** Download an authenticated file through the API (object keys are never exposed). */
export async function download(path: string, fallbackName: string, query?: Query) {
  const res = await fetch(path + qs(query), { credentials: "same-origin" });
  if (!res.ok) throw await parseError(res);
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") ?? "";
  const name = /filename="?([^"]+)"?/.exec(cd)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}
