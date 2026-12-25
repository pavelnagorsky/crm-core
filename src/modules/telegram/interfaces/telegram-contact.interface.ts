/** Who writes to the bot, as Telegram says it now. */
export interface TelegramContact {
  telegramUserId: bigint;
  chatId: bigint;
  /** Without «@». */
  username: string | null;
  name: string;
}
