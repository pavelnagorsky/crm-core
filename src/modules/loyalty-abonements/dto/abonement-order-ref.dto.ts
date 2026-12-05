import { ApiProperty } from '@nestjs/swagger';

/** The sale of an abonement. */
export class AbonementOrderRefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;
}
