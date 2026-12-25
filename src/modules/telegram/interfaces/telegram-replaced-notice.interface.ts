/** News to the previous chat: its link and cards are deleted, so the job carries everything. */
export interface TelegramReplacedNotice {
  chatId: number;
  /** The new Telegram: «@olga_new» or its name. */
  account: string;
  url: string;
  /** ISO time after which it is not sent. */
  until: string;
}
