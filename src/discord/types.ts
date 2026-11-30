/** The small subset of Discord API objects this server reads. */

export interface ApiUser {
  id: string;
  username: string;
  global_name?: string | null;
  bot?: boolean;
}

export interface ApiMessage {
  id: string;
  channel_id: string;
  type: number;
  content: string;
  timestamp: string;
  edited_timestamp: string | null;
  author: ApiUser;
  attachments: { id: string; filename: string }[];
  embeds: unknown[];
  referenced_message?: ApiMessage | null;
}

export interface ApiGuild {
  id: string;
  name: string;
}

export interface ApiChannel {
  id: string;
  type: number;
  name?: string;
  guild_id?: string;
  parent_id?: string | null;
  position?: number;
  last_message_id?: string | null;
}

export const ChannelType = {
  GuildText: 0,
  GuildCategory: 4,
  GuildAnnouncement: 5,
  AnnouncementThread: 10,
  PublicThread: 11,
  PrivateThread: 12,
  GuildForum: 15,
} as const;

/** Channel types that hold messages the bot can read directly. */
export const MESSAGE_CHANNEL_TYPES: readonly number[] = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
export const THREAD_TYPES: readonly number[] = [
  ChannelType.AnnouncementThread,
  ChannelType.PublicThread,
  ChannelType.PrivateThread,
];
