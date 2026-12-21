import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { CalendarFacade } from '../../calendar/calendar.facade.js';
import {
  PUBLIC_SLOT_PAGE_DAYS,
  PUBLIC_SLOT_RANGE_MAX_DAYS,
} from '../../calendar/constants/slot-limits.constants.js';
import { AvailableDaysDto } from '../../calendar/dto/available-days.dto.js';
import { AvailableSlotsRequestDto } from '../../calendar/dto/available-slots-request.dto.js';
import { PublicAvailableSlotsRequestDto } from '../dto/public-available-slots-request.dto.js';
import { PublicAvailableSlotsDayDto } from '../dto/public-available-slots-day.dto.js';
import { PublicSlotPricingService } from '../services/public-slot-pricing.service.js';

/**
 * Public slots live under the calendar URL but are served here: a slot carries a price, and
 * the calendar module does not know prices. The days with free time come with them, so the
 * booking page and the widget read one place.
 */
@ApiTags('Calendar')
@Controller('locations/:locationId/calendar/public')
export class PublicSlotsController {
  constructor(
    private readonly slots: PublicSlotPricingService,
    private readonly calendar: CalendarFacade,
  ) {}

  @ApiOperation({
    summary: 'List available slots for online booking',
    description: `Public. Slots for a selection on one page of the advance-booking window, each with the visit price and the assigned staff. Without from and to: the first ${PUBLIC_SLOT_PAGE_DAYS} days from today; a page is at most ${PUBLIC_SLOT_RANGE_MAX_DAYS} days and is clamped to the window. Load further pages as the guest scrolls; available-days tells which dates have time.`,
  })
  @ApiOkResponse({ type: ApiResponseArray(PublicAvailableSlotsDayDto) })
  @ApiBadRequestResponse({
    description: `VALIDATION_ERROR: from or to is not a date, to is before from, or the page is longer than ${PUBLIC_SLOT_RANGE_MAX_DAYS} days`,
  })
  @ApiForbiddenResponse({
    description: 'BOOKING_NOT_AVAILABLE: online booking is private',
  })
  @ApiNotFoundResponse({ description: 'Location or service not found' })
  @Get('available-slots')
  @Header('Cache-Control', 'no-store')
  async getAvailableSlots(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: PublicAvailableSlotsRequestDto,
  ): Promise<BaseResponseDto<PublicAvailableSlotsDayDto[]>> {
    const days = await this.slots.getSlots(locationId, dto);
    return BaseResponseDto.success(
      days.map(PublicAvailableSlotsDayDto.fromResult),
    );
  }

  @ApiOperation({
    summary: 'List days with free booking slots',
    description:
      'Public. Dates of the whole advance-booking window with at least one free slot for a selection. The same selection parameters as available-slots, without dates and promo code; no prices.',
  })
  @ApiOkResponse({ type: ApiResponse(AvailableDaysDto) })
  @ApiForbiddenResponse({
    description: 'BOOKING_NOT_AVAILABLE: online booking is private',
  })
  @ApiNotFoundResponse({ description: 'Location or service not found' })
  @Get('available-days')
  @Header('Cache-Control', 'no-store')
  async getAvailableDays(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: AvailableSlotsRequestDto,
  ): Promise<BaseResponseDto<AvailableDaysDto>> {
    return BaseResponseDto.success({
      days: await this.calendar.getPublicAvailableDays(locationId, dto),
    });
  }
}
