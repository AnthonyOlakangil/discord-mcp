import { describe, expect, it } from "vitest";
import { createDiscordClient } from "../src/discord/http.js";
import { fetchMessagesSince, fetchRecentMessages } from "../src/discord/messages.js";
import { CHANNEL_ID, fakeDiscord, idAt, messagesEndingAt, messagesRoute, noSleep, NOW } from "./helpers.js";

const route = `GET /channels/${CHANNEL_ID}/messages`;

function clientWith(all = messagesEndingAt(NOW, 250)) {
  const fake = fakeDiscord({ [route]: messagesRoute(all) });
  return { ...fake, client: createDiscordClient({ token: "t", fetchFn: fake.fetchFn, sleep: noSleep }) };
}

describe("fetchRecentMessages", () => {
  it("pages backwards past Discord's 100-message limit and returns oldest first", async () => {
    const { client, calls } = clientWith();
    const messages = await fetchRecentMessages(client, CHANNEL_ID, { limit: 230 });
    expect(messages).toHaveLength(230);
    expect(messages[0]!.content).toBe("message 21");
    expect(messages.at(-1)!.content).toBe("message 250");
    expect(calls.map((c) => c.query.get("limit"))).toEqual(["100", "100", "30"]);
    expect(calls.every((c) => Number(c.query.get("limit")) <= 100)).toBe(true);
  });

  it("stops early when the channel runs out of messages", async () => {
    const { client, calls } = clientWith(messagesEndingAt(NOW, 30));
    const messages = await fetchRecentMessages(client, CHANNEL_ID, { limit: 200 });
    expect(messages).toHaveLength(30);
    expect(calls).toHaveLength(1);
  });

  it("starts before a given message ID", async () => {
    const all = messagesEndingAt(NOW, 50);
    const { client } = clientWith(all);
    const messages = await fetchRecentMessages(client, CHANNEL_ID, { limit: 5, before: all[10]!.id });
    expect(messages.map((m) => m.content)).toEqual(["message 6", "message 7", "message 8", "message 9", "message 10"]);
  });
});

describe("fetchMessagesSince", () => {
  it("pages forward from a snowflake and returns oldest first", async () => {
    const { client, calls } = clientWith();
    const result = await fetchMessagesSince(client, CHANNEL_ID, idAt(NOW - 150 * 60_000), 1000);
    expect(result.messages).toHaveLength(150);
    expect(result.messages[0]!.content).toBe("message 101");
    expect(result.truncated).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it("marks the result truncated when the cap is reached", async () => {
    const { client } = clientWith();
    const result = await fetchMessagesSince(client, CHANNEL_ID, idAt(NOW - 200 * 60_000), 120);
    expect(result.messages).toHaveLength(120);
    expect(result.truncated).toBe(true);
    // Keeps the most recent messages so the catch-up reaches the present.
    expect(result.messages.at(-1)!.content).toBe("message 250");
  });

  it("stops requesting once it has more than the cap, even in a very busy channel", async () => {
    const { client, calls } = clientWith(messagesEndingAt(NOW, 5000));
    const result = await fetchMessagesSince(client, CHANNEL_ID, idAt(NOW - 4000 * 60_000), 120);
    expect(result.messages).toHaveLength(120);
    expect(result.truncated).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it("never returns messages from before the window", async () => {
    const { client } = clientWith();
    const start = idAt(NOW - 10 * 60_000 - 1);
    const result = await fetchMessagesSince(client, CHANNEL_ID, start, 1000);
    expect(result.messages.map((m) => m.content)).toEqual(Array.from({ length: 11 }, (_, i) => `message ${240 + i}`));
  });
});
