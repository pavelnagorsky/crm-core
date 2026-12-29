import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PollingRateLimit } from '../../../../shared/decorators/polling-rate-limit.decorator.js';
import { PublicRateLimit } from '../../../../shared/decorators/public-rate-limit.decorator.js';
import { StrictRateLimit } from '../../../../shared/decorators/strict-rate-limit.decorator.js';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { PaymentDocumentLinkDto } from '../../dto/payment-document-link.dto.js';
import { PayByLinkResponseDto } from '../dto/pay-by-link-response.dto.js';
import { PayByLinkDto } from '../dto/pay-by-link.dto.js';
import { PaymentLinkTokenDto } from '../dto/payment-link-token.dto.js';
import { PaymentLinkViewDto } from '../dto/payment-link-view.dto.js';
import { PayPageService } from '../services/pay-page.service.js';

/** The token comes in the body: addresses are written into logs. */
@ApiTags('Public billing')
@Controller('public/payment-links')
@PublicRateLimit()
export class PublicPaymentLinksController {
  constructor(private readonly page: PayPageService) {}

  @Post('view')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get what a payment link is for',
    description:
      'An unknown, an expired and a switched off link answer the same.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentLinkViewDto) })
  async view(
    @Body() { token }: PaymentLinkTokenDto,
  ): Promise<BaseResponseDto<PaymentLinkViewDto>> {
    return BaseResponseDto.success(
      PaymentLinkViewDto.fromEntity(await this.page.view(token)),
    );
  }

  @Post('pay')
  @HttpCode(HttpStatus.OK)
  @StrictRateLimit()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Begin to pay by a link' })
  @ApiOkResponse({ type: ApiResponse(PayByLinkResponseDto) })
  @ApiConflictResponse({
    description:
      'PAYMENT_LINK_NOT_ACTIVE, PAYMENT_JUST_PAID, PAYMENT_STATUS_UNKNOWN, PAYMENT_OPENING, PAYMENT_IN_PROGRESS, ONLINE_PAYMENT_NOT_AVAILABLE',
  })
  @ApiBadGatewayResponse({ description: 'PAYMENT_PAGE_FAILED' })
  async pay(
    @Body() { token, email }: PayByLinkDto,
  ): Promise<BaseResponseDto<PayByLinkResponseDto>> {
    return BaseResponseDto.success(
      PayByLinkResponseDto.of(await this.page.pay(token, email || null)),
    );
  }

  @Post('check')
  @HttpCode(HttpStatus.OK)
  @PollingRateLimit()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Ask the payment company whether a link is paid',
    description: 'For the payer who has come back; answers as `view`.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentLinkViewDto) })
  async check(
    @Body() { token }: PaymentLinkTokenDto,
  ): Promise<BaseResponseDto<PaymentLinkViewDto>> {
    return BaseResponseDto.success(
      PaymentLinkViewDto.fromEntity(await this.page.check(token)),
    );
  }

  @Post('document')
  @HttpCode(HttpStatus.OK)
  @StrictRateLimit()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Get the confirmation of a payment by a link' })
  @ApiOkResponse({ type: ApiResponse(PaymentDocumentLinkDto) })
  @ApiNotFoundResponse({ description: 'PAYMENT_DOCUMENT_NOT_FOUND' })
  @ApiBadGatewayResponse({ description: 'PAYMENT_DOCUMENT_UNAVAILABLE' })
  async document(
    @Body() { token }: PaymentLinkTokenDto,
  ): Promise<BaseResponseDto<PaymentDocumentLinkDto>> {
    return BaseResponseDto.success(
      PaymentDocumentLinkDto.of(await this.page.document(token)),
    );
  }
}
