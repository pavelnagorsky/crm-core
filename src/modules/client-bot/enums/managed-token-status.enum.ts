export enum ManagedTokenStatus {
  OK = 'ok',
  /** The bot is deleted or is not managed by us any more. */
  GONE = 'gone',
  RETRY = 'retry',
}
