import { ApiProperty } from '@nestjs/swagger';

/** A booking that holds a visit of the abonement («Записан на 28 ноя, 18:00 · 1 в резерве»). */
export class AbonementUpcomingDto {
  @ApiProperty({ type: String, format: 'uuid' })
  bookingId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: Date;

  @ApiProperty({ type: String })
  serviceTitle: string;

  @ApiProperty({ type: String })
  staffName: string;

  @ApiProperty({ type: String })
  locationName: string;
}
