import { StaffNotificationKind } from '@prisma/client';

/** Where rows of one event come from, the same for every recipient. */
export interface StaffNotificationOrigin {
  /** The domain event: one row per person and kind. */
  sourceEventId: string;
  brandId: string;
  kind: StaffNotificationKind;
  byClient: boolean;
}
