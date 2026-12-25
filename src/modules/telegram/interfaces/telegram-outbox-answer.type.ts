import { TelegramOutboxStatus } from '../enums/telegram-outbox-status.enum.js';

export type TelegramOutboxAnswer =
  | { status: TelegramOutboxStatus.SENT; messageId: number }
  | { status: TelegramOutboxStatus.RETRY; after: number }
  | {
      status:
        | TelegramOutboxStatus.BLOCKED
        | TelegramOutboxStatus.GONE
        | TelegramOutboxStatus.REJECTED;
    };
