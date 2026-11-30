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
 * Messages newer than `afterId`, oldest first, keeping at most the newest `max`.
 * Pages backwards from the present and stops as soon as it passes the window start or the cap,
 * so a busy channel costs at most about max/100 requests.
 */
export async function fetchMessagesSince(
  client: DiscordClient,
  channelId: string,
  afterId: string,
  max: number,
): Promise<{ messages: ApiMessage[]; truncated: boolean }> {
  const start = BigInt(afterId);
  const collected: ApiMessage[] = [];
  let cursor: string | undefined;
  while (collected.length <= max) {
    const page = await client.get<ApiMessage[]>(`/channels/${channelId}/messages`, { limit: PAGE_SIZE, before: cursor });
    const inWindow = page.filter((m) => BigInt(m.id) > start);
    collected.push(...inWindow);
    if (page.length < PAGE_SIZE || inWindow.length < page.length) break;
    cursor = page.reduce((oldest, m) => (BigInt(m.id) < BigInt(oldest) ? m.id : oldest), page[0]!.id);
  }
  const sorted = collected.sort(byIdAscending);
  const truncated = sorted.length > max;
  return { messages: truncated ? sorted.slice(-max) : sorted, truncated };
}
