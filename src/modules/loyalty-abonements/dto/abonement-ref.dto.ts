import { ApiProperty } from '@nestjs/swagger';

/** Something by id and name: the template, a master level. */
export class AbonementRefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}
