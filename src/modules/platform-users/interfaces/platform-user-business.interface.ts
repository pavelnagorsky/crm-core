import { BusinessRole } from '@prisma/client';

export interface PlatformUserBusiness {
  brandId: string;
  name: string;
  deletedAt: Date | null;
  /** Role for the whole business; null when the person has roles only in locations. */
  brandRole: BusinessRole | null;
  /** The highest of all roles in the business. */
  role: BusinessRole;
  locations: { locationId: string; name: string; role: BusinessRole }[];
}
