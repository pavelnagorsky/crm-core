import { AiAccessLevel } from '@prisma/client';

/** What a BRAND connection may reach: the brand, chosen locations and the level. */
export interface ConnectionScope {
  brandId: string;
  locationIds: readonly string[];
  level: AiAccessLevel;
}
