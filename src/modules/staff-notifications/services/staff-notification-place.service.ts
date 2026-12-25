import { Injectable } from '@nestjs/common';
import { Location, TelegramCard } from '@prisma/client';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';

type Place = Pick<TelegramCard, 'locationId' | 'brandId'>;

/** Where a notification is told: its location, or for a row of the whole brand the oldest one of the brand. */
@Injectable()
export class StaffNotificationPlaceService {
  constructor(
    private readonly locations: LocationService,
    private readonly brands: BrandService,
  ) {}

  /** Null: the location was deleted, or the brand has none left. */
  async find({ locationId, brandId }: Place): Promise<Location | null> {
    const [location] = locationId
      ? await this.locations.findActiveByIds([locationId])
      : await this.locations.listByBrand(brandId);
    return location ?? null;
  }

  /** «Центр»; with the business in front for someone who has several: «Локон · Центр». */
  async label(
    { locationId, brandId }: Place,
    location: Location,
    person: TokenPayloadDto,
  ): Promise<string> {
    const brand = locationId
      ? await this.brandName(brandId, person)
      : await this.brands.findName(brandId);
    return [brand, locationId && location.name].filter(Boolean).join(' · ');
  }

  /** The name of the business when the person has several, an administrator of Klendo has all; null: there is nothing to tell apart. */
  async brandName(
    brandId: string,
    person: TokenPayloadDto,
  ): Promise<string | null> {
    return hasSeveralBrands(person) ? this.brands.findName(brandId) : null;
  }
}

function hasSeveralBrands({
  brandMemberships,
  locationMemberships,
  permissions,
}: TokenPayloadDto): boolean {
  return (
    hasGlobalPermission(permissions) ||
    new Set(
      [...brandMemberships, ...locationMemberships].map((row) => row.brandId),
    ).size > 1
  );
}
