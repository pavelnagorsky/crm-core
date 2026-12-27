/** A payment for the plan with money: it is paid up to `periodEnd`. */
export interface PaymentMoneyStep {
  at: Date;
  periodEnd: Date;
}
