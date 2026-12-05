import { ApiProperty } from '@nestjs/swagger';

/** A location by id and name. */
export class AbonementLocationRefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}
