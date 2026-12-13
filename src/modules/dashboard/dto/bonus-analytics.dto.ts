import { ApiProperty } from '@nestjs/swagger';
import { BonusMovementHere } from '../../loyalty/interfaces/bonus-movement-here.interface.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';
import { BonusSpentDto } from './bonus-spent.dto.js';
import { WidgetPeriodDto } from './widget-period.dto.js';

/** The «Бонусы» block of the location analytics (docs/loyalty-stage2-api.md, section 13). */
export class BonusAnalyticsDto {
  @ApiProperty({ type: () => WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: Number, description: 'EARN net for the purchases of this location.' })
  earned: number;

  @ApiProperty({ type: () => BonusSpentDto, description: '«Оплачено бонусами» at this location.' })
  spent: BonusSpentDto;

  static from(range: ResolvedRange, movement: BonusMovementHere): BonusAnalyticsDto {
    return {
      period: { from: range.from.toISOString(), to: range.to.toISOString() },
      earned: movement.earned,
      spent: movement.spent,
    };
  }
}
