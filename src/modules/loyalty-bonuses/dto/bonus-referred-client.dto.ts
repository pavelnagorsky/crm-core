import { ApiProperty } from '@nestjs/swagger';

export class BonusReferredClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String })
  lastName: string;
}
