const SNOWFLAKE = /^\d{17,20}$/;

export interface Config {
  token: string;
  /** When set, the bot may only post, reply or react in these channels. */
  writeChannelIds?: ReadonlySet<string>;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const token = env.DISCORD_TOKEN?.trim().replace(/^Bot\s+/i, "");
  if (!token) {
    throw new Error("DISCORD_TOKEN is not set. Copy .env.example to .env and paste your bot token there.");
  }

  const rawSetting = env.DISCORD_WRITE_CHANNEL_IDS?.trim() ?? "";
  const rawIds = rawSetting.split(",").map((id) => id.trim()).filter(Boolean);
  if (rawSetting && rawIds.length === 0) {
    throw new Error("DISCORD_WRITE_CHANNEL_IDS is set but lists no channel IDs. Leave it empty to allow all channels.");
  }
  const invalid = rawIds.filter((id) => !SNOWFLAKE.test(id));
  if (invalid.length > 0) {
    throw new Error(`DISCORD_WRITE_CHANNEL_IDS must be comma-separated channel IDs (17 to 20 digits). Invalid: ${invalid.join(", ")}`);
  }

  return rawIds.length > 0 ? { token, writeChannelIds: new Set(rawIds) } : { token };
}
