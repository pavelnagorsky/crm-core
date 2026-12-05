import { ApiProperty } from '@nestjs/swagger';

/** The owner of an abonement. */
export class AbonementClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String })
  lastName: string;

  @ApiProperty({ type: String, example: '+375291112233' })
  phone: string;
}
