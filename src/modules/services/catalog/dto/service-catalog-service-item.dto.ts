import { StaffKind } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';
import { ServiceCatalogKind } from '../../enums/service-catalog-kind.enum.js';
import { ServiceCatalogServiceItem } from '../interfaces/service-catalog-service-item.interface.js';
import { ServiceCatalogItemBaseDto } from './service-catalog-item-base.dto.js';

export class ServiceCatalogServiceItemDto extends ServiceCatalogItemBaseDto {
  @ApiProperty({ enum: [ServiceCatalogKind.SERVICE] })
  declare kind: ServiceCatalogKind.SERVICE;

  @ApiProperty({ type: Number })
  bufferMinutes: number;

  @ApiProperty({ type: Boolean })
  hasNoStaff: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: '«Напомнить о повторе через, дней»; null - no reminder.',
  })
  repeatIntervalDays: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: '«Сколько человек, до» (2-20); null - one person only.',
  })
  maxPartySize: number | null;

  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    description:
      'Who performs the service: people or resources. Never changes.',
  })
  performerKind: StaffKind;

  static fromEntity(
    item: ServiceCatalogServiceItem,
  ): ServiceCatalogServiceItemDto {
    const dto = new ServiceCatalogServiceItemDto();
    ServiceCatalogItemBaseDto.assign(dto, item);
    dto.bufferMinutes = item.bufferMinutes;
    dto.hasNoStaff = item.hasNoStaff;
    dto.repeatIntervalDays = item.repeatIntervalDays;
    dto.maxPartySize = item.maxPartySize;
    dto.performerKind = item.performerKind;
    return dto;
  }
}
