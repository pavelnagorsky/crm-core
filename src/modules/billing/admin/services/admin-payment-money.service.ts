import { Injectable } from '@nestjs/common';
import { PaymentRefundAccess, PaymentRefundReason } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../../notifications/constants/email-admin.constants.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { RecordMoneyBackDto } from '../../dto/record-money-back.dto.js';
import { RecordOutsideRefundDto } from '../../dto/record-outside-refund.dto.js';
import { RefundMoneyDto } from '../../dto/refund-money.dto.js';
import { RefundPaymentDto } from '../../dto/refund-payment.dto.js';
import { AdminPaymentWithBrand } from '../../interfaces/admin-payment-with-brand.interface.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { ReceivedMoneyService } from '../../payments/online/services/received-money.service.js';
import { RefundPreview } from '../../payments/refunds/interfaces/refund-preview.interface.js';
import { PaymentRefundService } from '../../payments/refunds/services/payment-refund.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { AdminSubscriptionPaymentsService } from './admin-subscription-payments.service.js';

/** Refunds and «Разобрать» of the admin payments. */
@Injectable()
export class AdminPaymentMoneyService {
  constructor(
    private readonly refunds: PaymentRefundService,
    private readonly money: ReceivedMoneyService,
    private readonly payments: SubscriptionPaymentService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly list: AdminSubscriptionPaymentsService,
  ) {}

  preview(
    paymentId: string,
    reason: PaymentRefundReason,
    requestedOn: string,
  ): Promise<RefundPreview> {
    return this.refunds.preview({ paymentId }, reason, requestedOn);
  }

  async refund(
    paymentId: string,
    dto: RefundPaymentDto,
    actorId: string,
  ): Promise<AdminPaymentWithBrand> {
    await this.refunds.start(
      { paymentId },
      {
        idempotencyKey: dto.idempotencyKey,
        reason: dto.reason,
        requestedOn: dto.requestedOn,
        access: dto.access,
        amount: MoneyUtils.decimal(dto.amount),
        comment: dto.comment || null,
        reference: dto.reference || null,
        shown: {
          amount: MoneyUtils.decimal(dto.shownAmount),
          endsAfter: dto.shownEndsAfter ? new Date(dto.shownEndsAfter) : null,
        },
      },
      BillingActors.admin(actorId),
    );
    return this.list.find(paymentId);
  }

  async recordOutside(
    paymentId: string,
    dto: RecordOutsideRefundDto,
    actorId: string,
  ): Promise<AdminPaymentWithBrand> {
    await this.refunds.recordOutside(
      paymentId,
      {
        ...back(dto),
        amount: MoneyUtils.decimal(dto.amount),
        refundedOn: dto.refundedOn,
      },
      BillingActors.admin(actorId),
    );
    return this.list.find(paymentId);
  }

  /** Money that bought nothing goes back whole. */
  async refundMoney(
    transactionId: string,
    { idempotencyKey, comment }: RefundMoneyDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminPaymentWithBrand> {
    const reason = PaymentRefundReason.NOT_APPLIED;
    const requestedOn = TimeUtils.zonedDateStr(now, DEFAULT_ADMIN_TIMEZONE);
    const refund = await this.refunds.startWhole(
      transactionId,
      {
        idempotencyKey,
        reason,
        requestedOn,
        access: PaymentRefundAccess.KEEP,
        comment: comment || null,
        reference: null,
      },
      BillingActors.admin(actorId),
      now,
    );
    return this.list.find(refund.paymentId);
  }

  async apply(
    transactionId: string,
    actorId: string,
  ): Promise<AdminPaymentWithBrand> {
    const actor = BillingActors.admin(actorId);
    const { paymentId } = await this.money.findById(transactionId);
    const { brandId, purpose } = await this.payments.findById(paymentId);
    // Another page for the same may be paid already.
    await this.checks.beforeChange(brandId, purpose, actor);
    return this.list.find(await this.money.applyByHand(transactionId, actor));
  }

  async record(
    transactionId: string,
    dto: RecordMoneyBackDto,
    actorId: string,
  ): Promise<AdminPaymentWithBrand> {
    const { paymentId } = await this.refunds.recordMovement(
      transactionId,
      back(dto),
      BillingActors.admin(actorId),
    );
    return this.list.find(paymentId);
  }

  async close(
    transactionId: string,
    comment: string,
    actorId: string,
  ): Promise<AdminPaymentWithBrand> {
    return this.list.find(
      await this.money.close(
        transactionId,
        comment,
        BillingActors.admin(actorId),
      ),
    );
  }
}

const back = ({
  idempotencyKey,
  access,
  comment,
  reference,
}: RecordMoneyBackDto) => ({
  idempotencyKey,
  access,
  comment: comment || null,
  reference: reference || null,
});
