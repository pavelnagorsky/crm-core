/** A checked Client ID Metadata Document, cached until `expiresAt` (milliseconds). */
export interface CimdDocument {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  expiresAt: number;
}
