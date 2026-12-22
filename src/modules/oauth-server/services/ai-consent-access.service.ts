import { Injectable } from '@nestjs/common';
import { AiAccessLevel, UserRole } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { MANUAL_BOOKING_CREATORS } from '../../access/utils/can-read-brand-clients.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { TOOL_SECTIONS } from '../../assistant-tools/constants/tool-sections.js';
import { sectionReach } from '../../assistant-tools/utils/tool-sections.js';
import { ConsentBrandOption } from '../interfaces/consent-brand-option.interface.js';
import { ConsentLocationOption } from '../interfaces/consent-location-option.interface.js';
import { narrowClaims } from '../utils/narrow-claims.js';

/**
 * Who may connect what, from the person's current claims. Controllers call it; the connection services get only the
 * person's id and the checked choice. Every check runs on claims narrowed by `narrowClaims`, so the platform-wide `*`
 * of an admin never offers brands the admin is not a member of.
 */
@Injectable()
export class AiConsentAccessService {
  constructor(
    private readonly locations: LocationService,
    private readonly brands: BrandService,
  ) {}

  /** «Вся платформа»: the person is a platform admin now. */
  canConnectPlatform(user: TokenPayloadDto): boolean {
    return user.role === UserRole.ADMIN;
  }

  /** `ai.connection` write in every chosen location of the brand. */
  canConnect(
    user: TokenPayloadDto,
    brandId: string,
    locationIds: readonly string[],
  ): boolean {
    const narrowed = narrowClaims(user, {
      brandId,
      locationIds,
      level: AiAccessLevel.WRITE,
    });
    return locationIds.every((locationId) =>
      hasRequiredPermissions(narrowed, [Write(Claim.AI_CONNECTION)], {
        brandId,
        locationId,
      }),
    );
  }

  /** Sees and revokes every connection of the brand, not only own ones. */
  canManageAll(user: TokenPayloadDto, brandId: string): boolean {
    return hasRequiredPermissions(user, [Write(Claim.ACCESS_POLICY)], {
      brandId,
    });
  }

  /** A member of the brand or of one of its locations (or a platform admin). */
  isMember(user: TokenPayloadDto, brandId: string): boolean {
    return (
      user.role === UserRole.ADMIN ||
      user.brandMemberships.some((row) => row.brandId === brandId) ||
      user.locationMemberships.some((row) => row.brandId === brandId)
    );
  }

  /** Brands of the person with the locations they may connect, each with what an agent would see there. */
  async brandOptions(user: TokenPayloadDto): Promise<ConsentBrandOption[]> {
    const memberLocationIds = [
      ...new Set(user.locationMemberships.map((row) => row.locationId)),
    ];
    const active = await this.locations.findActiveByIds(memberLocationIds);
    const byBrand = new Map<string, ConsentLocationOption[]>();
    for (const location of active) {
      if (!this.canConnect(user, location.brandId, [location.id])) continue;
      const options = byBrand.get(location.brandId) ?? [];
      options.push(this.locationOption(user, location.brandId, location));
      byBrand.set(location.brandId, options);
    }
    const brandIds = [...byBrand.keys()];
    const [activeBrands, names, counts] = await Promise.all([
      this.brands.findActiveIds(brandIds),
      this.brands.findNames(brandIds),
      this.locations.countActiveByBrands(brandIds),
    ]);
    return brandIds
      .filter((brandId) => activeBrands.has(brandId))
      .map((brandId) => {
        const locations = byBrand.get(brandId)!;
        return {
          id: brandId,
          name: names.get(brandId) ?? '',
          locations,
          hasOtherLocations: (counts.get(brandId) ?? 0) > locations.length,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  private locationOption(
    user: TokenPayloadDto,
    brandId: string,
    location: { id: string; name: string },
  ): ConsentLocationOption {
    const scope = { brandId, locationIds: [location.id] };
    const reader = narrowClaims(user, { ...scope, level: AiAccessLevel.READ });
    const writer = narrowClaims(user, { ...scope, level: AiAccessLevel.WRITE });
    return {
      id: location.id,
      name: location.name,
      sections: TOOL_SECTIONS.filter((row) =>
        sectionReach(reader, row, { brandId, locationId: location.id }),
      ).map((row) => row.section),
      canManageBookings: hasRequiredPermissions(
        writer,
        [[...MANUAL_BOOKING_CREATORS]],
        { brandId, locationId: location.id },
      ),
    };
  }
}
