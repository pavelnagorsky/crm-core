import { ApiProperty } from '@nestjs/swagger';

/** The Telegram bot of the business as a channel of client notifications. */
export class NoticeBotDto {
  @ApiProperty({
    description:
      'Messages go through the bot now. False: it is paused, stopped or Telegram does not take it, everything goes by SMS',
  })
  sendsNow: boolean;
}
