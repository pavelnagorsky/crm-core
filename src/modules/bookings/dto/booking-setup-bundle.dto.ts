import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingServiceCatalog } from '../../services/catalog/interfaces/booking-service-catalog.interface.js';
import { ServiceCatalogKind } from '../../services/enums/service-catalog-kind.enum.js';
import { BundleMetrics } from '../../services/utils/bundle-metrics.js';
import { BookingExecutionMode } from '../enums/booking-execution-mode.enum.js';
import { BookingPriceRange } from '../interfaces/booking-price-range.interface.js';
import { BookingPromotionLabelDto } from './booking-promotion-label.dto.js';

export class BookingSetupBundleDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ enum: [ServiceCatalogKind.BUNDLE] })
  kind: ServiceCatalogKind.BUNDLE;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ type: String, nullable: true })
  categoryId: string | null;

  @ApiProperty({ type: () => FileResponseDto, nullable: true })
  image: FileResponseDto | null;

  @ApiPrice({
    description:
      'Package price of a FIXED bundle, the sum of the base prices of a SUM bundle',
  })
  price: string;

  @ApiPrice({
    description:
      'Lowest price over the online booking window, surcharges included. FIXED bundle: the package price range. SUM bundle: the sum of the lowest prices of its lines',
  })
  priceFrom: string;

  @ApiPrice({
    description:
      'Highest price over the online booking window, surcharges included. FIXED bundle: the package price range. SUM bundle: the sum of the highest prices of its lines',
  })
  priceTo: string;

  @ApiPrice({
    nullable: true,
    description:
      'Cabinet setup only (GET /locations/{locationId}/booking-setup), null in the public one: price-list price on the location today, no surcharges, no promotions. FIXED bundle: the package price. SUM bundle (parallel or sequential): the sum of the lowest price-list prices of its services among the staff who perform them',
  })
  listPriceFrom: string | null;

  @ApiPrice({
    nullable: true,
    description:
      'Cabinet setup only, null in the public one. FIXED bundle: the package price. SUM bundle: the sum of the highest price-list prices of its services among the staff who perform them',
  })
  listPriceTo: string | null;

  @ApiProperty({
    type: Number,
    description:
      'Visit length without the preparation after the last service, as the client sees it; like durationMinutes of a service',
  })
  durationMinutes: number;

  @ApiProperty({ enum: BookingExecutionMode, enumName: 'BookingExecutionMode' })
  executionMode: BookingExecutionMode;

  @ApiProperty({ type: String, isArray: true })
  serviceIds: string[];

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'A bundle for exactly this many people (docs/booking-party-api.md); null - one person',
  })
  people: number | null;

  @ApiProperty({
    type: () => BookingPromotionLabelDto,
    nullable: true,
    description:
      'Label of the promotions that reach it (setup.promotions); null without any.',
  })
  promotion: BookingPromotionLabelDto | null;

  static fromEntity(
    bundle: BookingServiceCatalog['bundles'][number],
    range: BookingPriceRange,
  ): BookingSetupBundleDto {
    const dto = new BookingSetupBundleDto();
    dto.id = bundle.id;
    dto.kind = ServiceCatalogKind.BUNDLE;
    dto.title = bundle.title;
    dto.description = bundle.description;
    dto.categoryId = bundle.categoryId;
    dto.image = bundle.imageFile
      ? FileResponseDto.fromEntity(bundle.imageFile)
      : null;
    dto.price = MoneyUtils.format(
      range.listPrice ?? BundleMetrics.price(bundle),
    );
    dto.priceFrom = MoneyUtils.format(range.priceFrom);
    dto.priceTo = MoneyUtils.format(range.priceTo);
    dto.listPriceFrom = range.listPriceFrom
      ? MoneyUtils.format(range.listPriceFrom)
      : null;
    dto.listPriceTo = range.listPriceTo
      ? MoneyUtils.format(range.listPriceTo)
      : null;
    dto.promotion = BookingPromotionLabelDto.fromLabel(range.promotion);
    dto.durationMinutes = BundleMetrics.clientDurationMinutes(bundle);
    dto.executionMode = bundle.executionMode as BookingExecutionMode;
    dto.serviceIds = bundle.items.map((item) => item.serviceId);
    dto.people = bundle.people;
    return dto;
  }
}
