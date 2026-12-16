import { ApiProperty } from '@nestjs/swagger';
import { PublicBookingNetworkView } from '../interfaces/public-booking-network-view.interface.js';
import { PublicChannelLocationDto } from './public-channel-location.dto.js';

/** The published network page a location page belongs to: «Ещё филиалы». */
export class PublicBookingNetworkDto {
  @ApiProperty({ type: String, example: 'lokon-set' })
  slug: string;

  @ApiProperty({
    type: () => PublicChannelLocationDto,
    isArray: true,
    description: 'Open locations of the network page in order',
  })
  locations: PublicChannelLocationDto[];

  static from(view: PublicBookingNetworkView): PublicBookingNetworkDto {
    const dto = new PublicBookingNetworkDto();
    dto.slug = view.slug;
    dto.locations = view.locations.map(PublicChannelLocationDto.from);
    return dto;
  }
}
