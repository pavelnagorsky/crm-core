import { ApiProperty } from '@nestjs/swagger';
import { AbonementFreezeItemDto } from './abonement-freeze-item.dto.js';

/** The freeze limits of an abonement and its freezes. */
export class AbonementFreezeInfoDto {
  @ApiProperty({ type: Number, description: '0 - the abonement cannot be frozen.' })
  maxTimes: number;

  @ApiProperty({ type: Number })
  maxDays: number;

  @ApiProperty({ type: Number, description: 'Freezes that count: a cancelled one does not.' })
  usedTimes: number;

  @ApiProperty({ type: Number })
  usedDays: number;

  @ApiProperty({ type: () => AbonementFreezeItemDto, isArray: true })
  items: AbonementFreezeItemDto[];
}
