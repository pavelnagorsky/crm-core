import { ApiProperty } from '@nestjs/swagger';
import { ClientBot, ClientBotStatus } from '@prisma/client';
import { addDays } from 'date-fns';
import { LOST_OWNER_DAYS } from '../constants/client-bot.constants.js';
import { ClientBotProblem } from '../enums/client-bot-problem.enum.js';
import { problemOf } from '../rules/client-bot-problem.js';
import { ClientBotLinks } from '../services/client-bot-links.service.js';

/** A bot in the cabinet; its token is never shown. */
export class ClientBotDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ description: 'Without «@»' })
  username: string;

  @ApiProperty({ example: 'https://t.me/lokon_zapis_bot' })
  url: string;

  @ApiProperty({ enum: ClientBotStatus, enumName: 'ClientBotStatus' })
  status: ClientBotStatus;

  @ApiProperty({
    enum: ClientBotProblem,
    enumName: 'ClientBotProblem',
    nullable: true,
  })
  problem: ClientBotProblem | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'STOPPED: written by the support',
  })
  stopReason: string | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'OWNER_LOST: when the bot is switched off for good',
  })
  worksUntil: Date | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'Since when clients use it',
  })
  activatedAt: Date | null;

  static from(bot: ClientBot): ClientBotDto {
    const problem = problemOf(bot);
    return Object.assign(new ClientBotDto(), {
      id: bot.id,
      username: bot.username,
      url: ClientBotLinks.botUrl(bot.username),
      status: bot.status,
      problem,
      stopReason: problem === ClientBotProblem.STOPPED ? bot.stopReason : null,
      worksUntil:
        problem === ClientBotProblem.OWNER_LOST
          ? addDays(bot.ownerLostAt!, LOST_OWNER_DAYS)
          : null,
      activatedAt: bot.activatedAt,
    });
  }
}
