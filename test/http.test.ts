import { describe, expect, it } from "vitest";
import { createDiscordClient, DiscordApiError } from "../src/discord/http.js";
import { fakeDiscord, json, noSleep } from "./helpers.js";

const TOKEN = "fake.test.token";

/** Resolves to the error a promise rejects with, and fails the test if it resolves instead. */
const rejectionOf = (promise: Promise<unknown>): Promise<DiscordApiError> =>
  promise.then(
    () => {
      throw new Error("expected the request to fail");
    },
    (error: unknown) => error as DiscordApiError,
  );

describe("Discord HTTP client", () => {
  it("sends the bot token and a DiscordBot user agent", async () => {
    const { fetchFn, calls } = fakeDiscord({ "GET /users/@me": () => json({ id: "1" }) });
    await createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/users/@me");
    expect(calls[0]!.headers.get("authorization")).toBe(`Bot ${TOKEN}`);
    expect(calls[0]!.headers.get("user-agent")).toMatch(/^DiscordBot \(/);
  });

  it("adds query parameters and skips undefined ones", async () => {
    const { fetchFn, calls } = fakeDiscord({ "GET /channels/5/messages": () => json([]) });
    const client = createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep });
    await client.get("/channels/5/messages", { limit: 100, before: undefined });
    expect(calls[0]!.query.get("limit")).toBe("100");
    expect(calls[0]!.query.has("before")).toBe(false);
  });

  it("waits retry_after seconds on a 429 and then retries", async () => {
    let attempts = 0;
    const waits: number[] = [];
    const { fetchFn } = fakeDiscord({
      "GET /users/@me": () =>
        ++attempts === 1 ? json({ message: "You are being rate limited.", retry_after: 1.5, global: false }, 429) : json({ id: "1" }),
    });
    const client = createDiscordClient({ token: TOKEN, fetchFn, sleep: async (ms) => void waits.push(ms) });
    await expect(client.get("/users/@me")).resolves.toEqual({ id: "1" });
    expect(attempts).toBe(2);
    expect(waits).toEqual([1500]);
  });

  it("falls back to the Retry-After header when the body has no retry_after", async () => {
    let attempts = 0;
    const waits: number[] = [];
    const { fetchFn } = fakeDiscord({
      "GET /users/@me": () => (++attempts === 1 ? json({}, 429, { "retry-after": "2" }) : json({ id: "1" })),
    });
    await createDiscordClient({ token: TOKEN, fetchFn, sleep: async (ms) => void waits.push(ms) }).get("/users/@me");
    expect(waits).toEqual([2000]);
  });

  it("gives up after repeated 429s with a clear rate limit error", async () => {
    const { fetchFn, calls } = fakeDiscord({ "GET /users/@me": () => json({ retry_after: 0.1 }, 429) });
    const client = createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep });
    await expect(client.get("/users/@me")).rejects.toThrow(/rate limit/i);
    expect(calls.length).toBe(4);
  });

  it("does not wait for very long rate limits", async () => {
    const { fetchFn, calls } = fakeDiscord({ "GET /users/@me": () => json({ retry_after: 20, global: true }, 429) });
    await expect(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/users/@me")).rejects.toThrow(/20s/);
    expect(calls.length).toBe(1);
  });

  it("explains a bad token", async () => {
    const { fetchFn } = fakeDiscord({ "GET /users/@me": () => json({ message: "401: Unauthorized", code: 0 }, 401) });
    const error = await rejectionOf(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/users/@me"));
    expect(error).toBeInstanceOf(DiscordApiError);
    expect(error.status).toBe(401);
    expect(error.message).toMatch(/DISCORD_TOKEN/);
  });

  it("explains a missing permission", async () => {
    const { fetchFn } = fakeDiscord({ "POST /channels/5/messages": () => json({ message: "Missing Permissions", code: 50013 }, 403) });
    const error = await rejectionOf(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).post("/channels/5/messages", {}));
    expect(error.message).toMatch(/permission/i);
    expect(error.code).toBe(50013);
  });

  it("explains missing access to a channel", async () => {
    const { fetchFn } = fakeDiscord({ "GET /channels/5/messages": () => json({ message: "Missing Access", code: 50001 }, 403) });
    await expect(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/channels/5/messages")).rejects.toThrow(/cannot see/i);
  });

  it("explains an unknown channel", async () => {
    const { fetchFn } = fakeDiscord({ "GET /channels/5": () => json({ message: "Unknown Channel", code: 10003 }, 404) });
    await expect(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/channels/5")).rejects.toThrow(/unknown channel/i);
  });

  it("never puts the token in an error message", async () => {
    const { fetchFn } = fakeDiscord({ "GET /users/@me": () => json({ message: "boom" }, 500) });
    const error = await rejectionOf(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/users/@me"));
    expect(String(error.message)).not.toContain(TOKEN);
  });

  it("retries a read after a server error", async () => {
    let attempts = 0;
    const { fetchFn } = fakeDiscord({ "GET /users/@me": () => (++attempts === 1 ? json({}, 503) : json({ id: "1" })) });
    await expect(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/users/@me")).resolves.toEqual({ id: "1" });
  });

  it("never resends a message after a server error, since it may already have been posted", async () => {
    const { fetchFn, calls } = fakeDiscord({ "POST /channels/5/messages": () => json({ message: "Internal Server Error" }, 500) });
    await rejectionOf(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).post("/channels/5/messages", { content: "hi" }));
    expect(calls).toHaveLength(1);
  });

  it("retries a rate-limited message, since Discord rejected it before posting", async () => {
    let attempts = 0;
    const { fetchFn } = fakeDiscord({
      "POST /channels/5/messages": () => (++attempts === 1 ? json({ retry_after: 0.5 }, 429) : json({ id: "9" })),
    });
    await createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).post("/channels/5/messages", {});
    expect(attempts).toBe(2);
  });

  it("gives every request a timeout and explains when Discord does not answer", async () => {
    let signal: AbortSignal | undefined;
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }) as unknown as typeof fetch;
    const error = await rejectionOf(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/users/@me"));
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(error.message).toMatch(/did not respond/i);
  });

  it("warns that a timed-out message may already have been posted", async () => {
    const fetchFn = (async () => {
      throw new DOMException("timeout", "TimeoutError");
    }) as unknown as typeof fetch;
    const error = await rejectionOf(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).post("/channels/5/messages", {}));
    expect(error.message).toMatch(/may have been delivered/i);
  });

  it("maps a timeout while reading the response body to a readable error", async () => {
    const fetchFn = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => {
          throw new DOMException("timeout", "TimeoutError");
        },
      }) as unknown as Response) as unknown as typeof fetch;
    const error = await rejectionOf(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).get("/users/@me"));
    expect(error).toBeInstanceOf(DiscordApiError);
    expect(error.message).toMatch(/did not respond/i);
  });

  it("returns undefined for 204 No Content", async () => {
    const { fetchFn } = fakeDiscord({ "PUT /x": () => json(null, 204) });
    await expect(createDiscordClient({ token: TOKEN, fetchFn, sleep: noSleep }).put("/x")).resolves.toBeUndefined();
  });
});
