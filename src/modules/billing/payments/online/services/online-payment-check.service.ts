import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingActorRole,
  PaymentSource,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { SettlementResult } from '../enums/settlement-result.enum.js';
import { ProviderOperationService } from './provider-operation.service.js';
import { SettlementService } from './settlement.service.js';

/** Asks the provider about a payment when somebody needs to know now. Never inside a transaction. */
@Injectable()
export class OnlinePaymentCheckService {
  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly operations: ProviderOperationService,
    private readonly settlement: SettlementService,
  ) {}

  /** Null: it is not paid online. */
  async check({
    id,
    source,
  }: Pick<
    SubscriptionPayment,
    'id' | 'source'
  >): Promise<SettlementResult | null> {
    if (source !== PaymentSource.ONLINE) return null;
    const taking = await this.operations.takingOf(id);
    const operation = taking && (await this.operations.find(taking.id));
    return operation && this.settlement.settle(operation);
  }

  /**
   * Before anything that closes the open payments of this purpose or puts another beside them: one may be paid already,
   * and then the screen the person looks at is out of date.
   */
  async beforeChange(
    brandId: string,
    purpose: SubscriptionPaymentPurpose,
    actor: BillingActor,
  ): Promise<void> {
    const open = await this.payments.findAllPending({ brandId, purpose });
    await Promise.all(open.map((it) => this.beforeClosing(it, actor)));
  }

  async beforeClosing(
    payment: SubscriptionPayment,
    { role }: BillingActor,
  ): Promise<void> {
    const result = await this.check(payment);
    if (result === SettlementResult.PAID)
      throw new AppException(ErrorCode.PAYMENT_JUST_PAID, HttpStatus.CONFLICT);
    // An administrator goes on: money that comes later is not lost, it waits for them in the list.
    if (result === SettlementResult.SILENT && role !== BillingActorRole.ADMIN)
      throw new AppException(
        ErrorCode.PAYMENT_STATUS_UNKNOWN,
        HttpStatus.CONFLICT,
      );
  }
}
