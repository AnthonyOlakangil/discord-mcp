import { DiscordApiError, type DiscordClient } from "./http.js";
import { formatMessage, type MessageView } from "./format.js";
import { type ChannelInfo, getGuildLayout, listGuilds } from "./guilds.js";
import { fetchMessagesSince } from "./messages.js";
import { isNewer, snowflakeFromTime } from "./snowflake.js";
import type { ApiChannel, ApiMessage } from "./types.js";

const HOUR_MS = 3_600_000;

export interface CatchUpOptions {
  hours: number;
  maxMessages: number;
  now: number;
  serverId?: string;
  channelIds?: readonly string[];
}

export interface ChannelDigest {
  id: string;
  name: string;
  server_id: string;
  category?: string;
  thread_in?: string;
  truncated?: true;
  messages: MessageView[];
}

export interface CatchUpResult {
  window: { from: string; to: string; hours: number };
  total_messages: number;
  truncated: boolean;
  note?: string;
  channels: ChannelDigest[];
  quiet_channels: number;
  skipped: { id: string; name: string; reason: string }[];
}

export async function catchUp(client: DiscordClient, options: CatchUpOptions): Promise<CatchUpResult> {
  const from = options.now - options.hours * HOUR_MS;
  const afterId = snowflakeFromTime(from);

  const targets = await findTargets(client, options);
  const active = targets.filter((t) => t.lastMessageId && isNewer(t.lastMessageId, afterId));

  const fetched: { target: ChannelInfo; messages: ApiMessage[]; truncated: boolean }[] = [];
  const skipped: CatchUpResult["skipped"] = [];
  for (const target of active) {
    try {
      const result = await fetchMessagesSince(client, target.id, afterId, options.maxMessages);
      if (result.messages.length > 0) fetched.push({ target, ...result });
    } catch (error) {
      if (!(error instanceof DiscordApiError) || error.status === 401) throw error;
      skipped.push({ id: target.id, name: target.name, reason: error.message });
    }
  }

  const { kept, truncated } = keepNewest(fetched, options.maxMessages);
  const channels = fetched
    .map(({ target, messages, truncated: channelTruncated }) => {
      const visible = messages.filter((m) => kept.has(m.id));
      return {
        id: target.id,
        name: target.name,
        server_id: target.serverId,
        ...(target.category ? { category: target.category } : {}),
        ...(target.threadIn ? { thread_in: target.threadIn } : {}),
        ...(channelTruncated || visible.length < messages.length ? { truncated: true as const } : {}),
        messages: visible.map((m) => formatMessage(m, target.serverId)),
      };
    })
    .filter((c) => c.messages.length > 0);

  const anyTruncated = truncated || channels.some((c) => c.truncated);
  return {
    window: { from: new Date(from).toISOString(), to: new Date(options.now).toISOString(), hours: options.hours },
    total_messages: channels.reduce((sum, c) => sum + c.messages.length, 0),
    truncated: anyTruncated,
    ...(anyTruncated
      ? { note: `Output truncated to the newest ${options.maxMessages} messages. Use a shorter window or pass channel_ids for full detail.` }
      : {}),
    channels,
    quiet_channels: targets.length - active.length,
    skipped,
  };
}

/** Keeps the newest `max` messages across all channels. */
function keepNewest(fetched: { messages: ApiMessage[] }[], max: number): { kept: Set<string>; truncated: boolean } {
  const ids = fetched.flatMap((f) => f.messages.map((m) => m.id)).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  return { kept: new Set(ids.slice(-max)), truncated: ids.length > max };
}

async function findTargets(client: DiscordClient, options: CatchUpOptions): Promise<ChannelInfo[]> {
  if (options.channelIds && options.channelIds.length > 0) return targetsForChannels(client, options.channelIds);
  const serverIds = options.serverId ? [options.serverId] : (await listGuilds(client)).map((g) => g.id);
  const layouts = await Promise.all(serverIds.map((id) => getGuildLayout(client, id)));
  return layouts.flatMap((l) => [...l.channels, ...l.threads]);
}

/** The requested channels plus any active threads under them. */
async function targetsForChannels(client: DiscordClient, channelIds: readonly string[]): Promise<ChannelInfo[]> {
  const wanted = new Set(channelIds);
  const channels = await Promise.all(channelIds.map((id) => client.get<ApiChannel>(`/channels/${id}`)));
  const serverIds = [...new Set(channels.map((c) => c.guild_id).filter((id): id is string => Boolean(id)))];
  const layouts = await Promise.all(serverIds.map((id) => getGuildLayout(client, id)));

  const fromLayouts = layouts.flatMap((l) => [
    ...l.channels.filter((c) => wanted.has(c.id)),
    ...l.threads.filter((t) => wanted.has(t.id) || (t.parentId ? wanted.has(t.parentId) : false)),
  ]);
  const found = new Set(fromLayouts.map((t) => t.id));
  const others = channels
    .filter((c) => !found.has(c.id) && c.guild_id)
    .map((c) => ({ id: c.id, name: c.name ?? c.id, serverId: c.guild_id!, lastMessageId: c.last_message_id ?? null }));
  return [...fromLayouts, ...others];
}
