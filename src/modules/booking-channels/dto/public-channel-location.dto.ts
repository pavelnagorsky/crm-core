import { ApiProperty } from '@nestjs/swagger';
import { PublicChannelLocationView } from '../interfaces/public-channel-location-view.interface.js';

/** A location on the location step of a network page or widget (docs/booking-network-api.md, 4.1). */
export class PublicChannelLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, example: 'nemiga' })
  bookingSlug: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ type: Number, nullable: true })
  latitude: number | null;

  @ApiProperty({ type: Number, nullable: true })
  longitude: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'lokon-nemiga',
    description:
      "Path of the location's own published page without /b/; null: links lead to /b/{network}/{bookingSlug}",
  })
  pagePath: string | null;

  static from(view: PublicChannelLocationView): PublicChannelLocationDto {
    const { location } = view;
    const dto = new PublicChannelLocationDto();
    dto.id = location.id;
    dto.bookingSlug = location.bookingSlug;
    dto.name = location.name;
    dto.city = location.city;
    dto.addressLine = location.addressLine;
    dto.phone = location.phone;
    dto.latitude = location.latitude?.toNumber() ?? null;
    dto.longitude = location.longitude?.toNumber() ?? null;
    dto.pagePath = view.pagePath;
    return dto;
  }
}
