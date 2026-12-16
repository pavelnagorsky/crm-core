import { ApiProperty } from '@nestjs/swagger';
import { BookingWidget } from '@prisma/client';
import { LocationPublicResponseDto } from '../../location/dto/location-public-response.dto.js';
import { BookingSetupResponseDto } from '../../bookings/dto/booking-setup-response.dto.js';
import { LocationReviewsOverviewDto } from '../../reviews/dto/location-reviews-overview.dto.js';
import { PublicChannelView } from '../interfaces/public-channel-view.interface.js';
import {
  resolveBookingFormTheme,
  toBookingFormConfig,
} from '../rendering/booking-form.js';
import { BookingFormConfigDto } from './booking-form-config.dto.js';
import { BookingFormThemeDto } from './booking-form-theme.dto.js';
import { PublicBookingWidgetDetailsDto } from './public-booking-widget-details.dto.js';
import { PublicChannelLocationDto } from './public-channel-location.dto.js';

export class PublicBookingWidgetResponseDto {
  @ApiProperty({ type: () => BookingFormConfigDto })
  config: BookingFormConfigDto;

  @ApiProperty({ type: () => BookingFormThemeDto })
  theme: BookingFormThemeDto;

  @ApiProperty({
    type: () => LocationPublicResponseDto,
    description: "The location of the form: the widget's own, or the location of the address",
  })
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

  @ApiProperty({
    type: () => PublicChannelLocationDto,
    isArray: true,
    nullable: true,
    description:
      'A widget with locations: its open locations in order. Null for a widget of one location.',
  })
  locations: PublicChannelLocationDto[] | null;

  @ApiProperty({ type: () => PublicBookingWidgetDetailsDto })
  widget: PublicBookingWidgetDetailsDto;

  @ApiProperty({
    type: Boolean,
    description:
      'The brand runs the bonus program: the guest link reads "bonuses and certificates"',
  })
  bonusProgramEnabled: boolean;

  static from(
    widget: BookingWidget,
    view: PublicChannelView & { setup: BookingSetupResponseDto },
  ): PublicBookingWidgetResponseDto {
    const dto = new PublicBookingWidgetResponseDto();
    dto.config = toBookingFormConfig(widget);
    dto.theme = resolveBookingFormTheme(widget);
    dto.location = LocationPublicResponseDto.fromEntity(view.location);
    dto.setup = view.setup;
    dto.reviews = view.reviews;
    dto.locations = view.locations?.map(PublicChannelLocationDto.from) ?? null;
    dto.bonusProgramEnabled = view.bonusProgramEnabled;
    dto.widget = PublicBookingWidgetDetailsDto.from(widget);
    return dto;
  }
}
