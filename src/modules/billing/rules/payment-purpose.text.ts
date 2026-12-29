import {
  AiAddonPaymentKind,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { DocumentMessages } from '../../../shared/interfaces/document-messages.interface.js';

/** What a payment is for, in one line of a document. */
export function paymentPurposeText(
  { purpose, planName, addonKind, addonDialogs, title }: SubscriptionPayment,
  labels: DocumentMessages['platformPayments'],
): string {
  switch (purpose) {
    case SubscriptionPaymentPurpose.PLAN:
      return labels.plan.replace('{{name}}', () => planName ?? '');
    case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
      return (
        addonKind === AiAddonPaymentKind.UPGRADE ? labels.aiUpgrade : labels.ai
      ).replace('{{dialogs}}', String(addonDialogs ?? 0));
    case SubscriptionPaymentPurpose.OTHER:
      return title ?? '';
  }
}
