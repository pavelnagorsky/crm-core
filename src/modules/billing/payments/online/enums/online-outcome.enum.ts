/** What happened to money at a provider, in our words. */
export enum OnlineOutcome {
  SUCCEEDED = 'SUCCEEDED',
  DECLINED = 'DECLINED',
  /** Started, the final answer comes later. */
  PENDING = 'PENDING',
  /** The bank wants the cardholder: they have to pay on a page. */
  ACTION_REQUIRED = 'ACTION_REQUIRED',
  /** Closed without money: nobody paid in time. */
  EXPIRED = 'EXPIRED',
  /** No answer, or one we do not know. Never a refusal: the money may have moved. */
  UNKNOWN = 'UNKNOWN',
}
