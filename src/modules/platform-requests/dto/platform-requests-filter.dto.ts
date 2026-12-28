import { ApiProperty } from '@nestjs/swagger';
import { PlatformRequestChannel } from '@prisma/client';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { RequestFilter } from '../interfaces/request-filter.interface.js';

/** The filters without the tab, the page and the sorting. */
export class PlatformRequestsFilterDto implements RequestFilter {
  @ApiProperty({
    enum: PlatformRequestChannel,
    enumName: 'PlatformRequestChannel',
    isArray: true,
    required: false,
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsEnum(PlatformRequestChannel, { each: true })
  channel?: PlatformRequestChannel[];

  @ApiProperty({ required: false, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiProperty({
    required: false,
    format: 'date-time',
    description: 'Included',
  })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({
    required: false,
    maxLength: 100,
    description:
      'Name, contact, company, text of the conversation, business or note',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
