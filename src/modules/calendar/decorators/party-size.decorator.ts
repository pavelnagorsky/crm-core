import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** `partySize` of a selection (docs/booking-party-api.md): how many people come. */
export function PartySize(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      type: Number,
      required: false,
      minimum: 1,
      maximum: 50,
      description:
        'How many people come (docs/booking-party-api.md), 1 when missing. More than 1: every selected service allows that many (maxPartySize; online at most 6), else 400 BOOKING_PARTY_NOT_ALLOWED. A bundle for N people takes only N or nothing. Every person gets the same services, a line per person',
    }),
    IsOptional(),
    Type(() => Number),
    IsInt(),
    Min(1),
    Max(50),
  );
}
