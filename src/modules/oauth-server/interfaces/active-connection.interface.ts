import { AiAccessLevel, AiConnectionKind } from '@prisma/client';

/** A connection as MCP calls see it: cached by `ai.connection:<id>`. */
export interface ActiveConnection {
  id: string;
  userId: string;
  userFirstName: string | null;
  userLastName: string | null;
  kind: AiConnectionKind;
  brandId: string | null;
  level: AiAccessLevel;
  clientName: string;
  locationIds: string[];
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}
