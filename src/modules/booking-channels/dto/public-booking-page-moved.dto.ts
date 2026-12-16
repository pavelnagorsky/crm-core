import { ApiProperty } from '@nestjs/swagger';

/** `responseValue` of 404 BOOKING_PAGE_MOVED: the current address of a page reached by a former one. */
export class PublicBookingPageMovedDto {
  @ApiProperty({
    type: String,
    example: 'lokon-set/nemiga',
    description: 'The current path without /b/: `slug`, or `slug/bookingSlug` for a location of a network page',
  })
  path: string;
}
