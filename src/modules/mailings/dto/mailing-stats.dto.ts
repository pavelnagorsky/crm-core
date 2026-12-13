import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { MailingStats } from '../interfaces/mailing-stats.interface.js';

/** The report of a scenario or a one-off mailing (docs/mailings-api.md, section 3.1). */
export class MailingStatsDto {
  @ApiProperty({ type: Number, description: 'Messages that went into the SMS queue and were not dropped' })
  sent: number;

  @ApiProperty({ type: Number })
  delivered: number;

  @ApiProperty({ type: Number, description: 'Bookings created within 14 days of a message, last touch' })
  booked: number;

  @ApiProperty({ type: Number, description: 'Of them, PENDING or CONFIRMED bookings still ahead' })
  upcoming: number;

  @ApiProperty({ type: String, example: '1840.00', description: 'Revenue of the completed ones, in the brand currency' })
  revenue: string;

  @ApiProperty({ type: Number })
  skipped: number;

  static fromStats(stats: MailingStats): MailingStatsDto {
    return { ...stats, revenue: MoneyUtils.format(stats.revenue) };
  }
}
