import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';

/** What came out of telling the client about an event. */
export interface ToldNotice {
  /** Null: neither Telegram nor SMS. */
  channel: ClientNoticeChannel | null;
  /** The message to deliver once the transaction has committed. */
  messageId: string | null;
}
