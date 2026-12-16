import { normalizeBookingWidgetTrigger } from '../rules/booking-widget-trigger.js';
import { ApiProperty } from '@nestjs/swagger';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingWidgetButtonPosition } from '../enums/booking-widget-button-position.enum.js';
import { BookingWidgetPlacement } from '../enums/booking-widget-placement.enum.js';
import { BookingWidgetTrigger } from '../enums/booking-widget-trigger.enum.js';
import { BookingWidgetWithLocations } from '../interfaces/booking-widget-with-locations.interface.js';
import { ChannelResponseContext } from '../interfaces/channel-response-context.interface.js';
import { channelLocations } from '../rules/channel-locations.js';
import { ChannelLocationLabelDto } from './channel-location-label.dto.js';
import {
  resolveBookingFormTheme,
  toBookingFormConfig,
} from '../rendering/booking-form.js';
import { BookingChannelStatsDto } from './booking-channel-stats.dto.js';
import { BookingFormConfigDto } from './booking-form-config.dto.js';
import { BookingFormThemeDto } from './booking-form-theme.dto.js';
import { BookingWidgetButtonAppearanceDto } from './booking-widget-button-appearance.dto.js';

export class BookingWidgetResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: () => BookingChannelStatsDto })
  stats: BookingChannelStatsDto;

  @ApiProperty({ type: String, nullable: true, example: 'G-ABC123DEF4' })
  googleAnalyticsId: string | null;

  @ApiProperty({ type: String, nullable: true, example: '12345678' })
  yandexMetrikaId: string | null;

  @ApiProperty({ type: String, description: "The widget's own location" })
  locationId: string;

  @ApiProperty({
    type: () => ChannelLocationLabelDto,
    isArray: true,
    description: 'Active locations of the widget in order; a widget of one location has its own alone',
  })
  locations: ChannelLocationLabelDto[];

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ enum: BookingChannelStatus, enumName: 'BookingChannelStatus' })
  status: BookingChannelStatus;

  @ApiProperty({ type: () => BookingFormConfigDto })
  form: BookingFormConfigDto;

  @ApiProperty({ type: () => BookingFormThemeDto })
  theme: BookingFormThemeDto;

  @ApiProperty({
    enum: BookingWidgetPlacement,
    enumName: 'BookingWidgetPlacement',
  })
  placement: BookingWidgetPlacement;

  @ApiProperty({ enum: BookingWidgetTrigger, enumName: 'BookingWidgetTrigger' })
  trigger: BookingWidgetTrigger;

  @ApiProperty({
    enum: BookingWidgetButtonPosition,
    enumName: 'BookingWidgetButtonPosition',
  })
  buttonPosition: BookingWidgetButtonPosition;

  @ApiProperty({ type: () => BookingWidgetButtonAppearanceDto })
  buttonAppearance: BookingWidgetButtonAppearanceDto;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  @ApiProperty({ type: Date, nullable: true })
  publishedAt: Date | null;

  static fromEntity(
    widget: BookingWidgetWithLocations,
    context: ChannelResponseContext,
  ): BookingWidgetResponseDto {
    const dto = new BookingWidgetResponseDto();
    dto.id = widget.id;
    dto.stats = new BookingChannelStatsDto(
      context.stats,
      widget.locations.length > 1 ? context.readable : null,
    );
    dto.locations = channelLocations(widget).map((location) =>
      ChannelLocationLabelDto.from(location, context.pagePaths),
    );
    dto.googleAnalyticsId = widget.googleAnalyticsId;
    dto.yandexMetrikaId = widget.yandexMetrikaId;
    dto.locationId = widget.locationId;
    dto.title = widget.title;
    dto.status = widget.status;
    dto.form = toBookingFormConfig(widget);
    dto.theme = resolveBookingFormTheme(widget);
    dto.placement = widget.placement;
    dto.trigger = normalizeBookingWidgetTrigger(
      widget.placement,
      widget.trigger,
    );
    dto.buttonPosition = widget.buttonPosition;
    dto.buttonAppearance = BookingWidgetButtonAppearanceDto.fromStored(
      widget.buttonAppearance,
    );
    dto.createdAt = widget.createdAt;
    dto.updatedAt = widget.updatedAt;
    dto.publishedAt = widget.publishedAt;
    return dto;
  }
}
