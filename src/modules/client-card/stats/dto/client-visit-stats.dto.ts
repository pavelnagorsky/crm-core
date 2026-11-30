import { ApiProperty } from '@nestjs/swagger';
import { ClientVisitStats } from '../interfaces/client-visit-stats.interface.js';

export class ClientVisitStatsDto {
  @ApiProperty({ type: Number, description: 'Completed visits, not deleted' })
  completed: number;

  @ApiProperty({ type: Number, description: 'Cancelled bookings, not deleted' })
  cancelled: number;

  @ApiProperty({ type: Number })
  cancelledByClient: number;

  @ApiProperty({ type: Number })
  cancelledByStaff: number;

  @ApiProperty({ type: Number })
  noShows: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Whole percent: noShows / (completed + noShows). Null when both are zero',
  })
  noShowPercent: number | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Start of the first completed visit',
  })
  firstAt: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Start of the last completed visit',
  })
  lastAt: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Days between the first and the last visit divided by (visits - 1), whole days. Null before two visits on different days',
  })
  averageIntervalDays: number | null;

  static fromStats(stats: ClientVisitStats): ClientVisitStatsDto {
    return Object.assign(new ClientVisitStatsDto(), {
      ...stats,
      firstAt: stats.firstAt?.toISOString() ?? null,
      lastAt: stats.lastAt?.toISOString() ?? null,
    });
  }
}
