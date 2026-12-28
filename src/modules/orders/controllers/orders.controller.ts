import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AcceptsHistoryDate } from '../../../shared/time/accepts-history-date.decorator.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AddOrderItemsDto } from '../dto/add-order-items.dto.js';
import { ConfirmOrderItemsDto } from '../dto/confirm-order-items.dto.js';
import { CreateOrderReturnDto } from '../dto/create-order-return.dto.js';
import { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderPaymentResponseDto } from '../dto/order-payment-response.dto.js';
import { OrderResponseDto } from '../dto/order-response.dto.js';
import { OrderPricingRequestDto } from '../dto/order-pricing-request.dto.js';
import { OrderPricingResponseDto } from '../dto/order-pricing-response.dto.js';
import { OrderReturnPreviewRequestDto } from '../dto/order-return-preview-request.dto.js';
import { OrderReturnPreviewDto } from '../dto/order-return-preview.dto.js';
import { OrderSearchRequestDto } from '../dto/order-search-request.dto.js';
import { OrderSearchResponseDto } from '../dto/order-search-response.dto.js';
import { OrderStatusCountResponseDto } from '../dto/order-status-count-response.dto.js';
import { OrderStatusCountsRequestDto } from '../dto/order-status-counts-request.dto.js';
import { UpdateOrderStatusDto } from '../dto/update-order-status.dto.js';
import { UpdateOrderDto } from '../dto/update-order.dto.js';
import { PaymentInputDto } from '../../payments/dto/payment-input.dto.js';
import { RefundInputDto } from '../../payments/dto/refund-input.dto.js';
import { RefundSplitDto } from '../../payments/dto/refund-split.dto.js';
import { RefundSplitRequestDto } from '../../payments/dto/refund-split-request.dto.js';
import { VoidPaymentOperationDto } from '../../payments/dto/void-payment-operation.dto.js';
import { OrderPaymentsFacade } from '../order-payments.facade.js';
import { OrderCreationService } from '../services/order-creation.service.js';
import { OrderDraftMutationService } from '../services/order-draft-mutation.service.js';
import { OrderPersistenceService } from '../services/order-persistence.service.js';
import { OrderPricingPreviewService } from '../services/order-pricing-preview.service.js';
import { OrderProductTransitionService } from '../services/order-product-transition.service.js';
import { OrderReturnService } from '../services/order-return.service.js';
import { OrderSearchService } from '../services/order-search.service.js';

@ApiTags('Orders')
@Controller('locations/:locationId/orders')
export class OrdersController {
  constructor(
    private readonly creation: OrderCreationService,
    private readonly mutations: OrderDraftMutationService,
    private readonly persistence: OrderPersistenceService,
    private readonly orderSearch: OrderSearchService,
    private readonly transitions: OrderProductTransitionService,
    private readonly returns: OrderReturnService,
    private readonly pricingPreview: OrderPricingPreviewService,
    private readonly orderPayments: OrderPaymentsFacade,
  ) {}

  @ApiOperation({
    summary: 'Create a product order',
    description: 'Creates an active order, optionally confirmed immediately.',
  })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({
    description:
      'ORDER_IDEMPOTENCY_CONFLICT: the sale key has a different or unknown original request. responseValue.orderId identifies the existing order. INVENTORY_INSUFFICIENT_STOCK: a tracked product lacks stock (see adjustMissingStock); responseValue { lines: [{ productId, productName, unit, missingQuantity }] }. With payment: PAYMENT_TRACKING_DISABLED (nothing is created) and the errors of PUT orders/:orderId/payment.',
  })
  @Permissions(Write(Claim.ORDER))
  @AcceptsHistoryDate()
  @Post()
  async create(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: CreateOrderDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const order = await this.creation.create(
      locationId,
      dto,
      auditActorFromToken(token, locationId),
      hasPermission(token, Write(Claim.SALE_PRICE_OVERRIDE), locationId),
      hasPermission(token, Write(Claim.INVENTORY), locationId),
    );
    return BaseResponseDto.success({ id: order.id });
  }

  @ApiOperation({ summary: 'Search orders' })
  @ApiOkResponse({ type: ApiResponse(OrderSearchResponseDto) })
  @Permissions(Read(Claim.ORDER))
  @Get()
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: OrderSearchRequestDto,
  ): Promise<BaseResponseDto<OrderSearchResponseDto>> {
    const { items, totalItems } = await this.orderSearch.search(locationId, dto);
    const payments = await this.orderPayments.paymentViews(locationId, items);
    return BaseResponseDto.success(
      new OrderSearchResponseDto(
        items.map((order) =>
          OrderResponseDto.fromEntity(order, payments.get(order.id)!),
        ),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Get order counts per status' })
  @ApiOkResponse({ type: ApiResponseArray(OrderStatusCountResponseDto) })
  @Permissions(Read(Claim.ORDER))
  @Get('status-counts')
  async getStatusCounts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: OrderStatusCountsRequestDto,
  ): Promise<BaseResponseDto<OrderStatusCountResponseDto[]>> {
    const counts = await this.orderSearch.getStatusCounts(locationId, dto);
    return BaseResponseDto.success(
      counts.map((row) =>
        Object.assign(new OrderStatusCountResponseDto(), row),
      ),
    );
  }

  @ApiOperation({
    summary: 'Preview the price of product lines',
    description:
      'Lines of a sale or a visit. For the sale form (new and draft), the "add products" dialog of a booking and the order page (docs/pricing-stage7-api.md). Writes nothing, prices through the cache. totalAmount is expectedTotal of selling the whole set. lastPurchaseUnitCost only with inventory:read; belowCost always.',
  })
  @ApiOkResponse({ type: ApiResponse(OrderPricingResponseDto) })
  @ApiBadRequestResponse({
    description:
      'VALIDATION_ERROR: orderId and bookingId of different bookings. ORDER_PRODUCT_NOT_SELLABLE, ORDER_SELLER_INVALID, ORDER_QUANTITY_INVALID, ORDER_QUANTITY_MUST_BE_WHOLE, ORDER_DUPLICATE_PRODUCT',
  })
  @ApiConflictResponse({
    description:
      'ORDER_PROMO_CODE_VIA_BOOKING: promoCode with a booking context. PROMOTION_NOT_APPLICABLE { lineIndex, ruleId, reason, productId }: a picked discount does not apply',
  })
  @ApiNotFoundResponse({ description: 'Order or booking not found' })
  @Permissions(Read(Claim.ORDER))
  @Post('pricing')
  @HttpCode(HttpStatus.OK)
  async pricing(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: OrderPricingRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<OrderPricingResponseDto>> {
    const preview = await this.pricingPreview.preview(
      locationId,
      dto,
      hasPermission(token, Write(Claim.SALE_PRICE_OVERRIDE), locationId),
      {
        canReadPurchaseCost: hasPermission(
          token,
          Read(Claim.INVENTORY),
          locationId,
        ),
      },
    );
    return BaseResponseDto.success(OrderPricingResponseDto.fromPreview(preview));
  }

  @ApiOperation({ summary: 'Get an order' })
  @ApiOkResponse({ type: ApiResponse(OrderResponseDto) })
  @ApiNotFoundResponse({ description: 'Order not found' })
  @Permissions(Read(Claim.ORDER))
  @Get(':orderId')
  async findById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<BaseResponseDto<OrderResponseDto>> {
    const order = await this.persistence.findById(locationId, orderId);
    const payments = await this.orderPayments.paymentViews(locationId, [order]);
    return BaseResponseDto.success(
      OrderResponseDto.fromEntity(order, payments.get(order.id)!),
    );
  }

  @ApiOperation({
    summary: 'Replace the items of an order',
    description: 'Replaces the draft items of an active order.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({ description: 'Order is immutable' })
  @Permissions(Write(Claim.ORDER))
  @Put(':orderId')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const order = await this.mutations.update(
      locationId,
      orderId,
      dto,
      auditActorFromToken(token, locationId),
      hasPermission(token, Write(Claim.SALE_PRICE_OVERRIDE), locationId),
    );
    return BaseResponseDto.success({ id: order.id });
  }

  @ApiOperation({ summary: 'Void an order' })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({
    description:
      'Order status transition rejected. ORDER_HAS_PAYMENTS: the paid amount is above 0; void the payment (a mistake) or refund the money first',
  })
  @Permissions(Write(Claim.ORDER_VOID))
  @Patch(':orderId/status')
  async changeStatus(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderStatusDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const { order } = await this.transitions.void(
      locationId,
      orderId,
      dto.reason,
      auditActorFromToken(token, locationId),
      dto.payrollNote?.trim() || null,
    );
    return BaseResponseDto.success({ id: order.id });
  }

  @ApiOperation({
    summary: 'Add products to an order',
    description: 'Adds draft product items to an active order.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({ description: 'Product cannot be added' })
  @Permissions(Write(Claim.ORDER))
  @Post(':orderId/items')
  async addItems(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: AddOrderItemsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const order = await this.mutations.addDraftItems(
      locationId,
      orderId,
      dto,
      auditActorFromToken(token, locationId),
      hasPermission(token, Write(Claim.SALE_PRICE_OVERRIDE), locationId),
    );
    return BaseResponseDto.success({ id: order.id });
  }

  @ApiOperation({
    summary: 'Confirm order items',
    description: 'Confirms several draft product items.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({
    description:
      'Order items cannot be confirmed. INVENTORY_INSUFFICIENT_STOCK: a tracked product lacks stock (see adjustMissingStock); responseValue { lines: [{ productId, productName, unit, missingQuantity }] }. With payment: PAYMENT_TRACKING_DISABLED (nothing is confirmed) and the errors of PUT orders/:orderId/payment',
  })
  @Permissions(Write(Claim.ORDER))
  @Post(':orderId/items/confirm')
  async confirmItems(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ConfirmOrderItemsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const { order } = await this.transitions.confirmItems(
      locationId,
      orderId,
      dto,
      auditActorFromToken(token, locationId),
      hasPermission(token, Write(Claim.INVENTORY), locationId),
    );
    return BaseResponseDto.success({ id: order.id });
  }

  @ApiOperation({
    summary: 'Create a product return',
    description:
      'For an active order. The return total goes back in the same transaction, dated like the return: every sale is paid, payment marks are optional. The payment journal gets only what the marks brought beyond the amount due after the return, at most the return total (60 with 30 marked by card, 50 returned: 20 to the card, 30 unmarked). The method is not asked: that part goes to the journal the way the order was paid - certificates first, then card up to the card paid net of card refunds, then cash (refundParts in the preview); the rest goes back with no journal record (refundUnmarkedAmount). Never refused by the marks. The visit of a visit order is locked first.',
  })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @ApiBadRequestResponse({
    description:
      'PAYMENT_DATE_INVALID: the return date is outside the payment date bounds',
  })
  @ApiConflictResponse({
    description:
      'Order item cannot be returned.',
  })
  @Permissions(Write(Claim.ORDER_RETURN))
  @AcceptsHistoryDate()
  @Post(':orderId/returns')
  async createReturn(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CreateOrderReturnDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const { order } = await this.returns.create(
      locationId,
      orderId,
      dto,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ id: order.id });
  }

  @ApiOperation({
    summary: 'Preview a product return',
    description:
      'Line amounts of a return of these quantities (share of the actual line total, cumulative), its total and the money it would give back. Writes nothing. Errors as in POST returns.',
  })
  @ApiOkResponse({ type: ApiResponse(OrderReturnPreviewDto) })
  @ApiConflictResponse({
    description: 'ORDER_STATUS_INVALID, ORDER_NOT_ACTIVE',
  })
  @Permissions(Write(Claim.ORDER_RETURN))
  @Post(':orderId/returns/preview')
  @HttpCode(HttpStatus.OK)
  async previewReturn(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: OrderReturnPreviewRequestDto,
  ): Promise<BaseResponseDto<OrderReturnPreviewDto>> {
    const preview = await this.returns.preview(
      locationId,
      orderId,
      dto.items,
    );
    return BaseResponseDto.success(OrderReturnPreviewDto.fromPreview(preview));
  }

  @ApiOperation({
    summary: 'Record or change the payment of a product sale',
    description:
      'Records how the client paid the whole amount due (the sale total), or replaces the active payment: the old records are voided and the new ones keep the old date unless occurredAt is set. MIXED parts must add up to the amount due plus active refunds.',
  })
  @ApiOkResponse({ type: ApiResponse(OrderPaymentResponseDto) })
  @ApiBadRequestResponse({
    description:
      'PAYMENT_SPLIT_INVALID (a bad split, or expectedAmount with MIXED), PAYMENT_DATE_INVALID',
  })
  @ApiNotFoundResponse({ description: 'Order not found' })
  @ApiConflictResponse({
    description:
      'ORDER_PAYMENT_VIA_BOOKING: a visit order is paid through PUT bookings/:id/payment. PAYMENT_TRACKING_DISABLED: the location does not track payments. PAYMENT_ALREADY_RECORDED (expectNoPayment): responseValue { operationId }. PAYMENT_AMOUNT_MISMATCH (parts or expectedAmount): responseValue { amountDue, requiredAmount }. PAYMENT_NOTHING_DUE. PAYMENT_IDEMPOTENCY_CONFLICT: responseValue { operationId }. ORDER_NOT_ACTIVE',
  })
  @Permissions(Write(Claim.ORDER))
  @Put(':orderId/payment')
  async recordPayment(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: PaymentInputDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<OrderPaymentResponseDto>> {
    const operationId = await this.orderPayments.recordPayment(
      locationId,
      orderId,
      dto,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ id: orderId, operationId });
  }

  @ApiOperation({
    summary: 'Preview the refund split of an order',
    description:
      'How a refund of the order would go back. The split of the amount by how the order was paid, the same as the refund makes: certificates first, then card up to the card paid net of card refunds, then cash. Parts cover at most refundableAmount, what the payment marks brought in net of their refunds; unmarkedAmount is the rest, which this refund refuses (a product return gives it back unmarked).',
  })
  @ApiOkResponse({ type: ApiResponse(RefundSplitDto) })
  @ApiNotFoundResponse({ description: 'Order not found' })
  @Permissions(Write(Claim.ORDER))
  @Get(':orderId/refund-split')
  async refundSplit(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Query() query: RefundSplitRequestDto,
  ): Promise<BaseResponseDto<RefundSplitDto>> {
    return BaseResponseDto.success(
      RefundSplitDto.fromPreview(
        await this.orderPayments.refundSplit(locationId, orderId, query.amount),
      ),
    );
  }

  @ApiOperation({
    summary: 'Refund money of an order',
    description:
      'A new money movement on its own date (default now); the day of the original payment does not change. Works for sales and visit orders.',
  })
  @ApiCreatedResponse({ type: ApiResponse(OrderPaymentResponseDto) })
  @ApiBadRequestResponse({ description: 'PAYMENT_DATE_INVALID' })
  @ApiNotFoundResponse({ description: 'Order not found' })
  @ApiConflictResponse({
    description:
      'PAYMENT_REFUND_EXCEEDS_PAID: the amount is above what the order brought in net of its refunds; responseValue { paidAmount }. PAYMENT_IDEMPOTENCY_CONFLICT: responseValue { operationId }',
  })
  @Permissions(Write(Claim.ORDER))
  @Post(':orderId/refunds')
  async refund(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: RefundInputDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<OrderPaymentResponseDto>> {
    const operationId = await this.orderPayments.refund(
      locationId,
      orderId,
      dto,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ id: orderId, operationId });
  }

  @ApiOperation({
    summary: 'Void a payment operation',
    description:
      'For an operation recorded by mistake. Voids every active record of the payment or refund. Voiding it again changes nothing.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiNotFoundResponse({
    description: 'PAYMENT_OPERATION_NOT_FOUND: no such operation in the order',
  })
  @ApiConflictResponse({
    description:
      'PAYMENT_OPERATION_LINKED_TO_RETURN: a refund made with a product return. PAYMENT_VOID_HAS_REFUNDS: a payment while active refunds exist; change the payment instead. BOOKING_PAYMENT_NOT_ALLOWED: a refund of a deleted visit (voiding it would bring money back on record)',
  })
  @Permissions(Write(Claim.ORDER))
  @Post(':orderId/payment-operations/:operationId/void')
  @HttpCode(HttpStatus.OK)
  async voidPaymentOperation(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('operationId', ParseUUIDPipe) operationId: string,
    @Body() dto: VoidPaymentOperationDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    await this.orderPayments.voidPaymentOperation(
      locationId,
      orderId,
      operationId,
      dto,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ id: orderId });
  }

  @ApiOperation({
    summary: 'Delete an order',
    description: 'Only an active draft order can be deleted.',
  })
  @ApiNoContentResponse()
  @ApiConflictResponse({
    description:
      'ORDER_HAS_PAYMENTS: the payment journal has records of the order, voided ones included',
  })
  @Permissions(Write(Claim.ORDER))
  @Delete(':orderId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.mutations.delete(
      locationId,
      orderId,
      auditActorFromToken(token, locationId),
    );
  }
}
