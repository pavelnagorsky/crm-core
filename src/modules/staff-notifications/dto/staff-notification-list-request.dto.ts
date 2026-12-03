import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  STAFF_NOTIFICATION_PAGE_DEFAULT,
  STAFF_NOTIFICATION_PAGE_MAX,
} from '../constants/staff-notification-feed.constants.js';

export class StaffNotificationListRequestDto {
  @ApiPropertyOptional({
    type: String,
    description: '`nextCursor` of the previous page',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: STAFF_NOTIFICATION_PAGE_MAX,
    default: STAFF_NOTIFICATION_PAGE_DEFAULT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(STAFF_NOTIFICATION_PAGE_MAX)
  limit: number = STAFF_NOTIFICATION_PAGE_DEFAULT;
}
