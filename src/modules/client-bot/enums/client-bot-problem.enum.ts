/** What the owner has to know about a bot, the worst one. */
export enum ClientBotProblem {
  /** An administrator of Klendo stopped it, with a reason. */
  STOPPED = 'STOPPED',
  /** Telegram does not take the token. */
  BROKEN = 'BROKEN',
  /** Its creator is no longer an owner of the business. */
  OWNER_LOST = 'OWNER_LOST',
}
