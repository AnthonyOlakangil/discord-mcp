import { describe, expect, it } from "vitest";
import { catchUp } from "../src/discord/catchup.js";
import { createDiscordClient } from "../src/discord/http.js";
import { snowflakeFromTime } from "../src/discord/snowflake.js";
import {
  CHANNEL_ID, GUILD_ID, OTHER_CHANNEL_ID, THREAD_ID,
  fakeDiscord, idAt, json, messagesEndingAt, messagesRoute, noSleep, NOW,
} from "./helpers.js";

const HOUR = 3_600_000;
const CATEGORY_ID = idAt(Date.parse("2024-01-01T00:00:00Z"), 9);

function setup(overrides: Record<string, Parameters<typeof fakeDiscord>[0][string]> = {}) {
  const recent = messagesEndingAt(NOW - 5 * 60_000, 30); // last 30 minutes, ends 5 min ago
  const older = messagesEndingAt(NOW - 5 * HOUR, 10); // all outside a 3h window
  const thread = messagesEndingAt(NOW - 60_000, 3, THREAD_ID);
  const fake = fakeDiscord({
    "GET /users/@me/guilds": () => json([{ id: GUILD_ID, name: "Test Server" }]),
    [`GET /guilds/${GUILD_ID}/channels`]: () =>
      json([
        { id: CATEGORY_ID, type: 4, name: "Platform Team", position: 0 },
        { id: CHANNEL_ID, type: 0, name: "general", parent_id: CATEGORY_ID, position: 1, last_message_id: recent.at(-1)!.id },
        { id: OTHER_CHANNEL_ID, type: 0, name: "quiet", position: 2, last_message_id: older.at(-1)!.id },
        { id: "999", type: 2, name: "voice", position: 3 },
      ]),
    [`GET /guilds/${GUILD_ID}/threads/active`]: () =>
      json({ threads: [{ id: THREAD_ID, type: 11, name: "release-1.2", parent_id: CHANNEL_ID, guild_id: GUILD_ID, last_message_id: thread.at(-1)!.id }] }),
    [`GET /channels/${CHANNEL_ID}/messages`]: messagesRoute([...older, ...recent]),
    [`GET /channels/${OTHER_CHANNEL_ID}/messages`]: messagesRoute(older),
    [`GET /channels/${THREAD_ID}/messages`]: messagesRoute(thread),
    [`GET /channels/${CHANNEL_ID}`]: () => json({ id: CHANNEL_ID, type: 0, name: "general", guild_id: GUILD_ID, last_message_id: recent.at(-1)!.id }),
    ...overrides,
  });
  return { ...fake, client: createDiscordClient({ token: "t", fetchFn: fake.fetchFn, sleep: noSleep }) };
}

describe("catchUp", () => {
  it("returns messages from the time window, grouped by channel, oldest first", async () => {
    const { client } = setup();
    const result = await catchUp(client, { hours: 3, maxMessages: 300, now: NOW });
    const general = result.channels.find((c) => c.id === CHANNEL_ID)!;
    expect(general.name).toBe("#general");
    expect(general.category).toBe("Platform Team");
    expect(general.messages).toHaveLength(30);
    expect(general.messages[0]!.content).toBe("message 1");
    expect(result.window.from).toBe(new Date(NOW - 3 * HOUR).toISOString());
    expect(result.total_messages).toBe(33);
    expect(result.truncated).toBe(false);
  });

  it("leaves out messages older than the window start", async () => {
    const { client } = setup();
    const result = await catchUp(client, { hours: 3, maxMessages: 300, now: NOW });
    const start = BigInt(snowflakeFromTime(NOW - 3 * HOUR));
    const ids = result.channels.flatMap((c) => c.messages.map((m) => BigInt(m.id)));
    expect(ids.every((id) => id > start)).toBe(true);
  });

  it("skips channels with no activity in the window without fetching them", async () => {
    const { client, calls } = setup();
    const result = await catchUp(client, { hours: 3, maxMessages: 300, now: NOW });
    expect(result.channels.map((c) => c.id)).not.toContain(OTHER_CHANNEL_ID);
    expect(calls.some((c) => c.path === `/channels/${OTHER_CHANNEL_ID}/messages`)).toBe(false);
    expect(result.quiet_channels).toBe(1);
  });

  it("includes active threads and names their parent channel", async () => {
    const { client } = setup();
    const result = await catchUp(client, { hours: 3, maxMessages: 300, now: NOW });
    const thread = result.channels.find((c) => c.id === THREAD_ID)!;
    expect(thread.name).toBe("release-1.2");
    expect(thread.thread_in).toBe("#general");
    expect(thread.messages).toHaveLength(3);
  });

  it("keeps only the newest messages across channels and says it truncated", async () => {
    const { client } = setup();
    const result = await catchUp(client, { hours: 3, maxMessages: 10, now: NOW });
    expect(result.total_messages).toBe(10);
    expect(result.truncated).toBe(true);
    expect(result.note).toMatch(/truncated/i);
    expect(result.channels.find((c) => c.id === THREAD_ID)!.messages).toHaveLength(3);
  });

  it("skips channels the bot cannot read and reports why", async () => {
    const { client } = setup({
      [`GET /channels/${CHANNEL_ID}/messages`]: () => json({ message: "Missing Access", code: 50001 }, 403),
    });
    const result = await catchUp(client, { hours: 3, maxMessages: 300, now: NOW });
    expect(result.skipped).toEqual([{ id: CHANNEL_ID, name: "#general", reason: expect.stringMatching(/cannot see/i) }]);
    expect(result.channels.map((c) => c.id)).toEqual([THREAD_ID]);
  });

  it("limits the catch-up to the given channels plus their active threads", async () => {
    const { client, calls } = setup();
    const result = await catchUp(client, { hours: 3, maxMessages: 300, now: NOW, channelIds: [CHANNEL_ID] });
    expect(result.channels.map((c) => c.id).sort()).toEqual([CHANNEL_ID, THREAD_ID].sort());
    expect(calls.some((c) => c.path === "/users/@me/guilds")).toBe(false);
  });

  it("limits the catch-up to one server", async () => {
    const { client, calls } = setup();
    await catchUp(client, { hours: 3, maxMessages: 300, now: NOW, serverId: GUILD_ID });
    expect(calls.some((c) => c.path === "/users/@me/guilds")).toBe(false);
  });
});
