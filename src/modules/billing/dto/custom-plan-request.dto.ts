import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

/** Owner request for the «Сеть» plan. */
export class CustomPlanRequestDto {
  @ApiPropertyOptional({
    maxLength: 1000,
    description:
      'Owner comment for the platform, e.g. how many staff and locations are planned',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
