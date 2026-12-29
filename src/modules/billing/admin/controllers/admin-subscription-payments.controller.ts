import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import type { DownloadResponse } from '../../../../shared/export/xlsx-download.js';
import { xlsxDownload } from '../../../../shared/export/xlsx-download.js';
import { XlsxUtils } from '../../../../shared/xlsx/xlsx.utils.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../../auth/guards/platform-admin.guard.js';
import { AdminSubscriptionPaymentDto } from '../../dto/admin-subscription-payment.dto.js';
import { AdminSubscriptionPaymentsRequestDto } from '../../dto/admin-subscription-payments-request.dto.js';
import { AdminSubscriptionPaymentsResponseDto } from '../../dto/admin-subscription-payments-response.dto.js';
import { CancelSubscriptionPaymentDto } from '../../dto/cancel-subscription-payment.dto.js';
import { ConfirmSubscriptionPaymentDto } from '../../dto/confirm-subscription-payment.dto.js';
import { PaymentPreviewDto } from '../../dto/payment-preview.dto.js';
import { PaymentsSummaryRequestDto } from '../../dto/payments-summary-request.dto.js';
import { PaymentsSummaryDto } from '../../dto/payments-summary.dto.js';
import { PreviewPaymentRequestDto } from '../../dto/preview-payment-request.dto.js';
import { AdminSubscriptionPaymentsService } from '../services/admin-subscription-payments.service.js';

@ApiTags('Billing administration')
@Controller('admin/billing/payments')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
export class AdminSubscriptionPaymentsController {
  constructor(private readonly payments: AdminSubscriptionPaymentsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Search payments',
    description:
      'By status, purpose, business and period: a paid one by the date of the payment, the rest by the date of the request.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentsResponseDto) })
  async search(
    @Query() dto: AdminSubscriptionPaymentsRequestDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentsResponseDto>> {
    const { items, totalItems, brandNames } = await this.payments.search(dto);
    return BaseResponseDto.success(
      new AdminSubscriptionPaymentsResponseDto(
        items.map((p) =>
          AdminSubscriptionPaymentDto.fromAdmin(
            p,
            brandNames.get(p.brandId) ?? null,
          ),
        ),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get the payment totals of a period',
    description:
      'By currency: money received, of it for plans and for the AI, the same for the previous period, and open requests. Whole calendar months are compared with whole months.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentsSummaryDto) })
  @ApiBadRequestResponse({ description: 'The period must end after it starts' })
  async summary(
    @Query() dto: PaymentsSummaryRequestDto,
  ): Promise<BaseResponseDto<PaymentsSummaryDto>> {
    return BaseResponseDto.success(
      PaymentsSummaryDto.of(await this.payments.summary(dto)),
    );
  }

  @Get('export')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Export payments as XLSX',
    description:
      'Every payment of the list with the same filters and order; page and pageSize are not used.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'xlsx payments-<date>.xlsx' })
  async export(
    @Query() dto: AdminSubscriptionPaymentsRequestDto,
    @Res({ passthrough: true }) res: DownloadResponse,
  ): Promise<StreamableFile> {
    return xlsxDownload(res, await this.payments.export(dto));
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Get a payment' })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  async find(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    const { payment, brandName } = await this.payments.find(id);
    return BaseResponseDto.success(
      AdminSubscriptionPaymentDto.fromAdmin(payment, brandName),
    );
  }

  @Post(':id/preview')
  @ApiOperation({
    summary: 'Get the access end the confirmation of a request would give',
    description:
      'Nothing is written; refuses what the confirmation would refuse.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentPreviewDto) })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description:
      'SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE, BILLING_PLAN_NOT_AVAILABLE, AI_UPGRADE_OUTDATED',
  })
  async preview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PreviewPaymentRequestDto,
  ): Promise<BaseResponseDto<PaymentPreviewDto>> {
    return BaseResponseDto.success(
      PaymentPreviewDto.of(await this.payments.previewConfirm(id, dto.paidAt)),
    );
  }

  @Post(':id/details-sent')
  @ApiOperation({
    summary: 'Mark the payment details as sent',
    description: 'Only of an open request. A repeat keeps the first date.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  @ApiConflictResponse({ description: 'SUBSCRIPTION_PAYMENT_NOT_OPEN' })
  async markDetailsSent(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    const { payment, brandName } = await this.payments.markDetailsSent(
      id,
      payload.sub,
    );
    return BaseResponseDto.success(
      AdminSubscriptionPaymentDto.fromAdmin(payment, brandName),
    );
  }

  @Post(':id/confirm')
  @ApiOperation({
    summary: 'Confirm a payment received by a manager',
    description:
      'Marks a MANUAL request as paid for its requested amount and applies it. A repeated call changes nothing.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description:
      'SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE. About an online payment open for the same: PAYMENT_OPENING, PAYMENT_IN_PROGRESS, PAYMENT_JUST_PAID',
  })
  async confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmSubscriptionPaymentDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    const { payment, brandName } = await this.payments.confirm(
      id,
      dto,
      payload.sub,
    );
    return BaseResponseDto.success(
      AdminSubscriptionPaymentDto.fromAdmin(payment, brandName),
    );
  }

  @Post(':id/cancel')
  @ApiOperation({
    summary: 'Cancel a payment request',
    description:
      'An open request, or an expired one to close it without a payment.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionPaymentDto) })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  @ApiConflictResponse({ description: 'SUBSCRIPTION_PAYMENT_NOT_CANCELABLE' })
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelSubscriptionPaymentDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionPaymentDto>> {
    const { payment, brandName } = await this.payments.cancel(
      id,
      dto,
      payload.sub,
    );
    return BaseResponseDto.success(
      AdminSubscriptionPaymentDto.fromAdmin(payment, brandName),
    );
  }
}
