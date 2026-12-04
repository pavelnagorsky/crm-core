import { StaffNoticeTransfer } from './staff-notice-transfer.interface.js';
import { StaffNotificationSource } from './staff-notification-source.interface.js';

/** A transfer at its destination. */
export interface StaffNoticeTransferSource extends StaffNotificationSource {
  transfer: StaffNoticeTransfer;
}
