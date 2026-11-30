import type { DiscordClient } from "./http.js";
import type { ApiMessage } from "./types.js";

/** Discord returns at most 100 messages per request. */
export const PAGE_SIZE = 100;

const byIdAscending = (a: ApiMessage, b: ApiMessage) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

/** The latest `limit` messages (optionally before a message ID), oldest first. */
export async function fetchRecentMessages(
  client: DiscordClient,
  channelId: string,
  { limit, before }: { limit: number; before?: string },
): Promise<ApiMessage[]> {
  const collected: ApiMessage[] = [];
  let cursor = before;
  while (collected.length < limit) {
    const pageLimit = Math.min(PAGE_SIZE, limit - collected.length);
    const page = await client.get<ApiMessage[]>(`/channels/${channelId}/messages`, { limit: pageLimit, before: cursor });
    collected.push(...page);
    if (page.length < pageLimit) break;
    cursor = page.reduce((oldest, m) => (BigInt(m.id) < BigInt(oldest) ? m.id : oldest), page[0]!.id);
  }
  return collected.sort(byIdAscending);
}

/**
 * Every message after `afterId`, oldest first, up to `max`.
 * If there are more than `max`, keeps the newest `max` so the result always reaches the present.
 */
export async function fetchMessagesSince(
  client: DiscordClient,
  channelId: string,
  afterId: string,
  max: number,
): Promise<{ messages: ApiMessage[]; truncated: boolean }> {
  const collected: ApiMessage[] = [];
  let cursor = afterId;
  for (;;) {
    const page = await client.get<ApiMessage[]>(`/channels/${channelId}/messages`, { limit: PAGE_SIZE, after: cursor });
    collected.push(...page);
    if (page.length < PAGE_SIZE) break;
    cursor = page.reduce((newest, m) => (BigInt(m.id) > BigInt(newest) ? m.id : newest), page[0]!.id);
  }
  const sorted = collected.sort(byIdAscending);
  const truncated = sorted.length > max;
  return { messages: truncated ? sorted.slice(-max) : sorted, truncated };
}
