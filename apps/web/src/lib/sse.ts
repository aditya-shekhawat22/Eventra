import { csrfToken, parseError } from "./api";

export type SseEvent = { event: string; data: any };

/** Parse a text/event-stream body. Exported for unit tests. */
export function parseSseChunk(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const parts = buffer.split(/\r?\n\r?\n/);
  const rest = parts.pop() ?? "";
  for (const block of parts) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (!data.length) continue;
    const raw = data.join("\n");
    let parsed: any = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      /* plain text */
    }
    events.push({ event, data: parsed });
  }
  return { events, rest };
}

/** POST and consume an SSE stream (EventSource can't POST or send CSRF headers). */
export async function postStream(path: string, body: unknown, onEvent: (e: SseEvent) => void, signal: AbortSignal) {
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", "X-CSRF-Token": csrfToken() },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw await parseError(res);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const { events, rest } = parseSseChunk(buf);
    buf = rest;
    events.forEach(onEvent);
  }
  if (buf.trim()) parseSseChunk(buf + "\n\n").events.forEach(onEvent);
}
