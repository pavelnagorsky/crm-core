import { BusinessRole } from '@prisma/client';

export interface AccessRole {
  userId: string;
  brandId: string;
  /** Null: the role holds for the whole business. */
  locationId: string | null;
  role: BusinessRole;
  createdAt: Date;
}
