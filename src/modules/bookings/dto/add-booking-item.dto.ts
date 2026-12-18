import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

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

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 5,
    maximum: 1440,
    description:
      'Length of an hourly service, any multiple of 5 (docs/resources-rental-tech.md, 8.6). Missing: its default length. Another length of a fixed service: 400 BOOKING_DURATION_INVALID',
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(1440)
  durationMinutes?: number;
}
