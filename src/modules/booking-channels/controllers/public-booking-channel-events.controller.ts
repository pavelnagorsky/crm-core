import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { PublicRateLimit } from '../../../shared/decorators/public-rate-limit.decorator.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { RecordBookingChannelEventDto } from '../dto/record-booking-channel-event.dto.js';
import { BookingChannelStatsService } from '../services/booking-channel-stats.service.js';

@ApiTags('Public booking')
@Controller('public')
@PublicRateLimit()
@ApiTooManyRequestsResponse({ description: 'Too many events from this IP' })
export class PublicBookingChannelEventsController {
  constructor(private readonly stats: BookingChannelStatsService) {}

  @Post('booking-pages/:pageId/events')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Record a booking page event',
    description:
      'Counts an event of a published booking page. VIEW and FORM_OPEN of a network root count only in the page totals; BRANCH_SELECT counts as a view of the picked location in its traffic stats (docs/booking-network-api.md, 4.4).',
  })
  @ApiOkResponse({ type: BaseResponseDto })
  @ApiNotFoundResponse({ description: 'Published booking page not found, or the location is not one of its locations' })
  async recordPage(
    @Param('pageId', ParseUUIDPipe) pageId: string,
    @Body() dto: RecordBookingChannelEventDto,
  ): Promise<BaseResponseDto<null>> {
    await this.stats.recordPage(pageId, dto.event, dto.locationId, dto.traffic);
    return BaseResponseDto.success(null);
  }

  @Post('booking-widgets/:widgetId/events')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Record a booking widget event',
    description:
      'Counts an event of a published booking widget. VIEW and FORM_OPEN at the root of a widget with locations count only in the widget totals; BRANCH_SELECT counts as a view of the picked location in its traffic stats.',
  })
  @ApiOkResponse({ type: BaseResponseDto })
  @ApiNotFoundResponse({ description: 'Published booking widget not found, or the location is not one of its locations' })
  async recordWidget(
    @Param('widgetId', ParseUUIDPipe) widgetId: string,
    @Body() dto: RecordBookingChannelEventDto,
  ): Promise<BaseResponseDto<null>> {
    await this.stats.recordWidget(widgetId, dto.event, dto.locationId, dto.traffic);
    return BaseResponseDto.success(null);
  }
}
