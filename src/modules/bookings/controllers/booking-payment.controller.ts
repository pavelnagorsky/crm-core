import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import {
  assertPermission,
  hasPermission,
} from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import {
  auditActorFromToken,
} from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AddOrderItemsDto } from '../../orders/dto/add-order-items.dto.js';
import { BookingsFacade } from '../bookings.facade.js';
import { BookingMutationService } from '../services/write/booking-mutation.service.js';
import { BookingPaymentService } from '../services/write/booking-payment.service.js';
import { PayBookingDto } from '../dto/pay-booking.dto.js';
import { PayBookingResponseDto } from '../dto/pay-booking-response.dto.js';
import { StaffAddBookingItemsDto } from '../dto/staff-booking-versioned.dto.js';
import { UndoBookingPaymentDto } from '../dto/undo-booking-payment.dto.js';
import { BookingAccessService } from '../services/booking-access.service.js';

/** Payment of a visit and the products of its order. */
@ApiTags('Bookings')
@Controller()
export class BookingPaymentController {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly payment: BookingPaymentService,
    private readonly mutation: BookingMutationService,
  ) {}

  @ApiOperation({
    summary: 'Record or change the payment of a visit',
    description:
      'Records how the client paid the whole amount due of the visit (services by the booking plus sold products), or replaces the active payment. A started PENDING or CONFIRMED visit is completed in the same transaction (order services, earnings); a visit that has not started keeps its status (prepayment). confirmProductItemIds sells draft products first, so the payment covers them. NO_SHOW and CANCELLED: only already sold products are due. Any error rolls everything back. A retry with the same key returns the first result without effects, also for a master.',
  })
  @ApiOkResponse({ type: ApiResponse(PayBookingResponseDto) })
  @ApiBadRequestResponse({
    description:
      'PAYMENT_SPLIT_INVALID (a bad split, or expectedAmount with MIXED), PAYMENT_DATE_INVALID',
  })
  @ApiNotFoundResponse({
    description: 'Booking not found; ORDER_ITEM_NOT_FOUND',
  })
  @ApiForbiddenResponse({
    description:
      'booking.own:write for a visit of another master. Replacing an active payment and confirmProductItemIds need order:write',
  })
  @ApiConflictResponse({
    description:
      'PAYMENT_TRACKING_DISABLED: the location does not track payments. PAYMENT_ALREADY_RECORDED (expectNoPayment): responseValue { operationId }. PAYMENT_AMOUNT_MISMATCH (parts or expectedAmount): responseValue { amountDue, requiredAmount }. PAYMENT_NOTHING_DUE. PAYMENT_IDEMPOTENCY_CONFLICT: responseValue { operationId }. BOOKING_PAYMENT_NOT_ALLOWED: confirmProductItemIds for NO_SHOW or CANCELLED. ORDER_ITEM_NOT_DRAFT, ORDER_PRODUCT_NOT_SELLABLE, ORDER_SELLER_INVALID. INVENTORY_INSUFFICIENT_STOCK { lines } unless adjustMissingStock with inventory:write. Completion errors as in PATCH status',
  })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Put('locations/:locationId/bookings/:id/payment')
  async pay(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayBookingDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<PayBookingResponseDto>> {
    const current = await this.bookings.findByIdInLocation(locationId, id);
    // Paying is like completing: a master pays their own visit.
    const participantStaffId = await this.access.assertManageParticipant(
      tokenPayload,
      current,
    );
    if (dto.confirmProductItemIds?.length)
      assertPermission(tokenPayload, Write(Claim.ORDER), locationId);
    const { orderId, operationId } = await this.bookings.pay(
      current,
      dto,
      auditActorFromToken(tokenPayload, locationId),
      hasPermission(tokenPayload, Write(Claim.ORDER), locationId),
      participantStaffId,
      hasPermission(tokenPayload, Write(Claim.INVENTORY), locationId),
    );
    return BaseResponseDto.success({
      id: current.id,
      orderId,
      operationId,
      version: await this.bookings.versionOf(current.id),
    });
  }

  @ApiOperation({
    summary: 'Undo a recent visit payment',
    description:
      'Voids every record of a first payment of the visit (not a replacement, no active refunds on the order) with a fixed reason (undone right after recording). Only the author of the payment, not later than 10 minutes after it. The visit keeps its status: a visit completed by the payment stays COMPLETED. Allowed with payment tracking disabled. A retry, or an operation voided already (undone or replaced), changes nothing and answers 200. Order history: PAYMENT_VOIDED.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiNotFoundResponse({
    description:
      'Booking not found. PAYMENT_OPERATION_NOT_FOUND: the visit has no order or the operation is not in its order',
  })
  @ApiForbiddenResponse({
    description: 'booking.own:write for a visit of another master',
  })
  @ApiConflictResponse({
    description:
      'PAYMENT_UNDO_NOT_ALLOWED: another author, not a first payment, or the order has active refunds. PAYMENT_UNDO_EXPIRED: more than 10 minutes passed',
  })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @HttpCode(HttpStatus.OK)
  @Post('locations/:locationId/bookings/:id/payment/undo')
  async undoPayment(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UndoBookingPaymentDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const booking = await this.bookings.findByIdInLocation(locationId, id);
    // Undo is part of paying: a master undoes a payment of their own visit.
    const participantStaffId = await this.access.assertManageParticipant(
      tokenPayload,
      booking,
    );
    await this.payment.undo(
      booking,
      dto.operationId,
      auditActorFromToken(tokenPayload, locationId),
      new Date(),
      participantStaffId,
    );
    return BaseResponseDto.success({ id: booking.id });
  }

  @ApiOperation({
    summary: 'Add products to a booking',
    description: 'Adds draft product items to the order of the booking.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking or product not found' })
  @ApiConflictResponse({ description: 'Product cannot be added' })
  @Permissions(Read(Claim.BOOKING), Write(Claim.ORDER))
  @Post('locations/:locationId/bookings/:id/items')
  async addItems(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StaffAddBookingItemsDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const order = await this.mutation.addProducts(
      locationId,
      id,
      auditActorFromToken(tokenPayload, locationId),
      dto,
      hasPermission(tokenPayload, Write(Claim.SALE_PRICE_OVERRIDE), locationId),
    );
    return BaseResponseDto.success({ id: order.id });
  }
}
