import { describe, expect, it } from "vitest";
import { snowflakeFromTime, timeFromSnowflake } from "../src/discord/snowflake.js";

describe("snowflakes", () => {
  it("round-trips a timestamp through a snowflake", () => {
    const ms = Date.parse("2026-01-15T15:00:00Z");
    expect(timeFromSnowflake(snowflakeFromTime(ms))).toBe(ms);
  });

  it("matches the documented example from the Discord docs", () => {
    // https://discord.com/developers/docs/reference#snowflakes
    expect(timeFromSnowflake("175928847299117063")).toBe(1462015105796);
  });

  it("orders snowflakes the same way as time", () => {
    const earlier = BigInt(snowflakeFromTime(1_700_000_000_000));
    const later = BigInt(snowflakeFromTime(1_700_000_000_001));
    expect(later > earlier).toBe(true);
  });
});
