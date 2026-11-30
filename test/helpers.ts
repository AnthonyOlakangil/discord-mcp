import type { ApiMessage } from "../src/discord/types.js";

export interface RecordedCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}

type Handler = (call: RecordedCall) => Response | Promise<Response>;

/** A tiny fake of the Discord REST API: routes "METHOD /path" to handlers and records every call. */
export function fakeDiscord(routes: Record<string, Handler>) {
  const calls: RecordedCall[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api\/v10/, "");
    const method = (init?.method ?? "GET").toUpperCase();
    const call: RecordedCall = {
      method,
      path,
      query: url.searchParams,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    const handler = routes[`${method} ${path}`];
    if (!handler) return json({ message: "Unknown route", code: 0 }, 404);
    return handler(call);
  };
  return { fetchFn: fetchFn as typeof fetch, calls };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export const noSleep = async () => {};

// Made-up fixture IDs. Snowflakes encode a timestamp, so these are built from times.
const DISCORD_EPOCH = 1420070400000n;
export function idAt(ms: number, increment = 0): string {
  return (((BigInt(ms) - DISCORD_EPOCH) << 22n) + BigInt(increment)).toString();
}

export const NOW = Date.parse("2026-01-15T18:00:00Z");
export const GUILD_ID = idAt(Date.parse("2024-01-01T00:00:00Z"), 1);
export const CHANNEL_ID = idAt(Date.parse("2024-01-01T00:00:00Z"), 2);
export const OTHER_CHANNEL_ID = idAt(Date.parse("2024-01-01T00:00:00Z"), 3);
export const THREAD_ID = idAt(Date.parse("2025-06-01T00:00:00Z"), 4);

export function message(overrides: Partial<ApiMessage> & { id: string }): ApiMessage {
  return {
    channel_id: CHANNEL_ID,
    type: 0,
    content: "Deploy finished on staging",
    timestamp: new Date(Number((BigInt(overrides.id) >> 22n) + DISCORD_EPOCH)).toISOString(),
    edited_timestamp: null,
    author: { id: "100000000000000001", username: "sam_dev", global_name: "Sam", bot: false },
    attachments: [],
    embeds: [],
    ...overrides,
  };
}

/** n messages one minute apart, oldest first, ending at `endMs`. */
export function messagesEndingAt(endMs: number, n: number, channelId = CHANNEL_ID): ApiMessage[] {
  return Array.from({ length: n }, (_, i) =>
    message({ id: idAt(endMs - (n - 1 - i) * 60_000), channel_id: channelId, content: `message ${i + 1}` }),
  );
}

/** Behaves like GET /channels/{id}/messages: newest first, honors before/after/limit. */
export function messagesRoute(all: ApiMessage[]): Handler {
  return ({ query }) => {
    const limit = Number(query.get("limit") ?? 50);
    const before = query.get("before");
    const after = query.get("after");
    const sorted = [...all].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    let page: ApiMessage[];
    if (after) {
      page = sorted.filter((m) => BigInt(m.id) > BigInt(after)).slice(0, limit);
    } else {
      const pool = before ? sorted.filter((m) => BigInt(m.id) < BigInt(before)) : sorted;
      page = pool.slice(-limit);
    }
    return json([...page].reverse());
  };
}
