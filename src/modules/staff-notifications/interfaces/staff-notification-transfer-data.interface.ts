import { StaffNotificationKind } from '@prisma/client';

/** A transfer from another location came or was voided. */
export interface StaffNotificationTransferData {
  kind:
    | typeof StaffNotificationKind.TRANSFER_RECEIVED
    | typeof StaffNotificationKind.TRANSFER_CANCELLED;
  documentId: string;
  sourceLocationName: string;
  /** Products of the document. */
  productCount: number;
}
