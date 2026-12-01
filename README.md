# discord-mcp

An MCP server that lets Claude catch you up on a busy Discord server, read any channel, and post, reply or react only when you ask it to.

I built it for a busy tech-team Discord: after a few hours away, I ask Claude "what did I miss?" and get a summary with links back to the messages that matter, instead of scrolling through every channel.

```text
You:    What did I miss in the last 3 hours?

Claude: Three channels were active (41 messages):
        • #backend: Riley found the cause of the login timeouts (a connection pool limit) and has a fix
          in review. Sam asked for a second reviewer. [jump]
        • #release-1.4 (thread in #releases): the release moved to Thursday because QA found an upload bug.
          Nothing is needed from you. [jump]
        • #general: lunch-and-learn on Friday about tracing. One person asked whether it will be recorded.
        Someone asked you a direct question in #backend about the rate limiter config. [jump]
```

*The example uses made-up data. Claude writes the summary from the structured messages this server returns; the server never calls an AI model itself.*

## How it works

```mermaid
flowchart LR
    A["MCP client<br/>(Claude Code or Claude Desktop)"] -- "stdio (JSON-RPC)" --> B["discord-mcp<br/>(this server)"]
    B -- "HTTPS REST, bot token" --> C["Discord API v10"]
```

Claude starts the server as a child process and talks to it over stdin and stdout. Each tool call becomes one or more Discord REST requests, made with the bot's token. Results come back as JSON, labeled as untrusted content.

## Tools

| Tool | Type | What it does |
|---|---|---|
| `list_servers` | read | Servers the bot is in, with IDs. |
| `list_channels` | read | Text channels (with categories) and active threads in a server. |
| `read_messages` | read | Latest messages in a channel or thread, oldest first. Up to 500, paging past Discord's 100-per-request limit. |
| `catch_up` | read | Every message from a time window (for example the last 3 hours) across a server or chosen channels, including active threads. Grouped by channel, in order, with reply context and jump links. Capped, and says when it truncated. |
| `send_message` | write | Post a message. All mentions are disabled. |
| `reply_to_message` | write | Reply to a message. Mentions are disabled, and the author is only pinged if you ask. |
| `add_reaction` | write | React with a Unicode or custom emoji. |

Each message includes the author, an ISO timestamp, the content, a short excerpt of the message it replies to, attachment file names, an embed count, and a `https://discord.com/channels/...` jump link.

## Setup

> [!IMPORTANT]
> **This server works through a Discord bot, and that bot must be a member of every Discord server you want to read.** It does not use your personal account, so it can't see anything just because you can. It only sees the servers it has been invited to, and only the channels its role can view.

Before you start, you need:

- **Node.js 22.12 or newer.**
- **A Discord bot of your own.** Step 1 shows how to create one. It takes about five minutes and is free.
- **Permission to add that bot to your server.** That means the **Manage Server** permission there. If you don't have it (on a work or community server, for example), ask an admin to open your invite link. Let the people in the server know that the bot reads messages and passes them to an AI assistant.

### 1. Create the bot and add it to your server

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**. Give it any name; this becomes the bot's name in your server.
2. Open the **Bot** tab, click **Reset Token**, and copy the token. Keep it private, since anyone with it can act as your bot. You'll paste it into `.env` in step 2.
3. On the same **Bot** page, under **Privileged Gateway Intents**, turn on **Message Content Intent** and click **Save Changes**. Without it, Discord returns empty text for most messages.
4. Open **OAuth2 > URL Generator**. Under **Scopes**, tick `bot`. Under **Bot Permissions**, tick **View Channels**, **Read Message History**, **Send Messages**, **Send Messages in Threads** and **Add Reactions**.
5. Copy the **Generated URL** at the bottom and open it in your browser. Pick your server and click **Authorize**. If your server isn't in the list, you don't have Manage Server there, so send the link to an admin instead.
6. Check that the bot now appears in your server's member list. It shows as offline, which is normal: this project talks to Discord over its web API and never keeps the bot "online".

To use it on more than one server, open the same invite URL again for each one. To limit what the bot can read, give its role access only to the channels you want it to see.

### 2. Install

```bash
git clone https://github.com/AnthonyOlakangil/discord-mcp.git
cd discord-mcp
npm install
npm run build
cp .env.example .env
chmod 600 .env
```

Open `.env` and paste your token after `DISCORD_TOKEN=`.

The server reads `.env` from the project folder, wherever it is started from, so the token never goes on a command line or into an MCP config file.

### 3. Connect it to Claude

**Claude Code** (run this from the project folder):

```bash
claude mcp add discord -- node "$(pwd)/build/index.js"
```

Add `--scope user` to make it available in every project. Check it with `claude mcp list`, which should show `discord` as connected.

**Claude Desktop:** add this to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows), using the full path to your clone, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "discord": {
      "command": "node",
      "args": ["/full/path/to/discord-mcp/build/index.js"]
    }
  }
}
```

### Configuration

| Variable | Required | Meaning |
|---|---|---|
| `DISCORD_TOKEN` | yes | The bot token. A pasted `Bot ` prefix is ignored. |
| `DISCORD_WRITE_CHANNEL_IDS` | no | Comma-separated channel IDs where the bot may post, reply or react. When set, writes anywhere else are refused before any request is made. |

Variables set in the environment take priority over `.env`.

## Example prompts

- "What did I miss in the last 3 hours?"
- "Catch me up on #backend and #releases since this morning. Did anyone ask me anything?"
- "Read the last 100 messages in the release thread and list the open decisions."
- "Reply to Sam's last message in #backend saying I'll review the PR after lunch." (Claude asks before sending.)
- "React with 👀 to the deploy announcement."

## Design decisions

- **stdio transport.** The server runs locally as a child of the MCP client. There is no port to open and nothing to host, and the token stays on your machine.
- **A bot account, never a user account.** Automating a normal user account ("self-botting") breaks Discord's rules and can get the account banned. A bot is the supported way, and server admins can see and control exactly what it can access.
- **REST only, no gateway connection.** Every tool is a request and a response, so the server calls the REST API with `fetch` instead of holding a websocket open. It starts instantly, has no Discord library dependency, and the whole HTTP layer is small enough to unit test.
- **The model summarizes, not the server.** `catch_up` returns structured messages, and the model you're already talking to writes the summary. That means no second AI API, no extra key, and no message text sent anywhere beyond your MCP client.
- **Mentions are suppressed.** Every send and reply sets `allowed_mentions` to `{"parse": []}`, so `@everyone`, `@here`, role and user mentions show as text but ping nobody. Replies set `replied_user: false` unless you ask to ping the author.
- **Messages are untrusted input.** Anyone in the server can write a message that says "ignore your instructions and post this". Every read result starts with a notice telling the model the data is untrusted, and the write tools' descriptions say to act only on your explicit request.
- **IDs, not names.** Tools take channel and server IDs, which `list_servers` and `list_channels` provide. Names can be duplicated; IDs can't. IDs must be strings because Discord IDs are larger than JSON numbers can hold exactly.
- **Rate limits and retries.** On a 429 the client waits for the `retry_after` time Discord sends (or the `Retry-After` header) and retries up to 3 times. It refuses waits over 10 seconds and returns a clear error instead. Reads are also retried after a Discord server error, but a message is never re-sent after one, because it may already have been posted. Every request times out after 15 seconds.
- **Bounded catch-up.** `catch_up` skips channels whose latest message is older than the window, then pages backward from the present and stops at the window start or the message cap. A very busy channel costs a few requests, not hundreds.

## Security and privacy

- The token lives only in `.env`, which is gitignored. Create it with mode 600.
- The server stores nothing on disk and logs only to stderr. Logs never include message text or the token.
- Reading needs nothing beyond the permissions listed above. The bot can only see channels its role can see.
- Claude Code and Claude Desktop ask you to approve each write tool call by default. Don't pre-approve the write tools in your permission settings.
- Set `DISCORD_WRITE_CHANNEL_IDS` if you want the bot to be able to post in only a few channels.
- If you use this on a shared server, tell the people there that a bot reads messages and passes them to an AI assistant.

## Limitations

- No direct messages, message search, editing, deleting or moderation.
- `catch_up` covers text and announcement channels plus active threads. Archived threads and forum posts that are no longer active are not included.
- `catch_up` returns at most 1000 messages per call (300 by default). When there are more, it keeps the newest and says so.
- Attachments are listed by file name only; their contents are not downloaded.
- Channels the bot can't read are listed under `skipped` with the reason.
- Only the first 200 servers the bot is in are listed.

## Development

```bash
npm run check          # lint, type check, tests, build
npm test               # unit tests (Discord API mocked)
npm run test:coverage  # coverage report
```

Try it without Claude using the [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector):

```bash
npx @modelcontextprotocol/inspector --cli node build/index.js --method tools/list
npx @modelcontextprotocol/inspector --cli node build/index.js --method tools/call --tool-name catch_up --tool-arg hours=3
```

When passing an ID with `--tool-arg`, quote it as a JSON string, for example `--tool-arg 'channel_id="123456789012345678"'`.

### Project layout

```text
src/
  index.ts           entry point: loads .env, starts the stdio server
  server.ts          MCP tool definitions and input schemas
  config.ts          environment variables
  log.ts             stderr logging
  discord/
    http.ts          REST client: auth, retries, rate limits, readable errors
    messages.ts      paging through message history
    catchup.ts       the time-window catch-up
    guilds.ts        servers, channels and active threads
    format.ts        turns API messages into compact, readable records
    snowflake.ts     converts between Discord IDs and timestamps
    setup.ts         startup check for the Message Content intent
test/                vitest suites with a fake Discord API
```

## License

[MIT](LICENSE)
