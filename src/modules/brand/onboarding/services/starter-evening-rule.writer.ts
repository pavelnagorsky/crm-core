import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { PriceRulesFacade } from '../../../pricing/price-rules.facade.js';

/** Monday to Friday. */
const WEEKDAYS = [1, 2, 3, 4, 5];

/**
 * The starter «Вечер» surcharge of the hourly services: Monday to Friday 18:00-24:00, +30%, off until the
 * owner turns it on. Written by the pricing module in the transaction of the new location.
 */
@Injectable()
export class StarterEveningRuleWriter {
  constructor(private readonly priceRules: PriceRulesFacade) {}

  async createDisabled(
    tx: Prisma.TransactionClient,
    locationId: string,
    actor: AuditActor,
    hourlyServiceIds: readonly string[],
  ): Promise<void> {
    if (hourlyServiceIds.length === 0) return;
    await this.priceRules.createStarterSurcharge(
      tx,
      locationId,
      {
        name: 'Вечер',
        percent: '30.00',
        weekdays: WEEKDAYS,
        start: '18:00',
        end: '24:00',
        serviceIds: hourlyServiceIds,
        enabled: false,
      },
      actor,
    );
  }
}
