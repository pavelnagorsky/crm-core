/** Why bonuses cannot pay an order now (docs/loyalty-stage2-api.md, section 6), in check order. */
export enum BonusPaymentUnavailableReason {
  PROGRAM_DISABLED = 'PROGRAM_DISABLED',
  NO_CLIENT = 'NO_CLIENT',
  NO_BALANCE = 'NO_BALANCE',
  NO_ELIGIBLE_ITEMS = 'NO_ELIGIBLE_ITEMS',
}
