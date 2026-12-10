import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** A service added to an existing booking (PUT bookings/:id, addItems). */
export class AddBookingItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'Who performs it. Omitted: the master of the visit (the staff of its last kept item). Must perform the service (404 BOOKING_STAFF_NOT_FOUND).',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}
