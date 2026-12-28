import { Injectable } from '@nestjs/common';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyRewardType } from '../../loyalty-bonuses/enums/loyalty-reward-type.enum.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { bonusBurnDay } from '../../loyalty-bonuses/program/rules/bonus-burn.rules.js';
import { brandBonusLocale } from '../../loyalty-bonuses/program/rules/brand-bonus-locale.rules.js';
import { BonusLedgerFacade } from '../bonus-ledger.facade.js';
import { ClientBonuses } from '../interfaces/client-bonuses.interface.js';

/** Bonuses of a client as the client sees them: the booking form and «Мои записи» read the same (docs/loyalty-stage2-api.md, section 11). */
@Injectable()
export class ClientBonusView {
  constructor(
    private readonly program: BonusProgramFacade,
    private readonly ledger: BonusLedgerFacade,
    private readonly locations: LocationService,
  ) {}

  /** Null: the program is off. */
  async of(brandId: string, clientId: string): Promise<ClientBonuses | null> {
    const program = await this.program.find(brandId);
    if (!program?.enabled) return null;
    const [account, locations] = await Promise.all([
      this.ledger.bonusTimelineOf(brandId, clientId),
      this.locations.listByBrand(brandId),
    ]);
    const { timezone } = brandBonusLocale(locations);
    const level =
      program.levels.find(({ id }) => id === account?.levelId) ??
      program.levels[0];
    return {
      balance: account?.balance ?? 0,
      burnOn: account ? bonusBurnDay(account, program, timezone) : null,
      hasLevels: program.levels.length > 1,
      level: level
        ? {
            name: level.name,
            rewardType: level.rewardType as LoyaltyRewardType,
            servicesPercent: MoneyUtils.format(level.servicesPercent),
            productsPercent: MoneyUtils.format(level.productsPercent),
            reviewOn: account?.levelReviewOn
              ? TimeUtils.dateOnlyStr(account.levelReviewOn)
              : null,
          }
        : null,
    };
  }
}
