import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AiFeature, Prisma, SubscriptionPaymentPurpose } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { AiAddonService } from '../../billing/addons/services/ai-addon.service.js';
import { BillingActors } from '../../billing/constants/billing-actors.js';
import { GiveAiDaysDto } from '../../billing/dto/give-ai-days.dto.js';
import { GiveAiDialogsDto } from '../../billing/dto/give-ai-dialogs.dto.js';
import { RecordAiPaymentDto } from '../../billing/dto/record-ai-payment.dto.js';
import { UpdateAiOwnTermsDto } from '../../billing/dto/update-ai-own-terms.dto.js';
import { ManualPaymentService } from '../../billing/payments/services/manual-payment.service.js';
import { SubscriptionPaymentService } from '../../billing/payments/services/subscription-payment.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { AdminClientAi } from '../interfaces/admin-client-ai.interface.js';
import { AiAllowanceService } from './ai-allowance.service.js';
import { AiSpendingService } from './ai-spending.service.js';
import { ClientAiAllowanceService } from './client-ai-allowance.service.js';

const FEATURE = AiFeature.CLIENT_BOOKING;
const RECENT_PAYMENTS = 20;

/** What an administrator of Klendo sees and does with the AI for clients of a business. */
@Injectable()
export class AdminClientAiService {
  constructor(
    private readonly db: DatabaseService,
    private readonly addons: AiAddonService,
    private readonly manual: ManualPaymentService,
    private readonly payments: SubscriptionPaymentService,
    private readonly clients: ClientAiAllowanceService,
    private readonly allowance: AiAllowanceService,
    private readonly spending: AiSpendingService,
    private readonly brands: BrandService,
  ) {}

  async find(brandId: string, now = new Date()): Promise<AdminClientAi> {
    const terms = await this.addons.terms(brandId, FEATURE, undefined, now);
    if (!terms) throw new NotFoundException('Subscription not found');
    const scope = { brandId, feature: FEATURE };
    const [usage, used, cost, payments, brandName] = await Promise.all([
      this.clients.usageOf(brandId, terms, now),
      this.allowance.usedByPeriod(
        scope,
        terms.months.map(({ id }) => id),
      ),
      this.spending.costOfMonth(scope, now),
      this.payments.findRecentForBrand(
        brandId,
        RECENT_PAYMENTS,
        SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
      ),
      this.brands.findName(brandId),
    ]);
    return {
      terms,
      usage,
      months: terms.months
        .map((month) => ({ ...month, used: used.get(month.id) ?? 0 }))
        .reverse(),
      cost,
      payments,
      brandName,
    };
  }

  async recordPayment(
    brandId: string,
    dto: RecordAiPaymentDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminClientAi> {
    await this.manual.recordAiPayment(
      brandId,
      {
        kind: dto.kind,
        dialogs: dto.dialogs,
        billingPeriod: dto.billingPeriod,
        operationId: dto.operationId,
        amount: new Prisma.Decimal(dto.amount),
        currency: dto.currency,
        paidAt: new Date(dto.paidAt),
        method: dto.method,
        reference: dto.reference ?? null,
        adminNote: dto.adminNote ?? null,
        replacePending: dto.replacePending ?? false,
        actor: BillingActors.admin(actorId),
      },
      now,
    );
    return this.find(brandId, now);
  }

  async giveDays(
    brandId: string,
    { days, reason }: GiveAiDaysDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminClientAi> {
    await this.addons.giveDays(
      brandId,
      FEATURE,
      { days, reason },
      BillingActors.admin(actorId),
      now,
    );
    return this.find(brandId, now);
  }

  /** To the paid month that goes on, or off the counter of the trial. */
  async giveDialogs(
    brandId: string,
    { dialogs, reason }: GiveAiDialogsDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminClientAi> {
    await this.db.$transaction(async (tx) => {
      const terms = await this.addons.lockTerms(brandId, FEATURE, tx, now);
      if (!terms) throw new NotFoundException('Subscription not found');
      const source = await this.clients.source(terms, tx, now);
      if (!source)
        throw new AppException(ErrorCode.AI_NO_PERIOD, HttpStatus.CONFLICT);
      const { isTrial, period } = source;
      if (isTrial)
        await this.allowance.giveBack(
          { brandId, feature: FEATURE },
          period,
          dialogs,
          tx,
        );
      await this.addons.giveDialogs(
        terms,
        FEATURE,
        { periodId: isTrial ? null : period, dialogs, reason },
        BillingActors.admin(actorId),
        tx,
      );
    });
    return this.find(brandId, now);
  }

  async setOwnTerms(
    brandId: string,
    { pack, enabled, reason }: UpdateAiOwnTermsDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminClientAi> {
    await this.addons.setOwnTerms(
      brandId,
      FEATURE,
      {
        pack: pack && {
          dialogs: pack.dialogs,
          price: new Prisma.Decimal(pack.price),
        },
        enabled,
        reason,
      },
      BillingActors.admin(actorId),
      now,
    );
    return this.find(brandId, now);
  }
}
