import { ApiProperty } from '@nestjs/swagger';
import { ClientHistoryEntry } from '../interfaces/client-history-entry.interface.js';

/** What every row of the client history says about where it happened and whether it opens. */
export abstract class ClientHistoryRowDto {
  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String })
  locationName: string;

  @ApiProperty({ type: String, description: 'IANA timezone of the location' })
  timezone: string;

  @ApiProperty({ type: String, description: 'ISO 4217 code' })
  currency: string;

  @ApiProperty({
    type: Boolean,
    description:
      'The caller can open the booking or the sale (booking:read, or booking.own:read and they are its staff; order:read of the location for a sale)',
  })
  canOpen: boolean;

  protected static place(
    entry: ClientHistoryEntry<{ locationId: string; currency: string }>,
  ): Pick<
    ClientHistoryRowDto,
    'locationId' | 'locationName' | 'timezone' | 'currency' | 'canOpen'
  > {
    return {
      locationId: entry.row.locationId,
      locationName: entry.locationName,
      timezone: entry.timezone,
      currency: entry.row.currency,
      canOpen: entry.canOpen,
    };
  }
}
