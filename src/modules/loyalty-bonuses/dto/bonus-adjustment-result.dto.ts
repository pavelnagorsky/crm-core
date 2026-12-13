import { ApiProperty } from '@nestjs/swagger';
import { BonusAdjustmentResult } from '../interfaces/bonus-adjustment-result.interface.js';
import { BonusAdjustmentItemDto } from './bonus-adjustment-item.dto.js';

export class BonusAdjustmentResultDto {
  @ApiProperty({ type: () => BonusAdjustmentItemDto, isArray: true })
  items: BonusAdjustmentItemDto[];

  @ApiProperty({ type: Number, description: 'SMS BONUS_EARNED queued (GRANT with notify)' })
  smsQueued: number;

  @ApiProperty({ type: Number, description: 'Clients without an SMS: no SMS service at the location or no phone' })
  smsSkipped: number;

  static from(result: BonusAdjustmentResult): BonusAdjustmentResultDto {
    return { items: result.items, smsQueued: result.smsQueued, smsSkipped: result.smsSkipped };
  }
}
