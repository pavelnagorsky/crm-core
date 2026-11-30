import { ApiProperty } from '@nestjs/swagger';
import { ClientReviewStats } from '../interfaces/client-review-stats.interface.js';

export class ClientReviewStatsDto {
  @ApiProperty({ type: Number, description: 'Published reviews' })
  count: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Average rating, one decimal. Null without reviews',
  })
  average: number | null;

  static fromStats(stats: ClientReviewStats): ClientReviewStatsDto {
    return Object.assign(new ClientReviewStatsDto(), stats);
  }
}
