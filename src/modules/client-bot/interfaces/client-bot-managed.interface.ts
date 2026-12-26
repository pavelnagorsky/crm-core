/** What Telegram told the team bot about a bot it manages. */
export interface ClientBotManaged {
  telegramBotId: bigint;
  username: string;
  token: string;
  ownerTelegramUserId: bigint;
}
