import { ApiProperty } from '@nestjs/swagger';
import { PublicProductCatalogDto } from '../../products/dto/public-product-catalog.dto.js';
import { ReviewStaffSummary } from '../../reviews/interfaces/review-staff-summary.interface.js';
import { PublicPromotionDto } from '../../pricing/dto/public-promotion.dto.js';
import { LocationTermsDto } from '../../location/terms/dto/location-terms.dto.js';
import { LocationTerms } from '../../location/terms/interfaces/location-terms.interface.js';
import { BookingSetup } from '../interfaces/booking-setup.interface.js';
import { BookingSetupCategoryDto } from './booking-setup-category.dto.js';
import { BookingSetupStaffDto } from './booking-setup-staff.dto.js';

export class BookingSetupResponseDto {
  @ApiProperty({ type: () => BookingSetupCategoryDto, isArray: true })
  categories: BookingSetupCategoryDto[];

  @ApiProperty({
    type: Boolean,
    description:
      'The location holds group sessions and has an active group service: show the schedule and, in the cabinet, the group session menu item.',
  })
  hasGroupSessions: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Every service is a group one: the booking page opens with the schedule.',
  })
  onlyGroupServices: boolean;

  @ApiProperty({ type: () => BookingSetupStaffDto, isArray: true })
  staff: BookingSetupStaffDto[];

  @ApiProperty({ type: () => PublicProductCatalogDto })
  products: PublicProductCatalogDto;

  @ApiProperty({
    description:
      'False while the brand subscription is blocked: show the page, but no booking form',
  })
  isOnlineBookingAvailable: boolean;

  @ApiProperty({
    description:
      'False when the location does not assign "any staff": the client must choose a staff member before a time',
  })
  anyStaffEnabled: boolean;

  @ApiProperty({
    type: () => PublicPromotionDto,
    isArray: true,
    description:
      'Enabled promotions shown as such, online, without a promo code, in force now or starting within the online booking window.',
  })
  promotions: PublicPromotionDto[];

  @ApiProperty({
    type: Boolean,
    description:
      'A promo code works online now or within the online booking window: the form asks for one.',
  })
  hasPromoCodes: boolean;

  @ApiProperty({
    type: () => LocationTermsDto,
    description:
      'Words for people and resources of the location in booking texts',
  })
  terms: LocationTermsDto;

  static fromEntity(
    {
      catalog,
      hasGroupSessions,
      onlyGroupServices,
      staff,
      products,
      isOnlineBookingAvailable,
      anyStaffEnabled,
      prices,
      promotions,
      hasPromoCodes,
    }: BookingSetup,
    terms: LocationTerms,
    staffReviewSummaries: ReadonlyMap<string, ReviewStaffSummary> = new Map(),
  ): BookingSetupResponseDto {
    const uncategorizedServices = catalog.services.filter(
      (service) => service.categoryId === null,
    );
    const uncategorizedBundles = catalog.bundles.filter(
      (bundle) => bundle.categoryId === null,
    );
    const dto = new BookingSetupResponseDto();
    dto.categories = catalog.categories.map((category) =>
      BookingSetupCategoryDto.fromEntity(category, prices),
    );
    if (uncategorizedServices.length || uncategorizedBundles.length) {
      dto.categories.push(
        BookingSetupCategoryDto.uncategorized(
          uncategorizedServices,
          uncategorizedBundles,
          prices,
        ),
      );
    }
    dto.staff = staff.map((member) =>
      BookingSetupStaffDto.fromEntity(
        member,
        staffReviewSummaries.get(member.id) ?? null,
        prices.staffServicePrices.get(member.id) ?? [],
      ),
    );
    dto.products = PublicProductCatalogDto.fromEntities(products);
    dto.hasGroupSessions = hasGroupSessions;
    dto.onlyGroupServices = onlyGroupServices;
    dto.isOnlineBookingAvailable = isOnlineBookingAvailable;
    dto.anyStaffEnabled = anyStaffEnabled;
    dto.hasPromoCodes = hasPromoCodes;
    dto.terms = LocationTermsDto.from(terms);
    dto.promotions = promotions.map(PublicPromotionDto.fromView);
    return dto;
  }
}
