import { customPriceResetWarnings } from '../rules/booking-price-patches.rules.js';
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { BookingStatus, CancelledBy } from '@prisma/client';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { BookingVersionResponseDto } from '../dto/booking-version-response.dto.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { Claim } from '../../access/enums/claim.enum.js';
import {
  assertPermission,
  hasPermission,
} from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingsFacade } from '../bookings.facade.js';
import { BookingDetailsResponseDto } from '../dto/booking-details-response.dto.js';
import { BookingResponseDto } from '../dto/booking-response.dto.js';
import { BookingSearchRequestDto } from '../dto/booking-search-request.dto.js';
import { BookingSearchResponseDto } from '../dto/booking-search-response.dto.js';
import { BookingStatusCountResponseDto } from '../dto/booking-status-count-response.dto.js';
import { BookingWriteResponseDto } from '../dto/booking-write-response.dto.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { DeleteBookingQueryDto } from '../dto/delete-booking-query.dto.js';
import { ClientBookingSummaryResponseDto } from '../dto/client-booking-summary-response.dto.js';
import { ClientLinkResponseDto } from '../dto/client-link-response.dto.js';
import { StaffPopularServicesDto } from '../dto/staff-popular-services.dto.js';
import { ManualCreateBookingDto } from '../dto/manual-create-booking.dto.js';
import {
  StaffCancelBookingDto,
  StaffUpdateBookingDto,
  StaffUpdateBookingStatusDto,
} from '../dto/staff-booking-versioned.dto.js';
import { BookingExportRequestDto } from '../export/dto/booking-export-request.dto.js';
import { BookingsExportService } from '../export/services/bookings-export.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { BookingClientTokenService } from '../services/booking-client-token.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { BookingHistoryReadService } from '../services/read/booking-history-read.service.js';
import { BookingPaymentReadService } from '../services/read/booking-payment-read.service.js';
import { BookingReadService } from '../services/read/booking-read.service.js';
import { BookingLifecycleService } from '../services/write/booking-lifecycle.service.js';
import { BookingBulkActionsService } from '../services/write/booking-bulk-actions.service.js';
import { BulkBookingIdsDto } from '../dto/bulk-booking-ids.dto.js';
import { BulkBookingResultDto } from '../dto/bulk-booking-result.dto.js';
import { BulkCancelBookingsDto } from '../dto/bulk-cancel-bookings.dto.js';
import { servicesTotal } from '../rules/booking-services-total.rules.js';
import { BookingReviewRequestReadService } from '../services/read/booking-review-request-read.service.js';
import { assertDiscountChoicePermission } from '../rules/discount-choice-permission.rules.js';
import { BookingCommands } from '../booking-commands.js';
import { BookingSummaryRequestDto } from '../dto/booking-summary-request.dto.js';
import { BookingSummaryResponseDto } from '../dto/booking-summary-response.dto.js';
import { BookingSummaryReadService } from '../services/read/booking-summary-read.service.js';
import { BookingCancelPreviewResponseDto } from '../dto/booking-cancel-preview-response.dto.js';

@ApiTags('Bookings')
@Controller()
export class BookingsController {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly commands: BookingCommands,
    private readonly bookingClientService: BookingClientTokenService,
    private readonly bookingsExportService: BookingsExportService,
    private readonly access: BookingAccessService,
    private readonly locations: LocationService,
    private readonly reviews: ReviewsFacade,
    private readonly reviewRequests: BookingReviewRequestReadService,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly read: BookingReadService,
    private readonly history: BookingHistoryReadService,
    private readonly paymentReads: BookingPaymentReadService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly bulk: BookingBulkActionsService,
    private readonly bookingSummary: BookingSummaryReadService,
  ) {}

  // ─── Owner / Staff ────────────────────────────────────────────────────────────

  @ApiOperation({
    summary: 'Confirm several waiting bookings',
    description:
      'Each booking is its own step: a refused one is listed in skipped with its reason and does not stop the others. A booking that is already confirmed counts as done.',
  })
  @ApiOkResponse({ type: ApiResponse(BulkBookingResultDto) })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post('locations/:locationId/bookings/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmMany(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: BulkBookingIdsDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<BulkBookingResultDto>> {
    return BaseResponseDto.success(
      await this.bulk.confirm(locationId, dto.bookingIds, tokenPayload),
    );
  }

  @ApiOperation({
    summary: 'Cancel several bookings',
    description:
      'Each booking is its own step: a refused one is listed in skipped with its reason and does not stop the others.',
  })
  @ApiOkResponse({ type: ApiResponse(BulkBookingResultDto) })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post('locations/:locationId/bookings/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelMany(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: BulkCancelBookingsDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<BulkBookingResultDto>> {
    return BaseResponseDto.success(
      await this.bulk.cancel(locationId, dto, tokenPayload),
    );
  }

  @ApiOperation({
    summary:
      'Create a booking manually. booking:write creates any booking; booking.own:write only one in which the caller performs a service',
  })
  @ApiCreatedResponse({ type: ApiResponse(BookingWriteResponseDto) })
  @ApiBadRequestResponse({
    description:
      'BOOKING_STATUS_BEFORE_START: COMPLETED or NO_SHOW for a visit that has not started; BOOKING_CLIENT_CONFLICT: clientId with anonymous; BOOKING_STAFF_ASSIGNMENT_OVERLAP: custom time puts one staff member on overlapping services; TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE: trafficSourceDetail without trafficSource; validation: trafficSource DIRECT',
  })
  @ApiNotFoundResponse({
    description:
      'BOOKING_BUSINESS_NOT_FOUND / BOOKING_SERVICE_NOT_FOUND / BOOKING_BUNDLE_NOT_FOUND; BOOKING_STAFF_NOT_FOUND: a requested staff member is inactive, not in the location or does not perform the service (also with isCustomTime); BOOKING_CLIENT_NOT_FOUND: clientId is unknown or belongs to another brand',
  })
  @ApiConflictResponse({
    description:
      'BOOKING_NO_STAFF_AVAILABLE: no qualified staff member is free for a line (with isCustomTime: nobody performs it, or a stage has fewer distinct qualified staff than lines: a parallel bundle, a company). BOOKING_SLOT_UNAVAILABLE: the slot was taken while saving (never with isCustomTime). PRICE_CHANGED { expectedTotal, total, items, promoCode }: the services total differs from expectedTotal (a price changed, or a staff member of preferredStaffIds is no longer free and the rule gave one with another price). BOOKING_STAFF_CHANGED, same payload: a staff member of preferredStaffIds is no longer free and the rule gave another at the same total. With payment: the payment errors of PUT bookings/:id/payment, PAYMENT_TRACKING_DISABLED included (nothing is created)',
  })
  @ApiForbiddenResponse({
    description:
      'BOOKING_OWN_STAFF_REQUIRED: with booking.own:write only, the caller performs none of the services. Custom prices and a promotion other than AUTO (items[].promotion, products[].promotion) also need sale.price.override:write, products and confirmProducts order:write. A payment needs no extra permission',
    type: ForbiddenException,
  })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post('locations/:locationId/bookings/manual')
  async createManual(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: ManualCreateBookingDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWriteResponseDto>> {
    if (
      dto.items?.some((item) => item.customPrice != null) ||
      dto.products?.some((item) => item.customUnitPrice != null)
    )
      assertPermission(
        tokenPayload,
        Write(Claim.SALE_PRICE_OVERRIDE),
        locationId,
      );
    assertDiscountChoicePermission(tokenPayload, locationId, [
      ...(dto.items?.map((item) => item.promotion) ?? []),
      ...(dto.products?.map((product) => product.promotion) ?? []),
    ]);
    if (dto.products?.length)
      assertPermission(tokenPayload, Write(Claim.ORDER), locationId);
    const booking = await this.commands.createManual(
      locationId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
      {
        ownStaffId: await this.access.createStaffId(tokenPayload, locationId),
        canOverridePrice: hasPermission(
          tokenPayload,
          Write(Claim.SALE_PRICE_OVERRIDE),
          locationId,
        ),
        canAdjustStock: hasPermission(
          tokenPayload,
          Write(Claim.INVENTORY),
          locationId,
        ),
      },
    );
    return BaseResponseDto.success(
      BookingWriteResponseDto.fromBooking(
        booking,
        await this.clientNotifications.expectedNotice(
          null,
          booking,
          booking.updatedAt,
        ),
        await this.bookings.versionOf(booking.id),
      ),
    );
  }

  @ApiOperation({ summary: 'Get booking count per status' })
  @ApiOkResponse({ type: ApiResponseArray(BookingStatusCountResponseDto) })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/bookings/status-counts')
  async getStatusCounts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingStatusCountResponseDto[]>> {
    const counts = await this.bookings.getStatusCounts(
      locationId,
      await this.access.readStaffId(token, locationId),
    );
    return BaseResponseDto.success(
      counts.map((r) => Object.assign(new BookingStatusCountResponseDto(), r)),
    );
  }

  @ApiOperation({
    summary: 'Get booking counts and service totals for the current filters',
    description:
      'Status counts ignore the selected status. Expected service revenue excludes cancelled visits and no-shows. Load is provided only for date ranges of at most 62 days.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingSummaryResponseDto) })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/bookings/summary')
  async getSummary(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: BookingSummaryRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingSummaryResponseDto>> {
    const summary = await this.bookingSummary.summary(
      locationId,
      dto,
      await this.access.readStaffId(token, locationId),
    );
    return BaseResponseDto.success(
      BookingSummaryResponseDto.fromSummary(summary),
    );
  }

  @ApiOperation({
    summary: 'Preview the client notice for cancelling a booking',
  })
  @ApiOkResponse({ type: ApiResponse(BookingCancelPreviewResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/bookings/:id/cancel-preview')
  async cancelPreview(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingCancelPreviewResponseDto>> {
    const booking = await this.bookings.findByIdInLocation(locationId, id);
    await this.access.assertCancel(token, booking);
    const known = await this.clientNotifications.knownBooking(id);
    const notice = await this.clientNotifications.expectedNotice(
      known,
      { ...booking, status: BookingStatus.CANCELLED },
      new Date(),
    );
    return BaseResponseDto.success(
      BookingCancelPreviewResponseDto.fromNotice(notice),
    );
  }

  @ApiOperation({
    summary:
      'Services and bundles each staff member of the location completed most in the last 90 days, for quick picks in the booking dialog',
    description:
      'One entry per staff member with completed visits in the period; staff without history are absent. Items are not filtered by the current catalog or staff skills.',
  })
  @ApiOkResponse({ type: ApiResponseArray(StaffPopularServicesDto) })
  @ApiNotFoundResponse({ description: 'Location not found' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/bookings/popular-services')
  async getPopularServices(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<StaffPopularServicesDto[]>> {
    const popular = await this.history.popularServices(locationId);
    return BaseResponseDto.success(
      popular.map(StaffPopularServicesDto.fromEntity),
    );
  }

  @ApiOperation({
    summary:
      'Booking history of a brand client for the booking dialog: visit counts, last visit, upcoming booking and services taken before',
    description:
      'Counts completed visits only, across all active locations of the brand and all staff. Services of bundle visits count for the bundle. Same access as the client card: location:read here, plus client:read on the brand or booking:write / booking.own:write in a location of the brand.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBookingSummaryResponseDto) })
  @ApiNotFoundResponse({
    description: 'Location not found, or the client is not in its brand',
  })
  @Permissions(Read(Claim.LOCATION))
  @Get('locations/:locationId/clients/:clientId/booking-summary')
  async getClientBookingSummary(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBookingSummaryResponseDto>> {
    const { brandId } = await this.locations.getBookingSettings(locationId);
    this.access.assertClientRead(token, brandId);
    const summary = await this.history.clientSummary(locationId, clientId);
    return BaseResponseDto.success(
      ClientBookingSummaryResponseDto.fromSummary(summary),
    );
  }

  @ApiOperation({ summary: 'Export bookings as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.BOOKING_EXPORT))
  @Get('locations/:locationId/bookings/export')
  async export(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: BookingExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.bookingsExportService.stream(
      locationId,
      dto,
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary: 'Get booking by ID, with the client review for review:read',
  })
  @ApiOkResponse({ type: ApiResponse(BookingDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/bookings/:id')
  async findById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingDetailsResponseDto>> {
    const booking = await this.bookings.findByIdInLocation(locationId, id);
    await this.access.assertRead(token, booking);
    const [
      review,
      traffic,
      payment,
      sms,
      reviewRequest,
      clientNotice,
      statusSteps,
    ] = await Promise.all([
      this.access.canReadReview(token, locationId)
        ? this.reviews.findForBooking(booking.id)
        : null,
      this.read.findTrafficDetails(booking.id),
      this.paymentReads.summary(booking),
      this.clientNotifications.smsSummary([booking.id]),
      this.reviewRequests.find(booking),
      this.clientNotifications.pendingNotice(booking),
      this.read.statusSteps(booking.id),
    ]);
    return BaseResponseDto.success(
      BookingDetailsResponseDto.fromBooking(
        booking,
        review,
        traffic,
        payment,
        sms.get(booking.id)?.recent ?? [],
        reviewRequest,
        clientNotice,
        statusSteps,
      ),
    );
  }

  @ApiOperation({ summary: 'Search bookings' })
  @ApiOkResponse({ type: ApiResponse(BookingSearchResponseDto) })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/bookings')
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: BookingSearchRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingSearchResponseDto>> {
    const { items, totalItems } = await this.bookings.search(
      locationId,
      dto,
      await this.access.readStaffId(token, locationId),
    );
    const notices = await this.clientNotifications.pendingNotices(items);
    return BaseResponseDto.success(
      new BookingSearchResponseDto(
        items.map((booking) =>
          BookingResponseDto.fromEntity(
            booking,
            notices.get(booking.id) ?? null,
          ),
        ),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Update an accessible booking',
    description:
      'With payment and confirmProductItemIds the visit is paid after the edit in the same transaction, by the rules and errors of PUT bookings/:id/payment. Prices (docs/pricing-stage5-api.md): KEEP leaves them, except items whose discount is picked again and a changed promoCode; RECALCULATE prices every item again at the final staff and time, checked against expectedTotal. Re-priced items always use the time and staff after a move in the same request.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingWriteResponseDto) })
  @ApiBadRequestResponse({
    description:
      'BOOKING_DURATION_INVALID: items[].durationMinutes of a line that is not hourly, or not a multiple of 5 up to 1440; BOOKING_TRAFFIC_SOURCE_READ_ONLY: trafficSource or trafficSourceDetail on an online booking; TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE: a detail without a source; BOOKING_REPRICE_COMPLETED: pricing RECALCULATE of a COMPLETED, CANCELLED or NO_SHOW booking; VALIDATION_ERROR: RECALCULATE without expectedTotal',
  })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @ApiConflictResponse({
    description:
      'Slot is no longer available (BOOKING_SLOT_UNAVAILABLE, also when a new items[].durationMinutes moves lines into taken time). PRICE_CHANGED { expectedTotal, total, items: [{ serviceId, serviceTitle, staffId, staffName, price }], promoCode }: the recalculated total differs from expectedTotal. PROMOTION_NOT_APPLICABLE { lineIndex, ruleId, reason }: a picked promotion does not apply, or (lineIndex -1) a limited promotion ran out meanwhile. BOOKING_REPRICE_UNAVAILABLE: the booking cannot be priced again (a service deactivated or the bundle edited since booking), for RECALCULATE, a discount picked again or a changed promoCode',
  })
  @ApiForbiddenResponse({
    description:
      'confirmProductItemIds and replacing an active payment need order:write',
  })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Put('locations/:locationId/bookings/:id')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffUpdateBookingDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWriteResponseDto>> {
    const current = atShownVersion(
      await this.bookings.findByIdInLocation(locationId, id),
      dto,
    );
    await this.access.assertUpdate(tokenPayload, current, dto);
    // Read before the edit: the edit's own events change it later.
    const known = await this.clientNotifications.knownBooking(current.id);
    const booking = await this.bookings.update(
      current,
      auditActorFromToken(tokenPayload, locationId),
      dto,
      hasPermission(tokenPayload, Write(Claim.ORDER), locationId),
      hasPermission(tokenPayload, Write(Claim.INVENTORY), locationId),
    );
    return BaseResponseDto.success(
      BookingWriteResponseDto.fromBooking(
        booking,
        await this.clientNotifications.expectedNotice(
          known,
          booking,
          booking.updatedAt,
        ),
        await this.bookings.versionOf(booking.id),
        customPriceResetWarnings(current, booking, dto),
      ),
    );
  }

  @ApiOperation({
    summary: 'Update booking status',
    description:
      'The same status again changes nothing. BOOKING_STATUS_BEFORE_START: COMPLETED or NO_SHOW for a visit that has not started.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingVersionResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Patch('locations/:locationId/bookings/:id/status')
  async updateStatus(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffUpdateBookingStatusDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingVersionResponseDto>> {
    const current = atShownVersion(
      await this.bookings.findByIdInLocation(locationId, id),
      dto,
    );
    await this.access.assertStatusChange(tokenPayload, current, dto.status);
    const booking = await this.lifecycle.updateStatus(
      current,
      auditActorFromToken(tokenPayload, locationId),
      dto,
    );
    return BaseResponseDto.success({
      id: booking.id,
      version: await this.bookings.versionOf(booking.id),
    });
  }

  @ApiOperation({
    summary:
      'Generate client management token for a booking, with its short link',
  })
  @ApiOkResponse({ type: ApiResponse(ClientLinkResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @Permissions(Write(Claim.BOOKING_CLIENT_TOKEN))
  @Post('locations/:locationId/bookings/:id/client-token')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async generateClientToken(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<ClientLinkResponseDto>> {
    await this.bookings.findByIdInLocation(locationId, id);
    const token = this.bookingClientService.generateClientToken(id);
    return BaseResponseDto.success({
      token,
      manageUrl: this.bookingClientService.managementUrl(token),
      shortUrl: await this.clientNotifications.shortLink(id),
    });
  }

  @ApiOperation({
    summary: 'Cancel a booking',
    description:
      'initiator (default SALON) records who decided to cancel. clientNotice is the cancellation email waiting for the client, or null.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingWriteResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @ApiConflictResponse({ description: 'Booking is already cancelled' })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post('locations/:locationId/bookings/:id/cancel')
  async cancel(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffCancelBookingDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWriteResponseDto>> {
    const current = atShownVersion(
      await this.bookings.findByIdInLocation(locationId, id),
      dto,
    );
    await this.access.assertCancel(tokenPayload, current);
    // Read before the cancellation: its own events change it later.
    const known = await this.clientNotifications.knownBooking(current.id);
    const booking = await this.bookings.cancel(
      current,
      auditActorFromToken(tokenPayload, locationId),
      CancelledBy.STAFF,
      dto,
    );
    return BaseResponseDto.success(
      BookingWriteResponseDto.fromBooking(
        booking,
        await this.clientNotifications.expectedNotice(
          known,
          { ...current, status: BookingStatus.CANCELLED },
          booking.cancelledAt ?? new Date(),
        ),
        await this.bookings.versionOf(booking.id),
      ),
    );
  }

  @ApiOperation({ summary: 'Delete a booking' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @ApiConflictResponse({
    description:
      'BOOKING_HAS_PAYMENTS: the visit has a paid amount; void the payment or refund the money first',
  })
  @Permissions(Write(Claim.BOOKING_DELETE))
  @Delete('locations/:locationId/bookings/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DeleteBookingQueryDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    const current = atShownVersion(
      await this.bookings.findByIdInLocation(locationId, id),
      query,
    );
    this.access.assertDelete(tokenPayload, current);
    await this.bookings.delete(
      current,
      auditActorFromToken(tokenPayload, locationId),
      query.payrollNote?.trim() || null,
    );
  }
}

/**
 * The booking as the screen showed it: the write lock compares this version with the stored one,
 * so a change made after the screen was loaded ends in 409 BOOKING_CONCURRENT_UPDATE.
 */
function atShownVersion(
  booking: BookingWithItems,
  shown: { expectedVersion: number },
): BookingWithItems {
  return { ...booking, version: shown.expectedVersion };
}
