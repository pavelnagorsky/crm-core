import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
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
import { CreatePaymentLinkDto } from '../dto/create-payment-link.dto.js';
import { PaymentLinkPreviewDto } from '../dto/payment-link-preview.dto.js';
import { PaymentLinkDto } from '../dto/payment-link.dto.js';
import { PaymentLinksRequestDto } from '../dto/payment-links-request.dto.js';
import { PaymentLinksResponseDto } from '../dto/payment-links-response.dto.js';
import { PreviewPaymentLinkDto } from '../dto/preview-payment-link.dto.js';
import { AdminPaymentLinksService } from '../services/admin-payment-links.service.js';

const REFUSALS =
  'SUBSCRIPTION_NOT_STARTED, SUBSCRIPTION_SUSPENDED, BILLING_PLAN_NOT_AVAILABLE, BILLING_PLAN_PRICE_MISSING, SUBSCRIPTION_PLAN_MANAGED_BY_SUPPORT, PLAN_USAGE_EXCEEDS_LIMITS, AI_OFF, AI_PACK_NOT_AVAILABLE';

@ApiTags('Billing administration')
@Controller('admin/billing/payment-links')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
@ApiNotFoundResponse({ description: 'Business or link not found' })
export class AdminPaymentLinksController {
  constructor(private readonly links: AdminPaymentLinksService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get what a payment link would sell',
    description:
      'The amount and the last moment of the link. Nothing is written.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentLinkPreviewDto) })
  @ApiConflictResponse({ description: REFUSALS })
  async preview(
    @Body() dto: PreviewPaymentLinkDto,
  ): Promise<BaseResponseDto<PaymentLinkPreviewDto>> {
    return BaseResponseDto.success(
      PaymentLinkPreviewDto.fromEntity(await this.links.preview(dto)),
    );
  }

  @Post()
  @ApiOperation({
    summary: 'Make a payment link',
    description:
      'Whoever has it pays without a sign-in. A link for the plan or for the AI switches off the one before.',
  })
  @ApiCreatedResponse({ type: ApiResponse(PaymentLinkDto) })
  @ApiConflictResponse({
    description: `PAYMENT_QUOTE_CHANGED, ONLINE_PAYMENT_NOT_AVAILABLE, ${REFUSALS}`,
  })
  async create(
    @Body() dto: CreatePaymentLinkDto,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<PaymentLinkDto>> {
    return BaseResponseDto.success(
      PaymentLinkDto.fromEntity(await this.links.create(dto, sub)),
    );
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'List payment links',
    description: 'The newest first.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentLinksResponseDto) })
  async search(
    @Query() dto: PaymentLinksRequestDto,
  ): Promise<BaseResponseDto<PaymentLinksResponseDto>> {
    const { items, totalItems } = await this.links.search(dto);
    return BaseResponseDto.success(
      new PaymentLinksResponseDto(
        items.map(PaymentLinkDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Switch a payment link off',
    description: 'A payment somebody has begun by it is closed too.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentLinkDto) })
  @ApiConflictResponse({
    description: 'PAYMENT_LINK_NOT_ACTIVE, PAYMENT_JUST_PAID',
  })
  async revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<PaymentLinkDto>> {
    return BaseResponseDto.success(
      PaymentLinkDto.fromEntity(await this.links.revoke(id, sub)),
    );
  }
}
