import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingPlanStatus,
  Prisma,
  Subscription,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { AssignSubscriptionPlanDto } from '../../dto/assign-subscription-plan.dto.js';
import { ExtendSubscriptionDto } from '../../dto/extend-subscription.dto.js';
import { RecordSubscriptionPaymentDto } from '../../dto/record-subscription-payment.dto.js';
import { AssignPlanInput } from '../../interfaces/assign-plan-input.interface.js';
import { AdminSubscriptionDetails } from '../../interfaces/admin-subscription-details.interface.js';
import { ManualPaymentService } from '../../payments/services/manual-payment.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { SubscriptionPlanService } from '../../subscriptions/services/subscription-plan.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AdminSubscriptionsQueryService } from './admin-subscriptions-query.service.js';

/** Admin actions on what the brand pays for: plan and terms, offline payments, free days. */
@Injectable()
export class AdminSubscriptionBillingService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly subscriptionPlans: SubscriptionPlanService,
    private readonly requests: PaymentRequestService,
    private readonly manual: ManualPaymentService,
    private readonly plans: BillingPlanService,
    private readonly query: AdminSubscriptionsQueryService,
  ) {}

  /** Plan and custom terms (PUT .../plan). Another plan or price cancels the open request. */
  async assignPlan(
    brandId: string,
    dto: AssignSubscriptionPlanDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminSubscriptionDetails> {
    const actor = BillingActors.admin(actorId);
    const plan = await this.plans.findByCode(dto.planCode);
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const planChanged = plan.id !== subscription.planId;
      if (planChanged && plan.status === BillingPlanStatus.ARCHIVED)
        throw new AppException(
          ErrorCode.BILLING_PLAN_NOT_AVAILABLE,
          HttpStatus.CONFLICT,
        );
      const terms = {
        customCurrency: dto.customCurrency,
        customMonthlyPrice: decimal(dto.customMonthlyPrice),
        customYearlyPrice: decimal(dto.customYearlyPrice),
      };
      if (planChanged || pricesChange(subscription, terms))
        await this.requests.cancelPending(
          subscription,
          SubscriptionPaymentPurpose.PLAN,
          actor,
          planChanged ? 'plan_changed' : 'terms_changed',
          tx,
        );
      return this.subscriptionPlans.assignPlan(
        subscription,
        {
          plan,
          billingPeriod: dto.billingPeriod,
          customStaffLimit: dto.customStaffLimit,
          customLocationLimit: dto.customLocationLimit,
          ...terms,
          convertRemaining: dto.convertRemaining,
          reason: dto.reason,
        },
        actor,
        tx,
        now,
      );
    });
    return this.query.findSubscription(brandId, now);
  }

  /** «Записать оплату»: created PAID and applied at once. */
  async recordPayment(
    brandId: string,
    dto: RecordSubscriptionPaymentDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminSubscriptionDetails> {
    const plan = await this.plans.findByCode(dto.planCode);
    await this.manual.recordPayment(
      brandId,
      {
        plan,
        billingPeriod: dto.billingPeriod,
        amount: new Prisma.Decimal(dto.amount),
        currency: dto.currency,
        paidAt: new Date(dto.paidAt),
        method: dto.method,
        reference: dto.reference ?? null,
        adminNote: dto.adminNote ?? null,
        actor: BillingActors.admin(actorId),
      },
      now,
    );
    return this.query.findSubscription(brandId, now);
  }

  /** «Продлить без оплаты». */
  async extend(
    brandId: string,
    dto: ExtendSubscriptionDto,
    actorId: string,
  ): Promise<AdminSubscriptionDetails> {
    await this.manual.extendComplimentary(brandId, {
      days: dto.days,
      until: dto.until,
      reason: dto.reason,
      actor: BillingActors.admin(actorId),
    });
    return this.query.findSubscription(brandId);
  }
}

/** undefined keeps the field, null clears it. */
function decimal(
  value: string | null | undefined,
): Prisma.Decimal | null | undefined {
  return value === undefined || value === null
    ? value
    : new Prisma.Decimal(value);
}

type PriceTerms = Pick<
  AssignPlanInput,
  'customCurrency' | 'customMonthlyPrice' | 'customYearlyPrice'
>;

/** The open request has the amount agreed before. */
function pricesChange(current: Subscription, terms: PriceTerms): boolean {
  const differs = (
    next: Prisma.Decimal | null | undefined,
    now: Prisma.Decimal | null,
  ) => next !== undefined && (next && now ? !next.eq(now) : next !== now);
  return (
    differs(terms.customMonthlyPrice, current.customMonthlyPrice) ||
    differs(terms.customYearlyPrice, current.customYearlyPrice) ||
    (terms.customCurrency !== undefined &&
      (terms.customCurrency?.toUpperCase() ?? null) !== current.customCurrency)
  );
}
