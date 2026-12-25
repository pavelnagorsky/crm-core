import { TelegramLink } from '@prisma/client';
import { TelegramConnectStatus } from '../enums/telegram-connect-status.enum.js';

export interface TelegramConnectResult {
  status: TelegramConnectStatus;
  /** Only with CONNECTED. */
  link: TelegramLink | null;
}
