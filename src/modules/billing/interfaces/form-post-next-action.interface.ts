import { PaymentNextActionType } from '../enums/payment-next-action-type.enum.js';

export interface FormPostNextAction {
  type: PaymentNextActionType.FORM_POST;
  url: string;
  fields: Record<string, string>;
  expiresAt: Date;
}
