import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../../auth/guards/platform-admin.guard.js';
import { AdminSubscriptionDetailsResponseDto } from '../../dto/admin-subscription-details-response.dto.js';
import { AdminSubscriptionItemDto } from '../../dto/admin-subscription-item.dto.js';
import { AdminSubscriptionsRequestDto } from '../../dto/admin-subscriptions-request.dto.js';
import { AdminSubscriptionsResponseDto } from '../../dto/admin-subscriptions-response.dto.js';
import { AssignSubscriptionPlanDto } from '../../dto/assign-subscription-plan.dto.js';
import { BrandWithoutSubscriptionDto } from '../../dto/brand-without-subscription.dto.js';
import { BrandsWithoutSubscriptionRequestDto } from '../../dto/brands-without-subscription-request.dto.js';
import { BrandsWithoutSubscriptionResponseDto } from '../../dto/brands-without-subscription-response.dto.js';
import { BillingReasonDto } from '../../dto/billing-reason.dto.js';
import { ChangeSubscriptionCountryDto } from '../../dto/change-subscription-country.dto.js';
import { ExtendTrialsResponseDto } from '../../dto/extend-trials-response.dto.js';
import { ExtendTrialsDto } from '../../dto/extend-trials.dto.js';
import { PaymentPreviewDto } from '../../dto/payment-preview.dto.js';
import { PreviewRecordedPaymentDto } from '../../dto/preview-recorded-payment.dto.js';
import { ProlongSubscriptionResponseDto } from '../../dto/prolong-subscription-response.dto.js';
import { ProlongSubscriptionDto } from '../../dto/prolong-subscription.dto.js';
import { RecordSubscriptionPaymentDto } from '../../dto/record-subscription-payment.dto.js';
import { SetAiLimitDto } from '../../dto/set-ai-limit.dto.js';
import { StartSubscriptionDto } from '../../dto/start-subscription.dto.js';
import { PLAN_AI_FEATURES } from '../../constants/plan-ai-features.js';
import type { PlanAiFeature } from '../../interfaces/plan-ai-feature.type.js';
import { AdminSubscriptionDetails } from '../../interfaces/admin-subscription-details.interface.js';
import { RENEWAL_PURPOSES } from '../../renewals/constants/renewal-purposes.js';
import type { RenewalPurpose } from '../../renewals/interfaces/renewal-purpose.type.js';
import { AdminSubscriptionBillingService } from '../services/admin-subscription-billing.service.js';
import { AdminSubscriptionLifecycleService } from '../services/admin-subscription-lifecycle.service.js';
import { AdminSubscriptionsQueryService } from '../services/admin-subscriptions-query.service.js';

import { BrandsWithoutSubscriptionService } from '../services/brands-without-subscription.service.js';

@ApiTags('Billing administration')
@Controller('admin/billing/subscriptions')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
export class AdminSubscriptionsController {
  constructor(
    private readonly query: AdminSubscriptionsQueryService,
    private readonly lifecycle: AdminSubscriptionLifecycleService,
    private readonly billing: AdminSubscriptionBillingService,
    private readonly without: BrandsWithoutSubscriptionService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Search subscriptions',
    description:
      'By state, plan, country, dates, open request, limits, business or owner. By default whose access ends next is first.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionsResponseDto) })
  async search(
    @Query() dto: AdminSubscriptionsRequestDto,
  ): Promise<BaseResponseDto<AdminSubscriptionsResponseDto>> {
    const { items, totalItems } = await this.query.search(dto);
    return BaseResponseDto.success(
      new AdminSubscriptionsResponseDto(
        items.map(AdminSubscriptionItemDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Post('extend-trials')
  @ApiOperation({
    summary: 'Extend several trials',
    description:
      'Trials of never-paid subscriptions (TRIAL, PAST_DUE, EXPIRED), to a date. dryRun only counts them.',
  })
  @ApiOkResponse({ type: ApiResponse(ExtendTrialsResponseDto) })
  async extendTrials(
    @Body() dto: ExtendTrialsDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ExtendTrialsResponseDto>> {
    const count = await this.lifecycle.extendTrials(dto, payload.sub);
    return BaseResponseDto.success(
      ExtendTrialsResponseDto.of(count, dto.dryRun ?? false),
    );
  }

  // Before `:brandId`, which takes only a UUID.
  @Get('without')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'List businesses without a subscription',
    description: 'The newest first, deleted ones left out.',
  })
  @ApiOkResponse({ type: ApiResponse(BrandsWithoutSubscriptionResponseDto) })
  async searchWithout(
    @Query() dto: BrandsWithoutSubscriptionRequestDto,
  ): Promise<BaseResponseDto<BrandsWithoutSubscriptionResponseDto>> {
    const { items, totalItems } = await this.without.search(dto);
    return BaseResponseDto.success(
      new BrandsWithoutSubscriptionResponseDto(
        items.map(BrandWithoutSubscriptionDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Get(':brandId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get the subscription details of a brand',
    description: 'With usage, latest payments and events.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription not found' })
  async findOne(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(this.query.findSubscription(brandId));
  }

  @Post(':brandId/start')
  @ApiOperation({
    summary: 'Start a trial',
    description: 'For a brand that has no subscription (e.g. a seeded one).',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Brand not found' })
  @ApiConflictResponse({ description: 'SUBSCRIPTION_ALREADY_EXISTS' })
  async start(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: StartSubscriptionDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(this.lifecycle.start(brandId, dto, payload.sub));
  }

  @Post(':brandId/prolong')
  @ApiOperation({
    summary: 'Prolong the access without a payment',
    description:
      'By days or until a date. The trial gets longer while nothing was paid or given, afterwards free days follow the paid period (a GIFT payment). dryRun only counts the new end.',
  })
  @ApiOkResponse({ type: ApiResponse(ProlongSubscriptionResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription not found (dryRun)' })
  @ApiBadRequestResponse({
    description:
      'Exactly one of days and until is required, and until must be after the current end',
  })
  @ApiConflictResponse({ description: 'SUBSCRIPTION_NOT_STARTED' })
  async prolong(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: ProlongSubscriptionDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ProlongSubscriptionResponseDto>> {
    return BaseResponseDto.success(
      ProlongSubscriptionResponseDto.of(
        await this.billing.prolong(brandId, dto, payload.sub),
        dto.dryRun ?? false,
      ),
    );
  }

  @Post(':brandId/payments/preview')
  @ApiOperation({
    summary: 'Get the access end a recorded payment would give',
    description:
      'For the plan or the AI. Nothing is written; refuses what the payment itself would refuse.',
  })
  @ApiOkResponse({ type: ApiResponse(PaymentPreviewDto) })
  @ApiNotFoundResponse({ description: 'Subscription or plan not found' })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description: 'BILLING_PLAN_NOT_AVAILABLE, AI_UPGRADE_OUTDATED',
  })
  async previewPayment(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: PreviewRecordedPaymentDto,
  ): Promise<BaseResponseDto<PaymentPreviewDto>> {
    return BaseResponseDto.success(
      PaymentPreviewDto.of(await this.billing.previewPayment(brandId, dto)),
    );
  }

  @Post(':brandId/payments')
  @ApiOperation({
    summary: 'Record a payment',
    description: 'Received outside the request flow; applied at once.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription or plan not found' })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description:
      'BILLING_PLAN_NOT_AVAILABLE; SUBSCRIPTION_PAYMENT_PENDING with the open request in the payload: confirm it or repeat with replacePending',
  })
  async recordPayment(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: RecordSubscriptionPaymentDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(this.billing.recordPayment(brandId, dto, payload.sub));
  }

  @Put(':brandId/plan')
  @ApiOperation({
    summary: 'Assign a plan and custom terms',
    description:
      'null clears a custom value. A plan change cancels the open request.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription or plan not found' })
  @ApiConflictResponse({ description: 'BILLING_PLAN_NOT_AVAILABLE' })
  async assignPlan(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: AssignSubscriptionPlanDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(this.billing.assignPlan(brandId, dto, payload.sub));
  }

  @Post(':brandId/custom-plan/close')
  @ApiOperation({
    summary: 'Close the request for the network plan',
    description:
      'Without a plan, with the reason in the history. Changes nothing when no request is open.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiConflictResponse({ description: 'SUBSCRIPTION_NOT_STARTED' })
  async closeCustomPlan(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: BillingReasonDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(
      this.lifecycle.closeCustomPlan(brandId, dto.reason, payload.sub),
    );
  }

  @Put(':brandId/country')
  @ApiOperation({ summary: 'Change the pricing country of a subscription' })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription not found' })
  @ApiConflictResponse({
    description:
      'PAYMENT_OPENING, PAYMENT_IN_PROGRESS, PAYMENT_JUST_PAID: about the open payment',
  })
  async changeCountry(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: ChangeSubscriptionCountryDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(
      this.lifecycle.changeCountry(brandId, dto, payload.sub),
    );
  }

  @Put(':brandId/ai/:feature')
  @ApiOperation({
    summary: 'Set the own limit of the AI for a brand',
    description: 'The plan, its term and payments stay.',
  })
  @ApiParam({
    name: 'feature',
    enum: PLAN_AI_FEATURES,
    enumName: 'PlanAiFeature',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription not found' })
  async setAiLimit(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('feature', new ParseEnumPipe(PLAN_AI_FEATURES))
    feature: PlanAiFeature,
    @Body() dto: SetAiLimitDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(
      this.lifecycle.setAiLimit(brandId, feature, dto, payload.sub),
    );
  }

  @Post(':brandId/suspend')
  @ApiOperation({
    summary: 'Suspend a brand',
    description: 'Manual suspension (SUSPENDED).',
  })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription not found' })
  async suspend(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: BillingReasonDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(
      this.lifecycle.suspend(brandId, dto.reason, payload.sub),
    );
  }

  @Post(':brandId/resume')
  @ApiOperation({ summary: 'Lift a manual suspension' })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiNotFoundResponse({ description: 'Subscription not found' })
  async resume(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(this.lifecycle.resume(brandId, payload.sub));
  }

  @Post(':brandId/auto-renewal/:purpose/disable')
  @ApiOperation({
    summary: 'Switch auto-renewal off',
    description:
      'On the request of the client; the owners get a letter. The card is deleted with the last one.',
  })
  @ApiParam({ name: 'purpose', enum: RENEWAL_PURPOSES })
  @ApiOkResponse({ type: ApiResponse(AdminSubscriptionDetailsResponseDto) })
  @ApiConflictResponse({ description: 'SUBSCRIPTION_NOT_STARTED' })
  async disableRenewal(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('purpose', new ParseEnumPipe(RENEWAL_PURPOSES))
    purpose: RenewalPurpose,
    @Body() dto: BillingReasonDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return this.details(
      this.lifecycle.disableRenewal(brandId, purpose, dto.reason, payload.sub),
    );
  }

  private async details(
    pending: Promise<AdminSubscriptionDetails>,
  ): Promise<BaseResponseDto<AdminSubscriptionDetailsResponseDto>> {
    return BaseResponseDto.success(
      AdminSubscriptionDetailsResponseDto.fromDetails(await pending),
    );
  }
}
