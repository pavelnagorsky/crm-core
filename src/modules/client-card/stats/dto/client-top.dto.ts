import { ApiProperty } from '@nestjs/swagger';
import { ClientTopStats } from '../interfaces/client-top-stats.interface.js';
import { ClientTopItemDto } from './client-top-item.dto.js';

export class ClientTopDto {
  @ApiProperty({
    type: () => ClientTopItemDto,
    isArray: true,
    description: 'Up to 5 by money, biggest first',
  })
  services: ClientTopItemDto[];

  @ApiProperty({ type: () => ClientTopItemDto, isArray: true })
  staff: ClientTopItemDto[];

  @ApiProperty({ type: () => ClientTopItemDto, isArray: true })
  products: ClientTopItemDto[];

  static fromStats(stats: ClientTopStats): ClientTopDto {
    return Object.assign(new ClientTopDto(), {
      services: stats.services.map(ClientTopItemDto.fromStats),
      staff: stats.staff.map(ClientTopItemDto.fromStats),
      products: stats.products.map(ClientTopItemDto.fromStats),
    });
  }
}
