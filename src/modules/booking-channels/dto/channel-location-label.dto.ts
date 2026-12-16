import { ApiProperty } from '@nestjs/swagger';
import { ChannelLocationLabel } from '../interfaces/channel-location-label.interface.js';

/** A location of a channel: the composition of the channel, shown to readers of any of its locations. */
export class ChannelLocationLabelDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, example: 'nemiga' })
  bookingSlug: string;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'lokon-nemiga',
    description: "Path of the location's own published page, without /b/; null without one",
  })
  pagePath: string | null;

  static from(
    location: ChannelLocationLabel,
    pagePaths: ReadonlyMap<string, string>,
  ): ChannelLocationLabelDto {
    const dto = new ChannelLocationLabelDto();
    dto.id = location.id;
    dto.name = location.name;
    dto.bookingSlug = location.bookingSlug;
    dto.city = location.city;
    dto.addressLine = location.addressLine;
    dto.pagePath = pagePaths.get(location.id) ?? null;
    return dto;
  }
}
