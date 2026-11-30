import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createDiscordClient } from "../src/discord/http.js";
import { createServer, UNTRUSTED_NOTICE } from "../src/server.js";
import {
  CHANNEL_ID, GUILD_ID, OTHER_CHANNEL_ID, THREAD_ID,
  fakeDiscord, idAt, json, messagesEndingAt, messagesRoute, noSleep, NOW,
} from "./helpers.js";

const MESSAGE_ID = idAt(NOW - 60_000);

async function start(options: { writeChannelIds?: ReadonlySet<string>; routes?: Parameters<typeof fakeDiscord>[0] } = {}) {
  const base = fakeDiscord({
    "GET /users/@me/guilds": () => json([{ id: GUILD_ID, name: "Test Server" }]),
    [`GET /guilds/${GUILD_ID}/channels`]: () =>
      json([
        { id: CHANNEL_ID, type: 0, name: "general", position: 1, last_message_id: MESSAGE_ID },
        { id: OTHER_CHANNEL_ID, type: 2, name: "voice", position: 2 },
      ]),
    [`GET /guilds/${GUILD_ID}/threads/active`]: () =>
      json({ threads: [{ id: THREAD_ID, type: 11, name: "release-1.2", parent_id: CHANNEL_ID, guild_id: GUILD_ID }] }),
    [`GET /channels/${CHANNEL_ID}`]: () => json({ id: CHANNEL_ID, type: 0, name: "general", guild_id: GUILD_ID }),
    [`GET /channels/${CHANNEL_ID}/messages`]: messagesRoute(messagesEndingAt(NOW - 60_000, 5)),
    [`POST /channels/${CHANNEL_ID}/messages`]: ({ body }) =>
      json({ id: "555555555555555555", channel_id: CHANNEL_ID, ...(body as object) }),
    [`PUT /channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions/${encodeURIComponent("👍")}/@me`]: () => json(null, 204),
    [`PUT /channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions/${encodeURIComponent("shipit:123456789012345678")}/@me`]: () => json(null, 204),
    ...options.routes,
  });
  const discord = createDiscordClient({ token: "t", fetchFn: base.fetchFn, sleep: noSleep });
  const server = createServer({ discord, writeChannelIds: options.writeChannelIds, now: () => NOW });
  const client = new Client({ name: "test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { type: string; text: string }[])[0]!.text;
    return { isError: result.isError === true, text };
  };
  return { client, call, calls: base.calls };
}

const payload = (text: string) => JSON.parse(text.slice(text.indexOf("\n") + 1));

describe("tool list", () => {
  it("exposes four read tools and three write tools with the right hints", async () => {
    const { client } = await start();
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(Object.keys(byName).sort()).toEqual(
      ["add_reaction", "catch_up", "list_channels", "list_servers", "read_messages", "reply_to_message", "send_message"],
    );
    for (const name of ["list_servers", "list_channels", "read_messages", "catch_up"]) {
      expect(byName[name]!.annotations?.readOnlyHint).toBe(true);
    }
    for (const name of ["send_message", "reply_to_message", "add_reaction"]) {
      expect(byName[name]!.annotations?.readOnlyHint).toBe(false);
      expect(byName[name]!.description).toMatch(/explicitly asks/i);
    }
  });
});

describe("read tools", () => {
  it("label results as untrusted content", async () => {
    const { call } = await start();
    const { text } = await call("read_messages", { channel_id: CHANNEL_ID, limit: 5 });
    expect(text.startsWith(UNTRUSTED_NOTICE)).toBe(true);
    expect(payload(text).messages).toHaveLength(5);
  });

  it("list servers", async () => {
    const { call } = await start();
    expect(payload((await call("list_servers")).text)).toEqual([{ id: GUILD_ID, name: "Test Server" }]);
  });

  it("list text channels and active threads, not voice channels", async () => {
    const { call } = await start();
    const result = payload((await call("list_channels", { server_id: GUILD_ID })).text);
    expect(result.channels.map((c: { id: string }) => c.id)).toEqual([CHANNEL_ID]);
    expect(result.active_threads).toEqual([{ id: THREAD_ID, name: "release-1.2", parent: "#general" }]);
  });

  it("name a forum channel as the parent of its posts", async () => {
    const FORUM_ID = idAt(NOW - 86_400_000, 7);
    const { call } = await start({
      routes: {
        [`GET /guilds/${GUILD_ID}/channels`]: () => json([{ id: FORUM_ID, type: 15, name: "help-forum", position: 1 }]),
        [`GET /guilds/${GUILD_ID}/threads/active`]: () =>
          json({ threads: [{ id: THREAD_ID, type: 11, name: "build fails on arm64", parent_id: FORUM_ID }] }),
      },
    });
    const result = payload((await call("list_channels", { server_id: GUILD_ID })).text);
    expect(result.active_threads[0].parent).toBe("#help-forum");
  });

  it("catch up over a time window", async () => {
    const { call } = await start();
    const result = payload((await call("catch_up", { hours: 2 })).text);
    expect(result.total_messages).toBe(5);
  });

  it("reject a channel ID sent as a number, since large IDs lose precision", async () => {
    const { call } = await start();
    const result = await call("read_messages", { channel_id: Number("123456789012345678") });
    expect(result.isError).toBe(true);
  });

  it("return Discord errors as readable tool errors", async () => {
    const { call } = await start({
      routes: { [`GET /channels/${CHANNEL_ID}/messages`]: () => json({ message: "Unknown Channel", code: 10003 }, 404) },
    });
    const result = await call("read_messages", { channel_id: CHANNEL_ID });
    expect(result).toEqual({ isError: true, text: expect.stringMatching(/unknown channel/i) });
  });
});

describe("write tools", () => {
  it("send messages with every mention type suppressed", async () => {
    const { call, calls } = await start();
    const result = await call("send_message", { channel_id: CHANNEL_ID, content: "@everyone standup moved to 10" });
    expect(result.isError).toBe(false);
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ content: "@everyone standup moved to 10", allowed_mentions: { parse: [] } });
    expect(result.text).toMatch(/555555555555555555/);
  });

  it("reply without pinging the author by default", async () => {
    const { call, calls } = await start();
    await call("reply_to_message", { channel_id: CHANNEL_ID, message_id: MESSAGE_ID, content: "On it" });
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({
      content: "On it",
      message_reference: { message_id: MESSAGE_ID, fail_if_not_exists: true },
      allowed_mentions: { parse: [], replied_user: false },
    });
  });

  it("ping the author only when asked", async () => {
    const { call, calls } = await start();
    await call("reply_to_message", { channel_id: CHANNEL_ID, message_id: MESSAGE_ID, content: "On it", ping_author: true });
    expect((calls.find((c) => c.method === "POST")!.body as { allowed_mentions: unknown }).allowed_mentions).toEqual({
      parse: [],
      replied_user: true,
    });
  });

  it("react with a Unicode emoji", async () => {
    const { call, calls } = await start();
    const result = await call("add_reaction", { channel_id: CHANNEL_ID, message_id: MESSAGE_ID, emoji: "👍" });
    expect(result.isError).toBe(false);
    expect(calls.at(-1)!.method).toBe("PUT");
  });

  it("react with a custom emoji written as <:name:id>", async () => {
    const { call } = await start();
    const result = await call("add_reaction", { channel_id: CHANNEL_ID, message_id: MESSAGE_ID, emoji: "<:shipit:123456789012345678>" });
    expect(result.isError).toBe(false);
  });

  it("reject an emoji that is not an emoji, such as a path segment", async () => {
    const { call, calls } = await start();
    for (const emoji of ["..", ".", "hello", "a/b"]) {
      const result = await call("add_reaction", { channel_id: CHANNEL_ID, message_id: MESSAGE_ID, emoji });
      expect(result.isError).toBe(true);
    }
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("accept keycap and flag emoji", async () => {
    const { call } = await start({
      routes: {
        [`PUT /channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions/${encodeURIComponent("1️⃣")}/@me`]: () => json(null, 204),
        [`PUT /channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions/${encodeURIComponent("🇺🇸")}/@me`]: () => json(null, 204),
      },
    });
    for (const emoji of ["1️⃣", "🇺🇸"]) {
      expect((await call("add_reaction", { channel_id: CHANNEL_ID, message_id: MESSAGE_ID, emoji })).isError).toBe(false);
    }
  });

  it("reject a blank message", async () => {
    const { call, calls } = await start();
    expect((await call("send_message", { channel_id: CHANNEL_ID, content: "   " })).isError).toBe(true);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("refuse writes outside DISCORD_WRITE_CHANNEL_IDS without calling Discord", async () => {
    const { call, calls } = await start({ writeChannelIds: new Set([OTHER_CHANNEL_ID]) });
    const result = await call("send_message", { channel_id: CHANNEL_ID, content: "hi" });
    expect(result).toEqual({ isError: true, text: expect.stringMatching(/DISCORD_WRITE_CHANNEL_IDS/) });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("reject messages longer than Discord's 2000 character limit", async () => {
    const { call } = await start();
    const result = await call("send_message", { channel_id: CHANNEL_ID, content: "x".repeat(2001) });
    expect(result.isError).toBe(true);
  });
});
