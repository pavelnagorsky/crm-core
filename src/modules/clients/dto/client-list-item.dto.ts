import { ApiProperty } from '@nestjs/swagger';
import { ClientDiscountStats } from '../../bookings/interfaces/client-discount-stats.interface.js';
import { ClientListEntry } from '../interfaces/client-list-entry.interface.js';
import { ClientActivityDto } from './client-activity.dto.js';
import { ClientResponseDto } from './client-response.dto.js';

/** A client of the list: the card fields and the activity columns. */
export class ClientListItemDto extends ClientResponseDto {
  @ApiProperty({ type: () => ClientActivityDto })
  activity: ClientActivityDto;

  static fromEntry(
    entry: ClientListEntry,
    today: string,
    discountStats?: ClientDiscountStats,
  ): ClientListItemDto {
    const dto = Object.assign(
      new ClientListItemDto(),
      ClientResponseDto.fromEntity(entry.client, discountStats),
    );
    dto.activity = ClientActivityDto.fromEntry(entry, today);
    return dto;
  }
}
