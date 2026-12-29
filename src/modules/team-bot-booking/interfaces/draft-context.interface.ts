import { Location } from '@prisma/client';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { DraftCatalog } from './draft-catalog.interface.js';

/** Who books and where, for one request. */
export interface DraftContext {
  token: TokenPayloadDto;
  now: Date;
  linkId: string;
  location: Location;
  /** `2026-12-05` of the location. */
  today: string;
  /** The person books only to themselves. */
  ownStaffId: string | undefined;
  catalog: DraftCatalog;
}
