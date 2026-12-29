import { HttpStatus, Injectable } from '@nestjs/common';
import { AiFeature, SubscriptionPaymentPurpose } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { AiAddonService } from '../../billing/addons/services/ai-addon.service.js';
import { BrandAiPurchaseService } from '../../billing/owner/services/brand-ai-purchase.service.js';
import { AutoRenewalService } from '../../billing/renewals/services/auto-renewal.service.js';
import { ClientAiStatus } from '../enums/client-ai-status.enum.js';
import { ClientAiState } from '../interfaces/client-ai-state.interface.js';
import { AiSettings } from './ai-settings.service.js';
import { ClientAiAllowanceService } from './client-ai-allowance.service.js';

const FEATURE = AiFeature.CLIENT_BOOKING;

/** The screen of the AI for clients in the cabinet. */
@Injectable()
export class ClientAiStateService {
  constructor(
    private readonly settings: AiSettings,
    private readonly addons: AiAddonService,
    private readonly allowance: ClientAiAllowanceService,
    private readonly purchases: BrandAiPurchaseService,
    private readonly renewals: AutoRenewalService,
  ) {}

  async state(
    brandId: string,
    userId: string,
    now = new Date(),
  ): Promise<ClientAiState> {
    const terms = await this.addons.terms(brandId, FEATURE, undefined, now);
    if (!terms)
      throw new AppException(
        ErrorCode.SUBSCRIPTION_NOT_STARTED,
        HttpStatus.CONFLICT,
      );
    const { subscription } = terms;
    const [usage, offers, pendingPayment, hasTried, autoRenewal, card] =
      await Promise.all([
        this.allowance.usageOf(brandId, terms, now),
        this.purchases.offers(terms),
        this.purchases.pending(brandId),
        this.addons.hasTried(userId, FEATURE),
        this.renewals.view(
          subscription,
          SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
          now,
        ),
        this.renewals.card(subscription),
      ]);
    return {
      isAvailable: this.settings.enabled,
      terms,
      usage,
      canTry: usage.status === ClientAiStatus.NEW && !hasTried,
      offers,
      pendingPayment,
      autoRenewal,
      card,
    };
  }

  async startTrial(
    brandId: string,
    userId: string,
    now = new Date(),
  ): Promise<ClientAiState> {
    if (!this.settings.enabled)
      throw new AppException(ErrorCode.AI_OFF, HttpStatus.CONFLICT, {
        brandId,
      });
    await this.addons.startTrial(brandId, FEATURE, userId, now);
    return this.state(brandId, userId, now);
  }
}
