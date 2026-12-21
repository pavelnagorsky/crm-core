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
import { PUBLIC_BOOKING_PAGE_LIST_TTL_SECONDS } from '../constants/public-booking-page-list.constants.js';
import { PublicBookingPageListItemDto } from '../dto/public-booking-page-list-item.dto.js';
import { PublicBookingPageListRequestDto } from '../dto/public-booking-page-list-request.dto.js';
import { PublicBookingPageListResponseDto } from '../dto/public-booking-page-list-response.dto.js';
import { PublicBookingPageMovedDto } from '../dto/public-booking-page-moved.dto.js';
import { PublicBookingPageResponseDto } from '../dto/public-booking-page-response.dto.js';
import { PublicBookingWidgetResponseDto } from '../dto/public-booking-widget-response.dto.js';
import { BookingPagesService } from '../services/booking-pages.service.js';
import { BookingWidgetsService } from '../services/booking-widgets.service.js';
import { PublicChannelResponseService } from '../services/public-channel-response.service.js';
import { WidgetPageUrlPipe } from '../pipes/widget-page-url.pipe.js';
import { WidgetPageUrlHeader } from '../decorators/widget-page-url-header.decorator.js';

@ApiTags('Public booking')
@Controller('public')
export class PublicBookingChannelsController {
  constructor(
    private readonly pages: BookingPagesService,
    private readonly widgets: BookingWidgetsService,
    private readonly responses: PublicChannelResponseService,
  ) {}

  @ApiOperation({
    summary: 'List published booking pages',
    description:
      'Indexable pages, for the sitemap. Location pages, network roots and addresses of network locations without a page of their own (locationSlug)',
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

  @ApiOperation({
    summary: 'Get a published booking page by slug',
    description:
      'A network page answers with its open locations (locations) and the anchor as location, without setup and reviews. A location page carries network: the published network page of its brand with it.',
  })
  @ApiOkResponse({ type: ApiResponse(PublicBookingPageResponseDto) })
  @ApiNotFoundResponse({
    type: ApiResponse(PublicBookingPageMovedDto),
    description:
      'BOOKING_PAGE_NOT_FOUND: no published page with this slug. BOOKING_PAGE_MOVED: a former slug of a published page; responseValue.path is the current address, the site redirects there permanently.',
  })
  @Get('booking-pages/:slug')
  @Header('Cache-Control', 'no-store')
  async getPage(
    @Param('slug') slug: string,
  ): Promise<BaseResponseDto<PublicBookingPageResponseDto>> {
    const page = await this.pages.getPublishedBySlug(slug);
    return BaseResponseDto.success(
      PublicBookingPageResponseDto.from(page, await this.responses.page(page)),
    );
  }

  @ApiOperation({
    summary: 'Get a location of a network booking page',
    description:
      'The address of a location of a published network page. The same answer as the root with location, setup and reviews of this location; locations as at the root. A location whose booking is closed answers too: the form shows it closed.',
  })
  @ApiOkResponse({ type: ApiResponse(PublicBookingPageResponseDto) })
  @ApiNotFoundResponse({
    type: ApiResponse(PublicBookingPageMovedDto),
    description:
      'BOOKING_PAGE_NOT_FOUND: no published network page, or the location is not one of its locations. BOOKING_PAGE_MOVED: a former slug of the page or of the location; responseValue.path is the current address (slug/bookingSlug).',
  })
  @Get('booking-pages/:slug/locations/:bookingSlug')
  @Header('Cache-Control', 'no-store')
  async getPageLocation(
    @Param('slug') slug: string,
    @Param('bookingSlug') bookingSlug: string,
  ): Promise<BaseResponseDto<PublicBookingPageResponseDto>> {
    const match = await this.pages.findPublishedBySlug(slug);
    return BaseResponseDto.success(
      PublicBookingPageResponseDto.from(
        match.page,
        await this.responses.pageLocation(match, bookingSlug),
      ),
    );
  }

  @ApiOperation({
    summary: 'Get a published booking widget',
    description:
      "For the embed runtime. Setup and reviews of the widget's own location; locations: open locations of a widget with locations. Each load adds one initialization.",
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
    const view = await this.responses.widget(widget);
    await this.widgets.recordInitialization(widgetId, pageUrl);
    return BaseResponseDto.success(PublicBookingWidgetResponseDto.from(widget, view));
  }

  @ApiOperation({
    summary: 'Get a published booking widget at a location',
    description:
      'For one of the locations of the widget. The answer of the root with location, setup and reviews of this location (its own included). A former address of a location answers as its current one. The widget loads it for an explicit or remembered location and falls back to the root on 404. Each load adds one initialization.',
  })
  @ApiOkResponse({ type: ApiResponse(PublicBookingWidgetResponseDto) })
  @ApiHeader({
    name: 'X-Widget-Page-Url',
    required: false,
    description:
      'Full HTTP(S) URL of the embedding page, up to 4096 characters',
  })
  @ApiBadRequestResponse({ description: 'Invalid embedding page URL' })
  @ApiNotFoundResponse({
    description: 'BOOKING_WIDGET_NOT_FOUND: no published widget, or the location is not one of its locations',
  })
  @Get('booking-widgets/:widgetId/locations/:bookingSlug')
  @Header('Cache-Control', 'no-store')
  async getWidgetLocation(
    @Param('widgetId', ParseUUIDPipe) widgetId: string,
    @Param('bookingSlug') bookingSlug: string,
    @WidgetPageUrlHeader(WidgetPageUrlPipe) pageUrl: string | null = null,
  ): Promise<BaseResponseDto<PublicBookingWidgetResponseDto>> {
    const widget = await this.widgets.getPublished(widgetId);
    const view = await this.responses.widgetLocation(widget, bookingSlug);
    await this.widgets.recordInitialization(widgetId, pageUrl);
    return BaseResponseDto.success(PublicBookingWidgetResponseDto.from(widget, view));
  }
}
