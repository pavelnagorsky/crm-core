import { PaymentWithMoney } from './payment-with-money.interface.js';

export interface AdminPaymentWithBrand {
  payment: PaymentWithMoney;
  brandName: string | null;
}
