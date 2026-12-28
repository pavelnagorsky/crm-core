import { OpenPayment } from './open-payment.interface.js';

export type FoundPayment = Pick<
  OpenPayment,
  'id' | 'displayNumber' | 'brandId' | 'status' | 'amount' | 'currency'
>;
