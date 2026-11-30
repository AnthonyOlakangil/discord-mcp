#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createDiscordClient } from "./discord/http.js";
import { checkBotSetup } from "./discord/setup.js";
import { log } from "./log.js";
import { createServer } from "./server.js";

// Read .env next to the project (not the current directory), so the server works no matter where the client starts it.
// Variables already set in the environment win.
const envPath = resolve(dirname(fileURLToPath(import.meta.url)), "..", ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const discord = createDiscordClient({ token: config.token });
  const server = createServer({ discord, writeChannelIds: config.writeChannelIds });

  await server.connect(new StdioServerTransport());
  log("info", "ready on stdio");
  log(
    "info",
    config.writeChannelIds
      ? `writes limited to ${config.writeChannelIds.size} channel(s) by DISCORD_WRITE_CHANNEL_IDS`
      : "writes allowed in any channel the bot can post in; set DISCORD_WRITE_CHANNEL_IDS to limit them",
  );

  for (const warning of await checkBotSetup(discord)) log("warn", warning);
}

main().catch((error: unknown) => {
  log("error", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
