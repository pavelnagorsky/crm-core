import { StaffKind } from '@prisma/client';

/** A staff card the promotion can name. */
export interface PromotionStaffMember {
  id: string;
  name: string;
  kind: StaffKind;
}
