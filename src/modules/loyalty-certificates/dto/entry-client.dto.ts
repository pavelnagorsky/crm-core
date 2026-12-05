import { ApiProperty } from '@nestjs/swagger';

/** The client of a journal line. */
export class EntryClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String })
  lastName: string;
}
