import { ApiProperty } from '@nestjs/swagger';
import { LocationPublicResponseDto } from '../../location/dto/location-public-response.dto.js';
import { BookingSetupResponseDto } from '../../bookings/dto/booking-setup-response.dto.js';
import { LocationReviewsOverviewDto } from '../../reviews/dto/location-reviews-overview.dto.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingPageWithLocations } from '../interfaces/booking-page-with-locations.interface.js';
import { PublicChannelView } from '../interfaces/public-channel-view.interface.js';
import {
  resolveBookingFormTheme,
  toBookingFormConfig,
} from '../rendering/booking-form.js';
import { BookingFormConfigDto } from './booking-form-config.dto.js';
import { BookingFormThemeDto } from './booking-form-theme.dto.js';
import { PublicBookingNetworkDto } from './public-booking-network.dto.js';
import { PublicBookingPageDetailsDto } from './public-booking-page-details.dto.js';
import { PublicChannelLocationDto } from './public-channel-location.dto.js';

export class PublicBookingPageResponseDto {
  @ApiProperty({ type: () => BookingFormConfigDto })
  config: BookingFormConfigDto;

  @ApiProperty({ type: () => BookingFormThemeDto })
  theme: BookingFormThemeDto;

  @ApiProperty({ enum: BookingPageScope, enumName: 'BookingPageScope' })
  scope: BookingPageScope;

  @ApiProperty({
    type: () => LocationPublicResponseDto,
    description:
      'The location of the form; at the root of a network page, the anchor (brand, logo and phone for the closed screen)',
  })
  location: LocationPublicResponseDto;

  @ApiProperty({
    type: () => BookingSetupResponseDto,
    nullable: true,
    description: 'Null at the root of a network page',
  })
  setup: BookingSetupResponseDto | null;

  @ApiProperty({
    type: () => LocationReviewsOverviewDto,
    nullable: true,
    description:
      'Null when reviews are disabled, the location has no published reviews, or at the root of a network page',
  })
  reviews: LocationReviewsOverviewDto | null;

  @ApiProperty({
    type: () => PublicChannelLocationDto,
    isArray: true,
    nullable: true,
    description:
      'A network page: its open locations in order (2+: the location step; 1: that location; 0: booking is closed). Null for a location page.',
  })
  locations: PublicChannelLocationDto[] | null;

  @ApiProperty({
    type: () => PublicBookingNetworkDto,
    nullable: true,
    description:
      'A location page: the published network page of the brand with this location; null otherwise',
  })
  network: PublicBookingNetworkDto | null;

  @ApiProperty({ type: () => PublicBookingPageDetailsDto })
  page: PublicBookingPageDetailsDto;

  @ApiProperty({
    type: Boolean,
    description:
      'The brand runs the bonus program: the guest link reads "bonuses and certificates"',
  })
  bonusProgramEnabled: boolean;

  static from(
    page: BookingPageWithLocations,
    view: PublicChannelView,
  ): PublicBookingPageResponseDto {
    const dto = new PublicBookingPageResponseDto();
    dto.config = toBookingFormConfig(page);
    dto.theme = resolveBookingFormTheme(page);
    dto.scope = page.scope;
    dto.location = LocationPublicResponseDto.fromEntity(view.location);
    dto.setup = view.setup;
    dto.reviews = view.reviews;
    dto.locations = view.locations?.map(PublicChannelLocationDto.from) ?? null;
    dto.network = view.network ? PublicBookingNetworkDto.from(view.network) : null;
    dto.bonusProgramEnabled = view.bonusProgramEnabled;
    dto.page = PublicBookingPageDetailsDto.from(page);
    return dto;
  }
}
