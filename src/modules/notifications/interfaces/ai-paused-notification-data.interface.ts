import { AiFeature } from '@prisma/client';

export interface AiPausedNotificationData {
  recipientEmail: string;
  feature: AiFeature;
  /** US dollars. */
  limit: number;
  /** Billing settings of the platform. */
  actionLink: string;
}
