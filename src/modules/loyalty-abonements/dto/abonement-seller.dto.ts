import { ApiProperty } from '@nestjs/swagger';

/** Who sold the abonement. */
export class AbonementSellerDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  staffId: string | null;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;
}
