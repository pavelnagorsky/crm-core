import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID, ValidateNested } from 'class-validator';
import { MAILING_INTERVAL_ITEMS_MAX } from '../constants/mailing.constants.js';
import { UpdateMailingServiceIntervalItemDto } from './update-mailing-service-interval-item.dto.js';

export class UpdateMailingServiceIntervalsDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  locationId: string;

  @ApiProperty({ type: [UpdateMailingServiceIntervalItemDto], maxItems: MAILING_INTERVAL_ITEMS_MAX })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAILING_INTERVAL_ITEMS_MAX)
  @ValidateNested({ each: true })
  @Type(() => UpdateMailingServiceIntervalItemDto)
  items: UpdateMailingServiceIntervalItemDto[];
}
