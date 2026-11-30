/**
 * Logs go to stderr. stdout carries the MCP protocol, so a stray console.log would break the client.
 * Never log message content or tokens here.
 */
export function log(level: "info" | "warn" | "error", message: string): void {
  console.error(`[discord-mcp] ${level}: ${message}`);
}
