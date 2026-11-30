import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { IsIanaTimezone } from '../../../../shared/time/decorators/is-iana-timezone.validator.js';

export class ClientStatsRequestDto {
  @ApiPropertyOptional({
    type: String,
    example: 'Europe/Minsk',
    description:
      'IANA zone that cuts the months and the visit days. Defaults to the zone of the first active location of the brand',
  })
  @IsOptional()
  @IsString()
  @IsIanaTimezone()
  timezone?: string;
}
