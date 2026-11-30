import { ApiProperty } from '@nestjs/swagger';
import { ClientHistoryLocation } from '../interfaces/client-history-location.interface.js';

export class ClientHistoryLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  static fromLocation(
    location: ClientHistoryLocation,
  ): ClientHistoryLocationDto {
    return Object.assign(new ClientHistoryLocationDto(), {
      id: location.id,
      name: location.name,
    });
  }
}
