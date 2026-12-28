import { Injectable } from '@nestjs/common';
import { BusinessRole, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AccessRole } from '../interfaces/access-role.interface.js';

/**
 * Who has which role, for the platform admin. Deleted businesses are included: the caller knows which are deleted.
 * Roles of deleted locations are left out.
 */
@Injectable()
export class AccessDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  membersOf(brandId: string): Promise<AccessRole[]> {
    return this.roles({ brandId }, { location: { brandId } });
  }

  async rolesOf(userIds: string[]): Promise<AccessRole[]> {
    if (!userIds.length) return [];
    const userId = { in: [...new Set(userIds)] };
    return this.roles({ userId }, { userId });
  }

  private async roles(
    brandWhere: Prisma.BrandMembershipWhereInput,
    locationWhere: Prisma.LocationMembershipWhereInput,
  ): Promise<AccessRole[]> {
    const [brands, locations] = await Promise.all([
      this.db.brandMembership.findMany({
        where: brandWhere,
        select: { userId: true, brandId: true, role: true, createdAt: true },
      }),
      this.db.locationMembership.findMany({
        where: { AND: [locationWhere, { location: { deletedAt: null } }] },
        select: {
          userId: true,
          locationId: true,
          role: true,
          createdAt: true,
          location: { select: { brandId: true } },
        },
      }),
    ]);
    return [
      ...brands.map((row) => ({ ...row, locationId: null })),
      ...locations.map(({ location, ...row }) => ({
        ...row,
        brandId: location.brandId,
      })),
    ];
  }
}
