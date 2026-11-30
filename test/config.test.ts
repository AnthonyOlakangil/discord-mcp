import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const ID = "123456789012345678";

describe("loadConfig", () => {
  it("requires DISCORD_TOKEN with a helpful message", () => {
    expect(() => loadConfig({})).toThrow(/DISCORD_TOKEN.*\.env/);
  });

  it("accepts a token pasted with a 'Bot ' prefix", () => {
    expect(loadConfig({ DISCORD_TOKEN: "Bot abc.def.ghi" }).token).toBe("abc.def.ghi");
  });

  it("leaves writes unrestricted when no write channels are set", () => {
    expect(loadConfig({ DISCORD_TOKEN: "x" }).writeChannelIds).toBeUndefined();
  });

  it("parses the write channel allowlist", () => {
    const config = loadConfig({ DISCORD_TOKEN: "x", DISCORD_WRITE_CHANNEL_IDS: ` ${ID}, 223456789012345678 ` });
    expect([...config.writeChannelIds!]).toEqual([ID, "223456789012345678"]);
  });

  it("rejects a write channel setting that is set but lists no IDs", () => {
    expect(() => loadConfig({ DISCORD_TOKEN: "x", DISCORD_WRITE_CHANNEL_IDS: " , " })).toThrow(/DISCORD_WRITE_CHANNEL_IDS/);
  });

  it("treats an empty write channel setting as unset", () => {
    expect(loadConfig({ DISCORD_TOKEN: "x", DISCORD_WRITE_CHANNEL_IDS: "" }).writeChannelIds).toBeUndefined();
  });

  it("rejects a malformed write channel ID", () => {
    expect(() => loadConfig({ DISCORD_TOKEN: "x", DISCORD_WRITE_CHANNEL_IDS: "general" })).toThrow(/DISCORD_WRITE_CHANNEL_IDS/);
  });
});
