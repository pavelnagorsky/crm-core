import { AiFeature, AiNoticeKind, StaffNotificationKind } from '@prisma/client';

/** The requests to the AI, or the dialogues of the AI for clients, run out. */
export interface StaffNotificationAiData {
  kind: typeof StaffNotificationKind.AI_NOTICE;
  /** Absent in the rows made before the AI for clients: the AI of the team. */
  feature?: AiFeature;
  notice: AiNoticeKind;
  requests: { used: number; limit: number; renewsOn: string | null };
}
