import { describe, expect, it } from "vitest";
import { formatMessage } from "../src/discord/format.js";
import { CHANNEL_ID, GUILD_ID, idAt, message, NOW } from "./helpers.js";

describe("formatMessage", () => {
  const id = idAt(NOW);

  it("includes author, time, content and a jump link", () => {
    const view = formatMessage(message({ id }), GUILD_ID);
    expect(view).toMatchObject({
      id,
      author: "Sam (@sam_dev)",
      time: "2026-01-15T18:00:00.000Z",
      content: "Deploy finished on staging",
      jump_link: `https://discord.com/channels/${GUILD_ID}/${CHANNEL_ID}/${id}`,
    });
  });

  it("adds reply context with a short excerpt of the parent message", () => {
    const parent = message({ id: idAt(NOW - 60_000), content: "x".repeat(300), author: { id: "2", username: "riley", bot: false } });
    const view = formatMessage(message({ id, type: 19, referenced_message: parent }), GUILD_ID);
    expect(view.reply_to?.author).toBe("@riley");
    expect(view.reply_to?.excerpt.length).toBeLessThanOrEqual(121);
  });

  it("lists attachments and counts embeds", () => {
    const view = formatMessage(
      message({ id, content: "", attachments: [{ id: "1", filename: "diagram.png" }], embeds: [{}, {}] }),
      GUILD_ID,
    );
    expect(view.attachments).toEqual(["diagram.png"]);
    expect(view.embeds).toBe(2);
    expect(view.note).toBeUndefined();
  });

  it("flags empty content that has nothing else attached, which hints at a missing intent", () => {
    const view = formatMessage(message({ id, content: "" }), GUILD_ID);
    expect(view.note).toMatch(/Message Content intent/);
  });

  it("marks bot authors and edited messages", () => {
    const view = formatMessage(
      message({ id, edited_timestamp: "2026-01-15T18:05:00Z", author: { id: "3", username: "ci-bot", bot: true } }),
      GUILD_ID,
    );
    expect(view.author_is_bot).toBe(true);
    expect(view.edited).toBe(true);
  });
});
