import { SubscriptionPayment } from '@prisma/client';
import { RefundProjection } from './refund-projection.interface.js';
import { RefundableMoney } from './refundable-money.interface.js';

export interface RefundPreview extends RefundProjection {
  payment: SubscriptionPayment;
  money: RefundableMoney;
}
