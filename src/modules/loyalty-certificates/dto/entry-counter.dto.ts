import { ApiProperty } from '@nestjs/swagger';

/** The abonement counter of a journal line. */
export class EntryCounterDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, description: 'The service line, or the abonement name for a shared counter.' })
  title: string;
}
