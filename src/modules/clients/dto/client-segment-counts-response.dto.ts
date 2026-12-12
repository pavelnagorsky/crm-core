import { ApiProperty } from '@nestjs/swagger';
import { ClientSegmentCounts } from '../interfaces/client-segment-counts.interface.js';

/** Clients of each list tab under the same filters. The segments without birthdays add up to `all`. */
export class ClientSegmentCountsResponseDto {
  @ApiProperty({ type: Number })
  all: number;

  @ApiProperty({ type: Number })
  new: number;

  @ApiProperty({ type: Number })
  regular: number;

  @ApiProperty({
    type: Number,
    description: '1-2 visits, not new and not sleeping. No list tab: for the clients analytics',
  })
  oneTime: number;

  @ApiProperty({ type: Number })
  sleeping: number;

  @ApiProperty({ type: Number })
  gone: number;

  @ApiProperty({ type: Number, description: 'Birthdays in 7 days from today' })
  birthdaysWeek: number;

  @ApiProperty({ type: Number, description: 'Birthdays in 30 days from today' })
  birthdaysMonth: number;

  @ApiProperty({ type: Number })
  noVisits: number;

  @ApiProperty({
    type: Number,
    description: 'Of noVisits, the imported clients: brought from another program, no visit in Klendo yet',
  })
  importedNoVisits: number;

  static fromCounts(counts: ClientSegmentCounts): ClientSegmentCountsResponseDto {
    return Object.assign(new ClientSegmentCountsResponseDto(), counts);
  }
}
