import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';

/** Filters of the client list shared by the list, its tab counts and its export. */
export class ClientListFilterDto {
  @ApiProperty({
    type: String,
    required: false,
    description: 'Name, phone, email, notes, gender, ban reason',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'true - only banned clients, false - only clients allowed to book online',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.toLowerCase() === 'true' : value,
  )
  @IsBoolean()
  banned?: boolean;

  @ApiProperty({
    enum: TrafficSource,
    enumName: 'TrafficSource',
    isArray: true,
    required: false,
    description:
      'Only clients acquired from these sources. Repeat the key: ?acquisitionSources=INSTAGRAM&acquisitionSources=VK',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsEnum(TrafficSource, { each: true })
  acquisitionSources?: TrafficSource[];

  @ApiProperty({
    type: [String],
    format: 'uuid',
    required: false,
    description:
      'Only clients with a completed visit to any of these masters. Repeat the key: ?staffIds=UUID1&staffIds=UUID2',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsUUID('all', { each: true })
  staffIds?: string[];

  @ApiProperty({
    type: String,
    required: false,
    example: 'BYN',
    description:
      'Currency of activity.spend and of the spend order, usually the currency of the active location. Without it spend is null',
  })
  @IsOptional()
  @Matches(regularExpressions.currencyCode)
  currency?: string;
}
