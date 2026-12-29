import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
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
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../../auth/guards/platform-admin.guard.js';
import { AdminSubscriptionPaymentDto } from '../../dto/admin-subscription-payment.dto.js';
import { CloseMoneyDto } from '../../dto/close-money.dto.js';
import { PreviewRefundRequestDto } from '../../dto/preview-refund-request.dto.js';
import { RecordMoneyBackDto } from '../../dto/record-money-back.dto.js';
import { RecordOutsideRefundDto } from '../../dto/record-outside-refund.dto.js';
import { RefundMoneyDto } from '../../dto/refund-money.dto.js';
import { RefundPaymentDto } from '../../dto/refund-payment.dto.js';
import { RefundPreviewDto } from '../../dto/refund-preview.dto.js';
import { AdminPaymentWithBrand } from '../../interfaces/admin-payment-with-brand.interface.js';
import { AdminPaymentMoneyService } from '../services/admin-payment-money.service.js';

@ApiTags('Billing administration')
@Controller('admin/billing')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
@ApiNotFoundResponse({ description: 'Payment or money not found' })
export class AdminPaymentMoneyController {
  constructor(private readonly money: AdminPaymentMoneyService) {}

  @Post('payments/:id/refunds/preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get what a refund of a payment would be',
    description:
      'The amount by the rule and what becomes of the access. Nothing is written.',
  })
  @ApiOkResponse({ type: ApiResponse(RefundPreviewDto) })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description: 'BILLING_REFUND_NOT_POSSIBLE, BILLING_REFUND_LATER_UPGRADE',
  })
  async preview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PreviewRefundRequestDto,
  ): Promise<BaseResponseDto<RefundPreviewDto>> {
    return BaseResponseDto.success(
      RefundPreviewDto.of(
        await this.money.preview(id, dto.reason, dto.requestedOn),
      ),
    );
  }

  @Post('payments/:id/refunds')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Return the money of a payment',
    description:
      'Through the payment company that took it; the access changes when the money has gone. A payment made by hand is returned by hand, and this writes it down.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description:
      'BILLING_REFUND_NOT_POSSIBLE, BILLING_REFUND_PENDING, BILLING_REFUND_CHANGED, BILLING_REFUND_TOO_BIG, BILLING_REFUND_COMMENT_REQUIRED, BILLING_REFUND_REFERENCE_REQUIRED, BILLING_REFUND_ACCESS_INVALID, BILLING_REFUND_LATER_UPGRADE, BILLING_REFUND_NOT_SUPPORTED, PAYMENT_JUST_PAID',
  })
  async refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundPaymentDto,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    return respond(await this.money.refund(id, dto, sub));
  }

  @Post('payments/:id/refunds/outside')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Write down a refund made past us',
    description: 'Nothing is sent to the payment company.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description:
      'BILLING_REFUND_NOT_POSSIBLE, BILLING_REFUND_PENDING, BILLING_REFUND_TOO_BIG, BILLING_REFUND_ACCESS_INVALID',
  })
  async recordOutside(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordOutsideRefundDto,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    return respond(await this.money.recordOutside(id, dto, sub));
  }

  @Post('money/:id/refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Return money that bought nothing' })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiConflictResponse({
    description:
      'BILLING_REFUND_NOT_POSSIBLE, BILLING_REFUND_PENDING, BILLING_REFUND_CHANGED, BILLING_REFUND_NOT_SUPPORTED, PAYMENT_JUST_PAID',
  })
  async refundMoney(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundMoneyDto,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    return respond(await this.money.refundMoney(id, dto, sub));
  }

  @Post('money/:id/apply')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Give what the money was for after all' })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiConflictResponse({
    description:
      'BILLING_MONEY_NOT_APPLICABLE, BILLING_REFUND_PENDING, AI_UPGRADE_OUTDATED, PAYMENT_JUST_PAID',
  })
  async apply(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    return respond(await this.money.apply(id, sub));
  }

  @Post('money/:id/record')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Put the access in order after a refund past us or a dispute',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiConflictResponse({
    description:
      'BILLING_REFUND_NOT_POSSIBLE, BILLING_REFUND_PENDING, BILLING_REFUND_ACCESS_INVALID',
  })
  async record(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordMoneyBackDto,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    return respond(await this.money.record(id, dto, sub));
  }

  @Post('money/:id/close')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave the money and the access as they are' })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiConflictResponse({
    description: 'BILLING_MONEY_RESOLVED, BILLING_REFUND_PENDING',
  })
  async close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseMoneyDto,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    return respond(await this.money.close(id, dto.comment, sub));
  }
}

const respond = ({ payment, brandName }: AdminPaymentWithBrand) =>
  BaseResponseDto.success(
    AdminSubscriptionPaymentDto.fromAdmin(payment, brandName),
  );
