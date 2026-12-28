import { ClientBotStatus } from '@prisma/client';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { DialogUnreachable } from '../enums/dialog-unreachable.enum.js';

/** Why a message of the salon would not reach the person; null: it would. */
export function unreachableBy({
  blockedAt,
  bot,
}: ClientBotChatWithBot): DialogUnreachable | null {
  if (blockedAt) return DialogUnreachable.BLOCKED;
  return bot.brokenAt || bot.status === ClientBotStatus.REPLACED
    ? DialogUnreachable.BOT_BROKEN
    : null;
}
