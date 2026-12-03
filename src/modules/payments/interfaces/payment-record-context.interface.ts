/** Facts of the location that a payment write needs besides the command. */
export interface PaymentRecordContext {
  /** Brand of the order: certificates of other brands are «not found». */
  brandId: string;
  /** The location marks money (payment tracking is not DISABLED). */
  moneyTracked: boolean;
}
