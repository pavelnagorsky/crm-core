import { StaffNotificationKind } from '@prisma/client';

/** The bot of the business for clients needs its owner. */
export interface StaffNotificationClientBotData {
  kind: typeof StaffNotificationKind.CLIENT_BOT_NOTICE;
  /** BROKEN: Telegram does not take its token; OWNER_LOST: its creator is no longer an owner. */
  trouble: 'BROKEN' | 'OWNER_LOST';
}
