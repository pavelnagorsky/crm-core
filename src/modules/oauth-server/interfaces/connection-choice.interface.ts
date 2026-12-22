import { AiAccessLevel, AiConnectionKind } from '@prisma/client';

/** What the person chose on «Разрешить»: kept on the request until the code is exchanged. */
export interface ConnectionChoice {
  kind: AiConnectionKind;
  /** Null for PLATFORM. */
  brandId: string | null;
  /** Empty for PLATFORM. */
  locationIds: string[];
  level: AiAccessLevel;
}
