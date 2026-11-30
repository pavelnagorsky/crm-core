import { ApiProperty } from '@nestjs/swagger';
import { ClientStats } from '../interfaces/client-stats.interface.js';
import { ClientMoneyDto } from './client-money.dto.js';
import { ClientMonthDto } from './client-month.dto.js';
import { ClientNextBookingDto } from './client-next-booking.dto.js';
import { ClientReviewStatsDto } from './client-review-stats.dto.js';
import { ClientTopDto } from './client-top.dto.js';
import { ClientVisitStatsDto } from './client-visit-stats.dto.js';

export class ClientStatsResponseDto {
  @ApiProperty({ type: () => ClientVisitStatsDto })
  visits: ClientVisitStatsDto;

  @ApiProperty({ type: () => ClientReviewStatsDto })
  reviews: ClientReviewStatsDto;

  @ApiProperty({
    type: Number,
    description: 'Active locations with a booking or a sale of the client',
  })
  locationsCount: number;

  @ApiProperty({ type: () => ClientNextBookingDto, nullable: true })
  nextBooking: ClientNextBookingDto | null;

  @ApiProperty({
    type: () => ClientMoneyDto,
    isArray: true,
    nullable: true,
    description:
      'One item per currency, currencies are never added together. Null without client:read',
  })
  money: ClientMoneyDto[] | null;

  @ApiProperty({
    type: () => ClientMonthDto,
    isArray: true,
    nullable: true,
    description:
      'Exactly 12 months, the last is the current one in the requested zone. Null without client:read',
  })
  monthly: ClientMonthDto[] | null;

  @ApiProperty({
    type: () => ClientTopDto,
    nullable: true,
    description: 'Null without client:read',
  })
  top: ClientTopDto | null;

  static fromStats(stats: ClientStats): ClientStatsResponseDto {
    return Object.assign(new ClientStatsResponseDto(), {
      visits: ClientVisitStatsDto.fromStats(stats.visits),
      reviews: ClientReviewStatsDto.fromStats(stats.reviews),
      locationsCount: stats.locationsCount,
      nextBooking: stats.nextBooking
        ? ClientNextBookingDto.fromStats(stats.nextBooking)
        : null,
      money: stats.money?.map(ClientMoneyDto.fromStats) ?? null,
      monthly: stats.monthly?.map(ClientMonthDto.fromStats) ?? null,
      top: stats.top ? ClientTopDto.fromStats(stats.top) : null,
    });
  }
}
