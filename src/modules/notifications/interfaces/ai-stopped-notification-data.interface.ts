import { AiStoppedVariant } from '../enums/ai-stopped-variant.enum.js';

export interface AiStoppedNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  brandId: string;
  brandName: string;
  variant: AiStoppedVariant;
  /** Where it is paid for. */
  actionLink: string;
}
