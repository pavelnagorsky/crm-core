import { ApiProperty } from '@nestjs/swagger';
import { ExpiryRemindSummary } from '../interfaces/expiry-remind-summary.interface.js';
import { ExpiryRecentlyRemindedDto } from './expiry-recently-reminded.dto.js';

export class ExpiryRemindSummaryDto {
  @ApiProperty({ type: [String], description: 'Accounts of clients with a phone over the whole list, up to 200.' })
  accountIds: string[];

  @ApiProperty({ type: [ExpiryRecentlyRemindedDto], description: 'Of them, reminded within the last 24 hours.' })
  recentlyReminded: ExpiryRecentlyRemindedDto[];

  @ApiProperty({ type: Number, description: 'Accounts without a phone to send to.' })
  noPhone: number;

  static fromSummary(summary: ExpiryRemindSummary): ExpiryRemindSummaryDto {
    return {
      accountIds: summary.accountIds,
      recentlyReminded: summary.recentlyReminded.map((item) => ({
        accountId: item.accountId,
        clientName: item.clientName,
        remindedAt: item.remindedAt.toISOString(),
      })),
      noPhone: summary.noPhone,
    };
  }
}
