import { ApiProperty } from '@nestjs/swagger';
import { GuestVisitItemDto } from './guest-visit-item.dto.js';

/** A completed visit. No money, notes or purchases: the phone may have come to another person (docs/guest-page-api.md). */
export class GuestPastVisitDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({ type: Number })
  partySize: number;

  @ApiProperty({ type: () => GuestVisitItemDto, isArray: true })
  items: GuestVisitItemDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Path after /b/ to book the same again; null when the client or the location cannot be booked or a service is gone',
  })
  rebookPath: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Opens the review form of the visit: /booking/manage#token=. Null when there is nothing to rate or it is rated',
  })
  reviewToken: string | null;
}
