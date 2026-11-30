import { log } from "../log.js";
import type { DiscordClient } from "./http.js";
import { type ApiChannel, ApiGuild, ChannelType, MESSAGE_CHANNEL_TYPES, THREAD_TYPES } from "./types.js";

export interface ChannelInfo {
  id: string;
  name: string;
  serverId: string;
  category?: string;
  threadIn?: string;
  lastMessageId?: string | null;
  /** For threads: the channel the thread lives in. */
  parentId?: string | null;
}

export async function listGuilds(client: DiscordClient): Promise<ApiGuild[]> {
  const guilds = await client.get<ApiGuild[]>("/users/@me/guilds");
  return guilds.map(({ id, name }) => ({ id, name }));
}

/** Readable text channels (in sidebar order) and active threads for one server. */
export async function getGuildLayout(
  client: DiscordClient,
  serverId: string,
): Promise<{ channels: ChannelInfo[]; threads: ChannelInfo[] }> {
  const [all, threads] = await Promise.all([
    client.get<ApiChannel[]>(`/guilds/${serverId}/channels`),
    getActiveThreads(client, serverId),
  ]);
  const categoryNames = new Map(all.filter((c) => c.type === ChannelType.GuildCategory).map((c) => [c.id, c.name ?? ""]));

  const channels = all
    .filter((c) => MESSAGE_CHANNEL_TYPES.includes(c.type))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((c) => ({
      id: c.id,
      name: `#${c.name ?? c.id}`,
      serverId,
      ...(c.parent_id && categoryNames.has(c.parent_id) ? { category: categoryNames.get(c.parent_id) } : {}),
      lastMessageId: c.last_message_id ?? null,
    }));

  // Threads can live in text, announcement or forum channels, so name parents from every channel.
  const channelNames = new Map(all.map((c) => [c.id, `#${c.name ?? c.id}`]));
  const threadInfos = threads
    .filter((t) => THREAD_TYPES.includes(t.type))
    .map((t) => ({
      id: t.id,
      name: t.name ?? t.id,
      serverId,
      threadIn: (t.parent_id && channelNames.get(t.parent_id)) ?? `#${t.parent_id ?? "unknown"}`,
      lastMessageId: t.last_message_id ?? null,
      parentId: t.parent_id ?? null,
    }));

  return { channels, threads: threadInfos };
}

async function getActiveThreads(client: DiscordClient, serverId: string): Promise<ApiChannel[]> {
  try {
    const { threads } = await client.get<{ threads: ApiChannel[] }>(`/guilds/${serverId}/threads/active`);
    return threads;
  } catch (error) {
    log("warn", `could not list active threads for a server: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}
