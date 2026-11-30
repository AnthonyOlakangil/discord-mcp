import { DiscordApiError, type DiscordClient } from "./http.js";

// Application flags: https://discord.com/developers/docs/resources/application#application-object-application-flags
const GATEWAY_MESSAGE_CONTENT = 1 << 18;
const GATEWAY_MESSAGE_CONTENT_LIMITED = 1 << 19;

/** Startup checks. Returns human-readable warnings instead of throwing, so the server still starts. */
export async function checkBotSetup(client: DiscordClient): Promise<string[]> {
  try {
    const app = await client.get<{ flags?: number }>("/applications/@me");
    const flags = app.flags ?? 0;
    if ((flags & (GATEWAY_MESSAGE_CONTENT | GATEWAY_MESSAGE_CONTENT_LIMITED)) === 0) {
      return [
        "The Message Content intent is off, so most messages will come back empty. Turn it on in the Developer Portal under Bot > Privileged Gateway Intents.",
      ];
    }
    return [];
  } catch (error) {
    return [error instanceof DiscordApiError ? error.message : `Could not check the bot setup: ${String(error)}`];
  }
}
