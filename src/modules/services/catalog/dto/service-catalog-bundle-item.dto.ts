import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { BookingExecutionMode } from '../../../bookings/enums/booking-execution-mode.enum.js';
import { BundlePricingMode } from '../../enums/bundle-pricing-mode.enum.js';
import { ServiceCatalogKind } from '../../enums/service-catalog-kind.enum.js';
import { ServiceCatalogBundleItem } from '../interfaces/service-catalog-bundle-item.interface.js';
import { ServiceCatalogBundleServiceItemDto } from './service-catalog-bundle-service-item.dto.js';
import { ServiceCatalogItemBaseDto } from './service-catalog-item-base.dto.js';

export class ServiceCatalogBundleItemDto extends ServiceCatalogItemBaseDto {
  @ApiProperty({ enum: [ServiceCatalogKind.BUNDLE] })
  declare kind: ServiceCatalogKind.BUNDLE;

  @ApiProperty({ enum: BookingExecutionMode, enumName: 'BookingExecutionMode' })
  executionMode: BookingExecutionMode;

  @ApiProperty({ enum: BundlePricingMode, enumName: 'BundlePricingMode' })
  pricingMode: BundlePricingMode;

  @ApiPrice({ nullable: true })
  fixedPrice: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      '«На сколько человек» (2-10): the bundle is booked for exactly this many people; null - regular bundle.',
  })
  people: number | null;

  @ApiProperty({ type: Number })
  itemsCount: number;

  @ApiProperty({ type: String, isArray: true })
  itemTitles: string[];

  @ApiProperty({
    type: () => ServiceCatalogBundleServiceItemDto,
    isArray: true,
  })
  items: ServiceCatalogBundleServiceItemDto[];

  static fromEntity(
    item: ServiceCatalogBundleItem,
  ): ServiceCatalogBundleItemDto {
    const dto = new ServiceCatalogBundleItemDto();
    ServiceCatalogItemBaseDto.assign(dto, item);
    dto.executionMode = item.executionMode;
    dto.pricingMode = item.pricingMode;
    dto.fixedPrice =
      item.fixedPrice == null ? null : MoneyUtils.format(item.fixedPrice);
    dto.people = item.people;
    dto.itemsCount = item.itemsCount;
    dto.itemTitles = item.itemTitles;
    dto.items = item.items.map(ServiceCatalogBundleServiceItemDto.fromEntity);
    return dto;
  }
}
