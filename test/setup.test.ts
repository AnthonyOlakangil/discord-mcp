import { describe, expect, it } from "vitest";
import { checkBotSetup } from "../src/discord/setup.js";
import { createDiscordClient } from "../src/discord/http.js";
import { fakeDiscord, json, noSleep } from "./helpers.js";

const MESSAGE_CONTENT = 1 << 18;
const MESSAGE_CONTENT_LIMITED = 1 << 19;

async function warningsFor(response: Response) {
  const { fetchFn } = fakeDiscord({ "GET /applications/@me": () => response });
  return checkBotSetup(createDiscordClient({ token: "t", fetchFn, sleep: noSleep }));
}

describe("checkBotSetup", () => {
  it("is quiet when the Message Content intent is enabled", async () => {
    expect(await warningsFor(json({ flags: MESSAGE_CONTENT }))).toEqual([]);
    expect(await warningsFor(json({ flags: MESSAGE_CONTENT_LIMITED }))).toEqual([]);
  });

  it("warns when the Message Content intent is off", async () => {
    expect(await warningsFor(json({ flags: 0 }))).toEqual([expect.stringMatching(/Message Content intent/)]);
  });

  it("warns about a bad token instead of crashing", async () => {
    expect(await warningsFor(json({ message: "401: Unauthorized" }, 401))).toEqual([expect.stringMatching(/DISCORD_TOKEN/)]);
  });
});
