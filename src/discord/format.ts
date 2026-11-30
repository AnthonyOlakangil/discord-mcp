import type { ApiMessage, ApiUser } from "./types.js";

const REPLY_EXCERPT_CHARS = 120;
const EMPTY_CONTENT_NOTE =
  "Empty content with no attachments. If many messages look like this, the bot may be missing the Message Content intent.";

/** Message types that are ordinary user messages (default and reply). Others are system events. */
const USER_MESSAGE_TYPES = new Set([0, 19]);

export interface MessageView {
  id: string;
  channel_id: string;
  author: string;
  author_is_bot: boolean;
  time: string;
  content: string;
  edited?: true;
  reply_to?: { id: string; author: string; excerpt: string };
  attachments?: string[];
  embeds?: number;
  system_message_type?: number;
  note?: string;
  jump_link: string;
}

export function authorLabel(user: ApiUser): string {
  return user.global_name && user.global_name !== user.username ? `${user.global_name} (@${user.username})` : `@${user.username}`;
}

export function jumpLink(guildId: string, channelId: string, messageId: string): string {
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
}

export function formatMessage(msg: ApiMessage, guildId: string): MessageView {
  const hasExtras = msg.attachments.length > 0 || msg.embeds.length > 0;
  const isUserMessage = USER_MESSAGE_TYPES.has(msg.type);
  const parent = msg.referenced_message;

  return {
    id: msg.id,
    channel_id: msg.channel_id,
    author: authorLabel(msg.author),
    author_is_bot: msg.author.bot === true,
    time: new Date(msg.timestamp).toISOString(),
    content: msg.content,
    ...(msg.edited_timestamp ? { edited: true as const } : {}),
    ...(parent ? { reply_to: { id: parent.id, author: authorLabel(parent.author), excerpt: excerpt(parent.content) } } : {}),
    ...(msg.attachments.length > 0 ? { attachments: msg.attachments.map((a) => a.filename) } : {}),
    ...(msg.embeds.length > 0 ? { embeds: msg.embeds.length } : {}),
    ...(isUserMessage ? {} : { system_message_type: msg.type }),
    ...(isUserMessage && !msg.content && !hasExtras ? { note: EMPTY_CONTENT_NOTE } : {}),
    jump_link: jumpLink(guildId, msg.channel_id, msg.id),
  };
}

function excerpt(text: string): string {
  return text.length > REPLY_EXCERPT_CHARS ? `${text.slice(0, REPLY_EXCERPT_CHARS)}…` : text;
}
