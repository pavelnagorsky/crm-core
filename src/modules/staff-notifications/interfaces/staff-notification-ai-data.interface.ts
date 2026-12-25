import { AiNoticeKind, StaffNotificationKind } from '@prisma/client';

/** The requests of the brand to the AI run out. */
export interface StaffNotificationAiData {
  kind: typeof StaffNotificationKind.AI_NOTICE;
  notice: AiNoticeKind;
  requests: { used: number; limit: number; renewsOn: string | null };
}
