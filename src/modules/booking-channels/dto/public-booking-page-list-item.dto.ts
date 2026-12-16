import { ApiProperty } from '@nestjs/swagger';
import { PublicBookingPageListEntry } from '../interfaces/public-booking-page-list-entry.interface.js';

export class PublicBookingPageListItemDto {
  @ApiProperty({ type: String, example: 'studio-lumi' })
  slug: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'nemiga',
    description: 'The location of a network page address /b/{slug}/{locationSlug}; null for a page itself',
  })
  locationSlug: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-05T10:20:30.000Z',
  })
  updatedAt: string;

  static fromEntry(
    entry: PublicBookingPageListEntry,
  ): PublicBookingPageListItemDto {
    const dto = new PublicBookingPageListItemDto();
    dto.slug = entry.slug;
    dto.locationSlug = entry.locationSlug;
    dto.updatedAt = entry.updatedAt.toISOString();
    return dto;
  }
}
