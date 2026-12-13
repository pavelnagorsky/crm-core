/**
 * What a purchase sync does with its EARN lines (docs/loyalty-stage2-api.md, section 3): `line` -
 * the signed line to ask for (0 - none); `forgiven` - bonusForgiven after a repayment. A take-off
 * the balance cannot cover adds the rest to `forgiven` after the write.
 */
export interface EarnDelta {
  line: number;
  forgiven: number;
}
