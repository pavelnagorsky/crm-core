import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { MAILING_INTERVAL_MAX, MAILING_INTERVAL_MIN } from '../constants/mailing.constants.js';

export class UpdateMailingServiceIntervalItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({ type: Number, nullable: true, minimum: MAILING_INTERVAL_MIN, maximum: MAILING_INTERVAL_MAX })
  @IsOptional()
  @IsInt()
  @Min(MAILING_INTERVAL_MIN)
  @Max(MAILING_INTERVAL_MAX)
  repeatIntervalDays: number | null;
}
