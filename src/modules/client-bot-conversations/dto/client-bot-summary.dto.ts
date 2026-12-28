import { ApiProperty } from '@nestjs/swagger';
import { ClientBotSummary } from '../interfaces/client-bot-summary.interface.js';

export class ClientBotSummaryDto {
  @ApiProperty({ description: 'The start of the period: 30 days ago' })
  since: Date;

  @ApiProperty({ description: 'People who used the bot' })
  people: number;

  @ApiProperty({
    description: 'Bookings made in the bot, cancelled ones too',
  })
  bookings: number;

  @ApiProperty({ description: 'Talks with a person of the salon' })
  staffTalks: number;

  static from(summary: ClientBotSummary): ClientBotSummaryDto {
    return Object.assign(new ClientBotSummaryDto(), summary);
  }
}
