import { log } from "../log.js";

const API_BASE = "https://discord.com/api/v10";
const USER_AGENT = "DiscordBot (https://github.com/AnthonyOlakangil/discord-mcp, 1.0.0)";
const MAX_RETRIES = 3;
const MAX_RATE_LIMIT_WAIT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 15_000;
const SERVER_ERROR_WAIT_MS = 1_000;

type Query = Record<string, string | number | undefined>;

export class DiscordApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
  ) {
    super(message);
    this.name = "DiscordApiError";
  }
}

export interface DiscordClient {
  get<T>(path: string, query?: Query): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  put(path: string): Promise<void>;
}

export interface DiscordClientOptions {
  token: string;
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createDiscordClient({ token, fetchFn = fetch, sleep = defaultSleep }: DiscordClientOptions): DiscordClient {
  async function request<T>(method: string, path: string, query?: Query, body?: unknown): Promise<T> {
    const url = buildUrl(path, query);
    const headers: Record<string, string> = { Authorization: `Bot ${token}`, "User-Agent": USER_AGENT };
    if (body !== undefined) headers["Content-Type"] = "application/json";

    for (let attempt = 0; ; attempt++) {
      const response = await guardNetwork(method, () =>
        fetchFn(url, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }),
      );
      if (response.ok) {
        return (response.status === 204 ? undefined : await guardNetwork(method, () => response.json())) as T;
      }

      const payload = await readJson(response);
      // A 429 means Discord rejected the request, so retrying is always safe. After a 5xx a POST may already
      // have gone through, so only reads and idempotent PUTs are retried; a message is never sent twice.
      const retryable = response.status === 429 || (response.status >= 500 && method !== "POST");
      if (!retryable || attempt >= MAX_RETRIES) throw toApiError(response.status, payload, method, path);

      const waitMs = response.status === 429 ? rateLimitWait(response, payload) : SERVER_ERROR_WAIT_MS;
      if (waitMs > MAX_RATE_LIMIT_WAIT_MS) {
        throw new DiscordApiError(
          `Discord rate limit: asked to wait ${Math.ceil(waitMs / 1000)}s, which is too long. Try again later.`,
          429,
        );
      }
      log("warn", `HTTP ${response.status} on ${method} ${path}; retrying in ${waitMs}ms`);
      await sleep(waitMs);
    }
  }

  return {
    get: (path, query) => request("GET", path, query),
    post: (path, body) => request("POST", path, undefined, body),
    put: (path) => request("PUT", path),
  };
}

/** Turns timeouts and connection failures (while sending or reading the body) into readable errors. */
async function guardNetwork<T>(method: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    // A write that timed out may still have reached Discord, so don't invite a blind retry.
    const advice = method === "POST" ? "The message may have been delivered; check the channel before trying again." : "Try again shortly.";
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new DiscordApiError(`Discord did not respond within ${REQUEST_TIMEOUT_MS / 1000}s. ${advice}`, 0);
    }
    throw new DiscordApiError(`Could not reach Discord: ${error instanceof Error ? error.message : String(error)}. ${advice}`, 0);
  }
}

function buildUrl(path: string, query?: Query): string {
  const url = new URL(API_BASE + path);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

async function readJson(response: Response): Promise<{ message?: string; code?: number; retry_after?: number }> {
  try {
    return (await response.json()) as { message?: string; code?: number; retry_after?: number };
  } catch {
    return {};
  }
}

function rateLimitWait(response: Response, payload: { retry_after?: number }): number {
  const seconds = payload.retry_after ?? Number(response.headers.get("retry-after") ?? 1);
  return Math.ceil(seconds * 1000);
}

// Discord JSON error codes: https://discord.com/developers/docs/topics/opcodes-and-status-codes#json
const ERROR_HINTS: Record<number, string> = {
  10003: "Unknown channel: no channel with that ID is visible to the bot. Use list_channels to find valid IDs.",
  10004: "Unknown server: the bot is not in a server with that ID. Use list_servers to find valid IDs.",
  10008: "Unknown message: no message with that ID in this channel.",
  10014: "Unknown emoji: use a Unicode emoji or a custom emoji from a server the bot is in, as name:id.",
  50001: "Missing access: the bot cannot see this channel. Give its role the View Channel permission there.",
  50013: "Missing permission: the bot's role lacks a permission this action needs (for example Send Messages, Read Message History or Add Reactions).",
  50035: "Discord rejected the request as invalid.",
};

function toApiError(status: number, payload: { message?: string; code?: number }, method: string, path: string): DiscordApiError {
  const hint = payload.code !== undefined ? ERROR_HINTS[payload.code] : undefined;
  if (hint) return new DiscordApiError(hint, status, payload.code);
  if (status === 401) {
    return new DiscordApiError(
      "Discord rejected the bot token (HTTP 401). Check DISCORD_TOKEN in .env, or reset the token in the Developer Portal.",
      status,
      payload.code,
    );
  }
  if (status === 429) return new DiscordApiError("Discord rate limit: still limited after several retries. Try again shortly.", status);
  const detail = payload.message ? `: ${payload.message}` : "";
  return new DiscordApiError(`Discord API error ${status} on ${method} ${path}${detail}`, status, payload.code);
}
