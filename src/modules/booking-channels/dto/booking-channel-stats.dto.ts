import { ApiProperty } from '@nestjs/swagger';
import { BookingChannelStats } from '../interfaces/booking-channel-stats.interface.js';
import { ChannelLocationStatsDto } from './channel-location-stats.dto.js';

export class BookingChannelStatsDto {
  @ApiProperty({
    type: Number,
    minimum: 0,
    description: 'All-time views: of the page, or of the root and the location addresses of a network channel',
  })
  views: number;

  @ApiProperty({ type: Number, minimum: 0, description: 'All-time form opens' })
  formOpens: number;

  @ApiProperty({ type: Number, minimum: 0, description: 'All-time location picks of a network channel' })
  branchSelects: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    description:
      'All-time created bookings at all locations of the channel, including cancelled and soft-deleted bookings',
  })
  bookings: number;

  @ApiProperty({
    type: () => ChannelLocationStatsDto,
    isArray: true,
    nullable: true,
    description:
      'A network channel: bookings by location, only locations where the reader may read booking channels. Null for a channel of one location.',
  })
  byLocation: ChannelLocationStatsDto[] | null;

  /** `readable`: the locations whose rows the reader may see; null for a channel of one location. */
  constructor(stats?: BookingChannelStats, readable: ReadonlySet<string> | null = null) {
    this.views = stats?.views ?? 0;
    this.formOpens = stats?.formOpens ?? 0;
    this.branchSelects = stats?.branchSelects ?? 0;
    this.bookings = stats?.bookings ?? 0;
    this.byLocation = readable
      ? (stats?.byLocation ?? [])
          .filter((row) => readable.has(row.locationId))
          .map((row) => ({ locationId: row.locationId, bookings: row.bookings }))
      : null;
  }
}
