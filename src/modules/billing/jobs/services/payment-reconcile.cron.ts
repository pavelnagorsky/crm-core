import { Injectable, Logger } from '@nestjs/common';
import { ExclusiveCron } from '../../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { CHECK_RUN_MS } from '../../payments/online/constants/online-payment-timing.js';
import { ProviderOperationService } from '../../payments/online/services/provider-operation.service.js';
import { SettlementService } from '../../payments/online/services/settlement.service.js';

/** Finds the end of online payments whose notification never came. */
@Injectable()
export class PaymentReconcileCron {
  private readonly logger = new Logger(PaymentReconcileCron.name);

  constructor(
    private readonly operations: ProviderOperationService,
    private readonly settlement: SettlementService,
  ) {}

  @ExclusiveCron('30 */2 * * * *')
  async reconcile(now = new Date()): Promise<number> {
    const due = await this.operations.claimDue(now);
    const startedAt = Date.now();
    for (const id of due) {
      // A slow provider: the rest is due again when its claim is over.
      if (Date.now() - startedAt > CHECK_RUN_MS) break;
      try {
        const operation = await this.operations.find(id);
        if (operation) await this.settlement.settle(operation, null, now);
      } catch (error) {
        // The rest must not wait for a broken one; its next time is already set.
        this.logger.error(`operation ${id} not settled: ${String(error)}`);
      }
    }
    return due.length;
  }
}
