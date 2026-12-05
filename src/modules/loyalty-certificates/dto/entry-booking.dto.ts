import { ApiProperty } from '@nestjs/swagger';
import { BookingStatus } from '@prisma/client';

/** The booking of a journal line. */
export class EntryBookingDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: Date;

  @ApiProperty({
    enum: BookingStatus,
    enumName: 'BookingStatus',
    description: 'Now: a NO_SHOW visit line is a no-show written off by the brand setting.',
  })
  status: BookingStatus;

  @ApiProperty({ type: String, isArray: true })
  serviceTitles: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The master: of the visit item for an abonement VISIT or VISIT_REVERSAL, else of the first item.',
  })
  staffName: string | null;
}
