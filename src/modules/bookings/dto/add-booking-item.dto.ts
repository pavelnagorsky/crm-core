import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';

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
    minimum: 0,
    description:
      'A saved stage of the visit the line joins: it starts together with that stage, for one more table at the same time (docs/resources-rental-tech.md, 6). A place of a resource is the contact\'s, another line of a person\'s service in the stage is a guest; more lines than Service.maxPartySize allows is 400 BOOKING_PARTY_NOT_ALLOWED. A stage without lines is 400 BOOKING_STAGES_INVALID. Missing: a new stage after the last one',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MULTI_SERVICE_MAX_ITEMS - 1)
  stage?: number;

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

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 1,
    maximum: 50,
    description:
      'Guests on the added resource line (docs/resources-rental-tech.md, 6): 1..Service.peopleMax, else 400 BOOKING_PEOPLE_INVALID. Missing: 1',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  people?: number;
}
