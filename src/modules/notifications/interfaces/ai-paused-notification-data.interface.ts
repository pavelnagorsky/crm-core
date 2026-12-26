import { AiFeature } from '@prisma/client';

export interface AiPausedNotificationData {
  recipientEmail: string;
  feature: AiFeature;
  /** AiCeilingStep: what the reached part of the limit means. */
  variant: string;
  /** US dollars. */
  limit: number;
  /** Billing settings of the platform. */
  actionLink: string;
}
