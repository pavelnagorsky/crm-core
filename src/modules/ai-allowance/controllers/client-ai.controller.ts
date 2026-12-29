import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { clientIp } from '../../../shared/http/request-context.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AiPackChoiceDto } from '../../billing/dto/ai-pack-choice.dto.js';
import { AiPackQuoteDto } from '../../billing/dto/ai-pack-quote.dto.js';
import { CreateAiPaymentDto } from '../../billing/dto/create-ai-payment.dto.js';
import { SubscriptionPaymentWithNextActionResponseDto } from '../../billing/dto/subscription-payment-with-next-action-response.dto.js';
import { BrandAiPurchaseService } from '../../billing/owner/services/brand-ai-purchase.service.js';
import { ClientAiStateDto } from '../dto/client-ai-state.dto.js';
import { ClientAiStateService } from '../services/client-ai-state.service.js';

@ApiTags('Client bot')
@Controller('brands/:brandId/client-bot/ai')
@Auth()
export class ClientAiController {
  constructor(
    private readonly states: ClientAiStateService,
    private readonly purchases: BrandAiPurchaseService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @ApiOperation({
    summary: 'Get the AI for clients of a brand',
    description: 'The trial, the paid term, dialogues, packs and the request.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientAiStateDto) })
  @ApiConflictResponse({ description: 'SUBSCRIPTION_NOT_STARTED' })
  async state(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientAiStateDto>> {
    return BaseResponseDto.success(
      ClientAiStateDto.of(await this.states.state(brandId, payload.sub)),
    );
  }

  @Post('trial')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Start the trial of the AI for clients',
    description: 'One for a business and one for a person.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientAiStateDto) })
  @ApiConflictResponse({ description: 'AI_TRIAL_USED, AI_OFF' })
  async startTrial(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientAiStateDto>> {
    return BaseResponseDto.success(
      ClientAiStateDto.of(await this.states.startTrial(brandId, payload.sub)),
    );
  }

  @Post('quote')
  @HttpCode(HttpStatus.OK)
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Get what a pack costs now',
    description:
      'A pack bigger than the current one: the difference for the paid months. Otherwise new months after the paid ones.',
  })
  @ApiOkResponse({ type: ApiResponse(AiPackQuoteDto) })
  @ApiConflictResponse({
    description: 'AI_PACK_NOT_AVAILABLE, SUBSCRIPTION_NOT_STARTED',
  })
  async quote(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: AiPackChoiceDto,
  ): Promise<BaseResponseDto<AiPackQuoteDto>> {
    return BaseResponseDto.success(
      AiPackQuoteDto.fromEntity(await this.purchases.quote(brandId, dto)),
    );
  }

  @Post('payments')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Request a payment for the AI for clients',
    description:
      'An open request for the AI is replaced, the one for the plan stays.',
  })
  @ApiOkResponse({
    type: ApiResponse(SubscriptionPaymentWithNextActionResponseDto),
  })
  @ApiConflictResponse({
    description:
      'AI_QUOTE_CHANGED: the amount is not expectedAmount any more. PAYMENT_QUOTE_CHANGED: the next charge is not. RENEWAL_NOT_AVAILABLE, AI_PACK_NOT_AVAILABLE, AI_OFF, SUBSCRIPTION_SUSPENDED, ONLINE_PAYMENT_NOT_AVAILABLE. About the open payment: PAYMENT_OPENING, PAYMENT_IN_PROGRESS, PAYMENT_JUST_PAID, PAYMENT_STATUS_UNKNOWN',
  })
  @ApiBadGatewayResponse({ description: 'PAYMENT_PAGE_FAILED' })
  async requestPayment(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: CreateAiPaymentDto,
    @TokenPayload() payload: TokenPayloadDto,
    @Req() req: Request,
  ): Promise<BaseResponseDto<SubscriptionPaymentWithNextActionResponseDto>> {
    return BaseResponseDto.success(
      SubscriptionPaymentWithNextActionResponseDto.fromEntity(
        await this.purchases.request(brandId, dto, payload.sub, clientIp(req)),
      ),
    );
  }

  @Delete('payments/pending')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Cancel the open request for the AI for clients',
    description: 'Without one nothing happens.',
  })
  @ApiNoContentResponse()
  @ApiConflictResponse({
    description:
      'PAYMENT_OPENING, PAYMENT_IN_PROGRESS, PAYMENT_JUST_PAID, PAYMENT_STATUS_UNKNOWN',
  })
  async cancelPending(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<void> {
    await this.purchases.cancelPending(brandId, payload.sub);
  }
}
