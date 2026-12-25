import { PaymentNextActionType } from '../enums/payment-next-action-type.enum.js';

export interface InstructionsNextAction {
  type: PaymentNextActionType.INSTRUCTIONS;
  /** KL-000123, for the payment purpose. */
  reference: string;
  amount: string;
  currency: string;
  expiresAt: Date | null;
}
