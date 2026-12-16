import { ApiProperty } from '@nestjs/swagger';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingPageWithLocations } from '../interfaces/booking-page-with-locations.interface.js';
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

export class BookingPageResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: () => BookingChannelStatsDto })
  stats: BookingChannelStatsDto;

  @ApiProperty({
    type: String,
    description: 'The anchor: the location of a location page; one of the locations of a network page',
  })
  locationId: string;

  @ApiProperty({ enum: BookingPageScope, enumName: 'BookingPageScope' })
  scope: BookingPageScope;

  @ApiProperty({
    type: () => ChannelLocationLabelDto,
    isArray: true,
    description: 'Active locations of the page in order; a location page has its own alone',
  })
  locations: ChannelLocationLabelDto[];

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, nullable: true, maxLength: 120 })
  heading: string | null;

  @ApiProperty({ type: String })
  slug: string;

  @ApiProperty({ enum: BookingChannelStatus, enumName: 'BookingChannelStatus' })
  status: BookingChannelStatus;

  @ApiProperty({ type: () => BookingFormConfigDto })
  form: BookingFormConfigDto;

  @ApiProperty({ type: () => BookingFormThemeDto })
  theme: BookingFormThemeDto;

  @ApiProperty({ type: String })
  tagline: string;

  @ApiProperty({ type: String })
  html: string;

  @ApiProperty({ type: String })
  metaTitle: string;

  @ApiProperty({ type: String })
  metaDescription: string;

  @ApiProperty({ type: String, nullable: true, example: 'G-ABC123DEF4' })
  googleAnalyticsId: string | null;

  @ApiProperty({ type: String, nullable: true, example: '12345678' })
  yandexMetrikaId: string | null;

  @ApiProperty({ type: () => FileResponseDto, nullable: true })
  cover: FileResponseDto | null;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  @ApiProperty({ type: Date, nullable: true })
  publishedAt: Date | null;

  static fromEntity(
    page: BookingPageWithLocations,
    context: ChannelResponseContext,
  ): BookingPageResponseDto {
    const dto = new BookingPageResponseDto();
    dto.id = page.id;
    dto.stats = new BookingChannelStatsDto(
      context.stats,
      page.scope === BookingPageScope.NETWORK ? context.readable : null,
    );
    dto.locationId = page.locationId;
    dto.scope = page.scope;
    dto.locations = channelLocations(page).map((location) =>
      ChannelLocationLabelDto.from(location, context.pagePaths),
    );
    dto.title = page.title;
    dto.heading = page.heading;
    dto.slug = page.slug;
    dto.status = page.status;
    dto.form = toBookingFormConfig(page);
    dto.theme = resolveBookingFormTheme(page);
    dto.tagline = page.tagline;
    dto.html = page.html;
    dto.metaTitle = page.metaTitle;
    dto.metaDescription = page.metaDescription;
    dto.googleAnalyticsId = page.googleAnalyticsId;
    dto.yandexMetrikaId = page.yandexMetrikaId;
    dto.cover = page.coverFile
      ? FileResponseDto.fromEntity(page.coverFile)
      : null;
    dto.createdAt = page.createdAt;
    dto.updatedAt = page.updatedAt;
    dto.publishedAt = page.publishedAt;
    return dto;
  }
}
