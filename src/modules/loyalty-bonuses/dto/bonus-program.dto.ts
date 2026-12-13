import { ApiProperty } from '@nestjs/swagger';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BonusSpendScope } from '../enums/bonus-spend-scope.enum.js';
import { BonusProgramView } from '../interfaces/bonus-program-view.interface.js';
import { BonusProgramWithLevels } from '../interfaces/bonus-program-with-levels.interface.js';
import { LoyaltyLevelDto } from './loyalty-level.dto.js';

export class BonusProgramDto {
  @ApiProperty({ type: Boolean })
  enabled: boolean;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'The last switch-on.',
  })
  enabledAt: Date | null;

  @ApiProperty({ type: String, format: 'date', description: 'YYYY-MM-DD.' })
  countPurchasesFrom: string;

  @ApiProperty({ type: Number })
  maxPaymentPercent: number;

  @ApiProperty({ enum: BonusSpendScope, enumName: 'BonusSpendScope' })
  bonusSpendScope: BonusSpendScope;

  @ApiProperty({ type: Boolean })
  earnOnPrepaidSales: boolean;

  @ApiProperty({ type: Number, nullable: true })
  expiryDays: number | null;

  @ApiProperty({ type: Number })
  welcomeBonus: number;

  @ApiProperty({ type: Number })
  referralBonus: number;

  @ApiProperty({ type: Number, nullable: true })
  referralMonthlyLimit: number | null;

  @ApiProperty({
    type: LoyaltyLevelDto,
    isArray: true,
    description: 'By ascending threshold, the first level included.',
  })
  levels: LoyaltyLevelDto[];

  @ApiProperty({
    type: String,
    description: 'Currency of the brand locations: 1 bonus = 1 unit of it.',
  })
  currency: string;

  static from(
    program: BonusProgramWithLevels,
    view: BonusProgramView,
  ): BonusProgramDto {
    const dto = new BonusProgramDto();
    dto.enabled = program.enabled;
    dto.enabledAt = program.enabledAt;
    dto.countPurchasesFrom = TimeUtils.dateOnlyStr(program.countPurchasesFrom);
    dto.maxPaymentPercent = program.maxPaymentPercent;
    dto.bonusSpendScope = program.bonusSpendScope;
    dto.earnOnPrepaidSales = program.earnOnPrepaidSales;
    dto.expiryDays = program.expiryDays;
    dto.welcomeBonus = program.welcomeBonus;
    dto.referralBonus = program.referralBonus;
    dto.referralMonthlyLimit = program.referralMonthlyLimit;
    dto.levels = program.levels.map((level) =>
      LoyaltyLevelDto.from(level, view.clientsCount.get(level.id) ?? 0),
    );
    dto.currency = view.currency;
    return dto;
  }
}
