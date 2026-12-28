import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { runLedgerChecks } from '../../../shared/integrity/run-ledger-checks.js';
import { DomainEventsFacade } from '../../domain-events/domain-events.facade.js';
import { stockLedgerChecks } from '../../inventory/queries/stock-ledger-checks.js';
import { loyaltyLedgerChecks } from '../../loyalty/queries/loyalty-ledger-checks.js';
import { PayrollConvergenceService } from '../../payroll-sync/services/payroll-convergence.service.js';
import { HistoryIntegrity } from '../interfaces/history-integrity.interface.js';

/** Does everything kept in the business follow from its journals, visits and sales. Writes nothing. */
@Injectable()
export class HistoryIntegrityService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: DomainEventsFacade,
    private readonly payroll: PayrollConvergenceService,
  ) {}

  async check(brandId: string): Promise<HistoryIntegrity> {
    return {
      backlog: await this.events.brandBacklog(brandId),
      ledger: await runLedgerChecks(this.db, [
        ...stockLedgerChecks(brandId),
        ...loyaltyLedgerChecks(brandId),
      ]),
      payroll: await this.payroll.differencesOfBrand(brandId),
    };
  }
}
