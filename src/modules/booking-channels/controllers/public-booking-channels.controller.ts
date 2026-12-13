import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiBadRequestResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingSetupResponseDto } from '../../bookings/dto/booking-setup-response.dto.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { LocationPublicProfile } from '../../location/interfaces/location-public-profile.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { LocationReviewsOverviewDto } from '../../reviews/dto/location-reviews-overview.dto.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { PUBLIC_BOOKING_PAGE_LIST_TTL_SECONDS } from '../constants/public-booking-page-list.constants.js';
import { PublicBookingPageListItemDto } from '../dto/public-booking-page-list-item.dto.js';
import { PublicBookingPageListRequestDto } from '../dto/public-booking-page-list-request.dto.js';
import { PublicBookingPageListResponseDto } from '../dto/public-booking-page-list-response.dto.js';
import { PublicBookingPageResponseDto } from '../dto/public-booking-page-response.dto.js';
import { PublicBookingWidgetResponseDto } from '../dto/public-booking-widget-response.dto.js';
import { BookingPagesService } from '../services/booking-pages.service.js';
import { BookingWidgetsService } from '../services/booking-widgets.service.js';
import { WidgetPageUrlPipe } from '../pipes/widget-page-url.pipe.js';
import { WidgetPageUrlHeader } from '../decorators/widget-page-url-header.decorator.js';

@ApiTags('Public booking')
@Controller('public')
export class PublicBookingChannelsController {
  constructor(
    private readonly pages: BookingPagesService,
    private readonly widgets: BookingWidgetsService,
    private readonly locationService: LocationService,
    private readonly bookings: BookingsFacade,
    private readonly reviews: ReviewsFacade,
    private readonly bonusProgram: BonusProgramFacade,
  ) {}

  @ApiOperation({
    summary: 'List published, indexable booking pages for the sitemap',
  })
  @ApiOkResponse({ type: ApiResponse(PublicBookingPageListResponseDto) })
  @Get('booking-pages')
  @Header(
    'Cache-Control',
    `public, max-age=${PUBLIC_BOOKING_PAGE_LIST_TTL_SECONDS}, s-maxage=${PUBLIC_BOOKING_PAGE_LIST_TTL_SECONDS}, stale-while-revalidate=60`,
  )
  async listPages(
    @Query() dto: PublicBookingPageListRequestDto,
  ): Promise<BaseResponseDto<PublicBookingPageListResponseDto>> {
    const { items, totalItems } = await this.pages.listPublished(
      dto.page,
      dto.pageSize,
    );
    return BaseResponseDto.success(
      new PublicBookingPageListResponseDto(
        items.map(PublicBookingPageListItemDto.fromEntry),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Get a published booking page by slug' })
  @ApiOkResponse({ type: ApiResponse(PublicBookingPageResponseDto) })
  @ApiNotFoundResponse({ description: 'Published booking page not found' })
  @Get('booking-pages/:slug')
  @Header('Cache-Control', 'no-store')
  async getPage(
    @Param('slug') slug: string,
  ): Promise<BaseResponseDto<PublicBookingPageResponseDto>> {
    const page = await this.pages.getPublishedBySlug(slug);
    const location = await this.locationService.findPublicProfile(
      page.locationId,
    );
    const { setup, reviews } = await this.loadSetup(location);
    const bonusProgramEnabled = await this.bonusProgram.isEnabled(
      location.brandId,
    );
    return BaseResponseDto.success(
      PublicBookingPageResponseDto.from(
        page,
        location,
        setup,
        reviews,
        bonusProgramEnabled,
      ),
    );
  }

  @ApiOperation({
    summary: 'Get a published booking widget for the embed runtime',
  })
  @ApiOkResponse({ type: ApiResponse(PublicBookingWidgetResponseDto) })
  @ApiHeader({
    name: 'X-Widget-Page-Url',
    required: false,
    description:
      'Full HTTP(S) URL of the embedding page, up to 4096 characters',
  })
  @ApiBadRequestResponse({ description: 'Invalid embedding page URL' })
  @ApiNotFoundResponse({ description: 'Published booking widget not found' })
  @Get('booking-widgets/:widgetId')
  @Header('Cache-Control', 'no-store')
  async getWidget(
    @Param('widgetId', ParseUUIDPipe) widgetId: string,
    @WidgetPageUrlHeader(WidgetPageUrlPipe) pageUrl: string | null = null,
  ): Promise<BaseResponseDto<PublicBookingWidgetResponseDto>> {
    const widget = await this.widgets.getPublished(widgetId);
    const location = await this.locationService.findPublicProfile(
      widget.locationId,
    );
    const { setup, reviews } = await this.loadSetup(location);
    const bonusProgramEnabled = await this.bonusProgram.isEnabled(
      location.brandId,
    );
    await this.widgets.recordInitialization(widgetId, pageUrl);
    return BaseResponseDto.success(
      PublicBookingWidgetResponseDto.from(
        widget,
        location,
        setup,
        reviews,
        bonusProgramEnabled,
      ),
    );
  }

  /** Setup plus review data; both stay empty when the location turned reviews off. */
  private async loadSetup(location: LocationPublicProfile): Promise<{
    setup: BookingSetupResponseDto;
    reviews: LocationReviewsOverviewDto | null;
  }> {
    const [setup, overview] = await Promise.all([
      this.bookings.getBookingSetup(location.id),
      location.reviewsEnabled
        ? this.reviews.getLocationOverview(location.id)
        : null,
    ]);
    const staffSummaries = location.reviewsEnabled
      ? await this.reviews.getStaffSummaries(
          location.id,
          setup.staff.map((staff) => staff.id),
        )
      : undefined;
    return {
      setup: BookingSetupResponseDto.fromEntity(setup, staffSummaries),
      reviews: overview
        ? LocationReviewsOverviewDto.fromOverview(overview)
        : null,
    };
  }
}
