import { OAuthClientKind } from '@prisma/client';

/** A program asking for access: from its metadata document (CIMD) or its registration (DCR). */
export interface OAuthClientInfo {
  id: string;
  name: string;
  kind: OAuthClientKind;
  redirectUris: string[];
}
