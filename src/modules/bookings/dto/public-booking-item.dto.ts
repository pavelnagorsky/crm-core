import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PublicAbonementChoiceDto } from './public-abonement-choice.dto.js';

/** A service of an online booking with the guest's abonement choice. */
export class PublicBookingItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 5,
    maximum: 1440,
    description:
      'Length of an hourly service on its grid (docs/resources-rental-tech.md, 8.6), as durations of available-slots. Missing: its default length. Off the grid or another length of a fixed service: 400 BOOKING_DURATION_INVALID',
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(1440)
  durationMinutes?: number;

  @ApiProperty({
    type: () => PublicAbonementChoiceDto,
    required: false,
    description:
      'Missing: AUTO. Applies only with X-Phone-Token of the booking phone; without it no line goes by an abonement',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PublicAbonementChoiceDto)
  abonement?: PublicAbonementChoiceDto;
}
