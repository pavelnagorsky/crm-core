import { ApiProperty } from '@nestjs/swagger';
import { BonusLocationRefDto } from './bonus-location-ref.dto.js';

export class BonusLastVisitDto {
  @ApiProperty({ type: String, format: 'date', description: 'Day of the last active purchase in its location zone.' })
  day: string;

  @ApiProperty({ type: () => BonusLocationRefDto })
  location: BonusLocationRefDto;
}
