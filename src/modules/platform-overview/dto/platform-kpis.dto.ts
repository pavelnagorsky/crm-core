import { ApiProperty } from '@nestjs/swagger';
import { sumByCurrency } from '../../billing/rules/platform-money.rules.js';
import { PlatformKpis } from '../interfaces/platform-kpis.interface.js';
import { CountChangeDto } from './count-change.dto.js';
import { PlatformMoneyDto } from './platform-money.dto.js';

export class PlatformKpisDto {
  @ApiProperty({ description: 'Living businesses without the test ones' })
  businesses: number;

  @ApiProperty({ type: () => CountChangeDto })
  working: CountChangeDto;

  @ApiProperty({ type: () => CountChangeDto })
  paying: CountChangeDto;

  @ApiProperty({ type: () => CountChangeDto })
  newBusinesses: CountChangeDto;

  @ApiProperty({
    type: () => PlatformMoneyDto,
    isArray: true,
    description: 'In this calendar month, an entry for each currency',
  })
  receivedThisMonth: PlatformMoneyDto[];

  @ApiProperty({
    type: () => PlatformMoneyDto,
    isArray: true,
    description: 'In the whole last month',
  })
  receivedLastMonth: PlatformMoneyDto[];

  @ApiProperty({
    type: () => PlatformMoneyDto,
    isArray: true,
    description: 'What businesses pay regularly a month, today',
  })
  monthlyIncome: PlatformMoneyDto[];

  static fromKpis(kpis: PlatformKpis): PlatformKpisDto {
    const money = (totals: PlatformKpis['receivedThisMonth']) =>
      sumByCurrency(totals).map((sum) => PlatformMoneyDto.fromMoney(sum));
    return Object.assign(new PlatformKpisDto(), {
      businesses: kpis.businesses,
      working: kpis.working,
      paying: kpis.paying,
      newBusinesses: kpis.newBusinesses,
      receivedThisMonth: money(kpis.receivedThisMonth),
      receivedLastMonth: money(kpis.receivedLastMonth),
      monthlyIncome: kpis.monthlyIncome.map((sum) =>
        PlatformMoneyDto.fromMoney(sum),
      ),
    });
  }
}
