import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

/**
 * The version of the record the screen showed when the person started the action. A write with an
 * older version is answered with 409 so that nobody overwrites a change they have not seen.
 */
export const ExpectedVersionField = (): PropertyDecorator =>
  applyDecorators(
    ApiProperty({
      type: Number,
      minimum: 0,
      description:
        'Version of the record as the screen showed it (`version` of the last response). 409 BOOKING_CONCURRENT_UPDATE when the record changed since.',
    }),
    Type(() => Number),
    IsInt(),
    Min(0),
  );
