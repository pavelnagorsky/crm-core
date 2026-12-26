export enum ClientBotRegisteredStatus {
  CREATED = 'CREATED',
  /** A known bot with a new token. */
  UPDATED = 'UPDATED',
  /** Nobody started a creation in the cabinet. */
  UNKNOWN = 'UNKNOWN',
}
