import { ApiProperty } from '@nestjs/swagger';

/** A service the abonement covers, with the counter it spends. */
export class AbonementServiceRefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, format: 'uuid' })
  counterId: string;
}
