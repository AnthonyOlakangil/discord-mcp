/**
 * Discord IDs ("snowflakes") start with a millisecond timestamp shifted left by 22 bits.
 * Turning a time into a snowflake lets us ask Discord for "messages after 3 hours ago".
 * https://discord.com/developers/docs/reference#snowflakes
 */
const DISCORD_EPOCH_MS = 1420070400000n;
const TIMESTAMP_SHIFT = 22n;

export function snowflakeFromTime(ms: number): string {
  return ((BigInt(Math.floor(ms)) - DISCORD_EPOCH_MS) << TIMESTAMP_SHIFT).toString();
}

export function timeFromSnowflake(id: string): number {
  return Number((BigInt(id) >> TIMESTAMP_SHIFT) + DISCORD_EPOCH_MS);
}

export function isNewer(a: string, b: string): boolean {
  return BigInt(a) > BigInt(b);
}
