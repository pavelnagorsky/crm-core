import { ApiProperty } from '@nestjs/swagger';

/** «Не записывать». */
export class DroppedBookingDraftDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'It was booked already: the booking stays',
  })
  bookingId: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The message that showed the step',
  })
  messageId: number | null;
}
