import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingPlanStatus,
  Prisma,
  Subscription,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { PaymentCloseReason } from '../../enums/payment-close-reason.enum.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { AssignSubscriptionPlanDto } from '../../dto/assign-subscription-plan.dto.js';
import { PreviewRecordedPaymentDto } from '../../dto/preview-recorded-payment.dto.js';
import { ProlongSubscriptionDto } from '../../dto/prolong-subscription.dto.js';
import { RecordSubscriptionPaymentDto } from '../../dto/record-subscription-payment.dto.js';
import { AssignPlanInput } from '../../interfaces/assign-plan-input.interface.js';
import { AdminSubscriptionDetails } from '../../interfaces/admin-subscription-details.interface.js';
import { PaymentPreview } from '../../interfaces/payment-preview.interface.js';
import { ProlongResult } from '../../interfaces/prolong-result.interface.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { ManualPaymentService } from '../../payments/services/manual-payment.service.js';
import { PaymentPreviewService } from '../../payments/services/payment-preview.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { SubscriptionProlongService } from '../../payments/services/subscription-prolong.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { SubscriptionPlanService } from '../../subscriptions/services/subscription-plan.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AdminSubscriptionsQueryService } from './admin-subscriptions-query.service.js';

/** Admin actions on what the brand pays for: plan and terms, payments by hand, free days. */
@Injectable()
export class AdminSubscriptionBillingService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly subscriptionPlans: SubscriptionPlanService,
    private readonly requests: PaymentRequestService,
    private readonly manual: ManualPaymentService,
    private readonly prolongs: SubscriptionProlongService,
    private readonly previews: PaymentPreviewService,
    private readonly plans: BillingPlanService,
    private readonly query: AdminSubscriptionsQueryService,
    private readonly checks: OnlinePaymentCheckService,
  ) {}

  /** Plan and custom terms (PUT .../plan). Another plan or price cancels the open request. */
  async assignPlan(
    brandId: string,
    dto: AssignSubscriptionPlanDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminSubscriptionDetails> {
    const actor = BillingActors.admin(actorId);
    await this.checks.beforeChange(
      brandId,
      SubscriptionPaymentPurpose.PLAN,
      actor,
    );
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
          planChanged
            ? PaymentCloseReason.PlanChanged
            : PaymentCloseReason.TermsChanged,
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
    return this.query.findSubscription(brandId, now);
  }

  /** «Продлить доступ»: the trial or free days. A dry run only counts the new end. */
  prolong(
    brandId: string,
    { days, until, reason, dryRun, knownAccessEndsAt }: ProlongSubscriptionDto,
    actorId: string,
  ): Promise<ProlongResult> {
    const length = { days, until };
    return dryRun
      ? this.prolongs.preview(brandId, length)
      : this.prolongs.prolong(brandId, {
          ...length,
          reason,
          knownAccessEndsAt: new Date(knownAccessEndsAt),
          actor: BillingActors.admin(actorId),
        });
  }

  /** The new end before «Записать оплату». */
  async previewPayment(
    brandId: string,
    dto: PreviewRecordedPaymentDto,
  ): Promise<PaymentPreview> {
    const { billingPeriod } = dto;
    const paidAt = new Date(dto.paidAt);
    return this.previews.ofRecorded(
      brandId,
      dto.purpose === SubscriptionPaymentPurpose.PLAN
        ? {
            plan: await this.plans.findByCode(dto.planCode!),
            billingPeriod,
            paidAt,
          }
        : { kind: dto.kind!, dialogs: dto.dialogs!, billingPeriod, paidAt },
    );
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
