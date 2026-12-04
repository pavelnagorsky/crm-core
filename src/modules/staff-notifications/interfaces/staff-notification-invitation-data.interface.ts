import { StaffNotificationKind } from '@prisma/client';

/** A person accepted an invitation to the team. */
export interface StaffNotificationInvitationData {
  kind: typeof StaffNotificationKind.INVITATION_ACCEPTED;
  name: string;
  /** The role or access preset as people see it, e.g. «Администратор». */
  roleTitle: string | null;
}
