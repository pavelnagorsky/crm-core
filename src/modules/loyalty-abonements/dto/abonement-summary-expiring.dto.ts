import { ApiProperty } from '@nestjs/swagger';

export class AbonementSummaryExpiringDto {
  @ApiProperty({ type: Number, description: 'Free visits of ACTIVE abonements ending from today to the end of the month (brand zone).' })
  visits: number;

  @ApiProperty({ type: Number, description: 'Their clients with free visits.' })
  clients: number;
}
