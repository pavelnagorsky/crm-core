import { ClientBot } from '@prisma/client';
import { ClientBotProblem } from '../enums/client-bot-problem.enum.js';

export function problemOf(
  bot: Pick<ClientBot, 'stoppedAt' | 'brokenAt' | 'ownerLostAt'>,
): ClientBotProblem | null {
  if (bot.stoppedAt) return ClientBotProblem.STOPPED;
  if (bot.brokenAt) return ClientBotProblem.BROKEN;
  return bot.ownerLostAt ? ClientBotProblem.OWNER_LOST : null;
}
