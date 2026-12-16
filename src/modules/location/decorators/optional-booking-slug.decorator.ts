import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';

export const OptionalLocationBookingSlug = () =>
  applyDecorators(
    ApiProperty({
      type: String,
      required: false,
      maxLength: 48,
      example: 'north-salon',
      description:
        'Address of the branch booking page inside the brand: lowercase letters, digits and single hyphens. Trimmed and lowercased. 409 LOCATION_BOOKING_SLUG_TAKEN when another branch of the brand has it, 400 LOCATION_BOOKING_SLUG_RESERVED for a name the site serves itself.',
    }),
    Transform(({ value }) =>
      typeof value === 'string' ? value.trim().toLowerCase() : value,
    ),
    // Absent: unchanged. Null is refused: every location has an address.
    ValidateIf((_, value) => value !== undefined),
    IsString(),
    MaxLength(48),
    Matches(regularExpressions.bookingPageSlug, {
      message:
        'bookingSlug must be lowercase letters, digits, and single hyphens',
    }),
  );
