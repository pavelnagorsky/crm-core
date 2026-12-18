import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { plainToInstance, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { BOOKING_MAX_LINES } from '../constants/party.constants.js';
import { parseKeyedMinutes } from '../rules/keyed-minutes.js';

/**
 * A query list of `key:minutes` pairs separated by commas (docs/resources-rental-tech.md, 8.6),
 * parsed into `type` objects; one pair works as well as many.
 */
export function KeyedMinutes(
  type: new () => object,
  key: string,
  description: string,
): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      type: String,
      required: false,
      example: '3f2b1c4e-0000-4000-8000-000000000000:120',
      description,
    }),
    IsOptional(),
    Transform(({ value }) => {
      const pairs = parseKeyedMinutes(value, key);
      return pairs && pairs.map((pair) => plainToInstance(type, pair));
    }),
    IsArray(),
    ArrayMaxSize(BOOKING_MAX_LINES),
    ValidateNested({ each: true }),
  );
}
