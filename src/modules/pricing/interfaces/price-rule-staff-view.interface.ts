import { StaffKind } from '@prisma/client';

/** A staff member a promotion is limited to. */
export interface PriceRuleStaffView {
  id: string;
  /** Current name; null when the staff member is gone. */
  name: string | null;
  /** Person or resource; null when the staff member is gone. */
  kind: StaffKind | null;
}
