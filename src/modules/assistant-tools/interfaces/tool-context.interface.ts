import { AiAccessLevel } from '@prisma/client';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ToolAudience } from '../enums/tool-audience.enum.js';

/** Who acts in a tool call: built by an adapter (MCP, the dialogue) from its own input. */
export interface ToolContext {
  /** Current access of the person, already narrowed to the connection's locations and level. */
  user: TokenPayloadDto;
  /** Limits and idempotency keys count by it: the connection of an outside agent, or the person in the dialogue. */
  callerId: string;
  /** Null: the AI of Klendo itself. */
  connectionId: string | null;
  /** Whose tools it sees: an admin of the platform has both kinds in the dialogue. */
  audiences: readonly ToolAudience[];
  level: AiAccessLevel;
  /** The program name as it sent it: the daily usage totals group by it. */
  clientName: string;
  /** Empty for a platform connection. */
  brandId?: string;
  /** Locations of the connection; empty for a platform connection. */
  locationIds: string[];
  now: Date;
  /** Of an action confirmed with a button: create_booking makes one booking by it. */
  idempotencyKey?: string;
}
