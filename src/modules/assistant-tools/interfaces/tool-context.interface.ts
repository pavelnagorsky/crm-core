import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';

/** Who acts in a tool call: built by an adapter (MCP now, a bot later) from its own input. */
export interface ToolContext {
  /** Current access of the person, already narrowed to the connection's locations and level. */
  user: TokenPayloadDto;
  connectionId: string;
  kind: AiConnectionKind;
  level: AiAccessLevel;
  /** The program name as it sent it: the daily usage totals group by it. */
  clientName: string;
  /** Empty for PLATFORM. */
  brandId?: string;
  /** Locations of the connection; empty for PLATFORM. */
  locationIds: string[];
  now: Date;
}
