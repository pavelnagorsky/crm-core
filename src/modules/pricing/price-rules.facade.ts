import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { StarterSurchargeInput } from './interfaces/starter-surcharge-input.interface.js';
import { PriceRulesService } from './services/price-rules.service.js';

/** Price rule writes other modules start: the starter rules of a new location. */
@Injectable()
export class PriceRulesFacade {
  constructor(private readonly rules: PriceRulesService) {}

  /**
   * A surcharge a new location starts with, written in the transaction that creates the location
   * (onboarding: the disabled «Вечер» rule of the hourly services), with its audit.
   */
  createStarterSurcharge(
    tx: Prisma.TransactionClient,
    locationId: string,
    input: StarterSurchargeInput,
    actor: AuditActor,
  ): Promise<void> {
    return this.rules.createStarterSurcharge(tx, locationId, input, actor);
  }
}
