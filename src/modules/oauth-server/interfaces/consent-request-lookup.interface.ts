import { OAuthAuthorizationRequest } from '@prisma/client';

/** A started connection as the person who opened the consent screen finds it. */
export interface ConsentRequestLookup {
  /** Null when it expired, is finished, is unknown or belongs to another account. */
  request: OAuthAuthorizationRequest | null;
  /** Back to the program with `error=access_denied`; null when the request is not the person's. */
  denyUrl: string | null;
}
