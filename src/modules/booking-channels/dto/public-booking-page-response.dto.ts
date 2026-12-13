import { ApiProperty } from '@nestjs/swagger';
import { LocationPublicProfile } from '../../location/interfaces/location-public-profile.interface.js';
import { LocationPublicResponseDto } from '../../location/dto/location-public-response.dto.js';
import { BookingSetupResponseDto } from '../../bookings/dto/booking-setup-response.dto.js';
import { LocationReviewsOverviewDto } from '../../reviews/dto/location-reviews-overview.dto.js';
import { BookingPageWithCover } from '../interfaces/booking-page-with-cover.interface.js';
import {
  resolveBookingFormTheme,
  toBookingFormConfig,
} from '../rendering/booking-form.js';
import { BookingFormConfigDto } from './booking-form-config.dto.js';
import { BookingFormThemeDto } from './booking-form-theme.dto.js';
import { PublicBookingPageDetailsDto } from './public-booking-page-details.dto.js';

export class PublicBookingPageResponseDto {
  @ApiProperty({ type: () => BookingFormConfigDto })
  config: BookingFormConfigDto;

  @ApiProperty({ type: () => BookingFormThemeDto })
  theme: BookingFormThemeDto;

  @ApiProperty({ type: () => LocationPublicResponseDto })
  location: LocationPublicResponseDto;

  @ApiProperty({ type: () => BookingSetupResponseDto })
  setup: BookingSetupResponseDto;

  @ApiProperty({
    type: () => LocationReviewsOverviewDto,
    nullable: true,
    description:
      'Null when reviews are disabled or the location has no published reviews',
  })
  reviews: LocationReviewsOverviewDto | null;

  @ApiProperty({ type: () => PublicBookingPageDetailsDto })
  page: PublicBookingPageDetailsDto;

  @ApiProperty({
    type: Boolean,
    description:
      'The brand runs the bonus program: the guest link reads "bonuses and certificates"',
  })
  bonusProgramEnabled: boolean;

  static from(
    page: BookingPageWithCover,
    location: LocationPublicProfile,
    setup: BookingSetupResponseDto,
    reviews: LocationReviewsOverviewDto | null = null,
    bonusProgramEnabled = false,
  ): PublicBookingPageResponseDto {
    const dto = new PublicBookingPageResponseDto();
    dto.config = toBookingFormConfig(page);
    dto.theme = resolveBookingFormTheme(page);
    dto.location = LocationPublicResponseDto.fromEntity(location);
    dto.setup = setup;
    dto.reviews = reviews;
    dto.bonusProgramEnabled = bonusProgramEnabled;
    dto.page = PublicBookingPageDetailsDto.from(page);
    return dto;
  }
}
