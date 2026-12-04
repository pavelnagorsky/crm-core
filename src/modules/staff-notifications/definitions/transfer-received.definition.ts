import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import {
  InventoryTransferReceiptVoided,
  InventoryTransferReceived,
} from '../../inventory/events/inventory.events.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNoticeTransferSource } from '../interfaces/staff-notice-transfer-source.interface.js';
import { StaffNotificationEventOf } from '../interfaces/staff-notification-event-of.type.js';
import type { StaffNoticeReader } from '../services/staff-notice-reader.service.js';
import { defineStaffNotification } from './define-staff-notification.js';

type TransferEvent = StaffNotificationEventOf<
  [typeof InventoryTransferReceived]
>;

/** The transfer at its destination (the event's location); nothing when it is gone. */
async function transferSource(
  event: TransferEvent,
  reader: StaffNoticeReader,
): Promise<StaffNoticeTransferSource | null> {
  if (!event.locationId) return null;
  const transfer = await reader.transfer(event.data.documentId);
  return (
    transfer && {
      locationId: event.locationId,
      bookingId: null,
      reviewId: null,
      transfer,
    }
  );
}

function transferNotification(
  name: string,
  on: typeof InventoryTransferReceived,
  kind:
    | typeof StaffNotificationKind.TRANSFER_RECEIVED
    | typeof StaffNotificationKind.TRANSFER_CANCELLED,
) {
  return defineStaffNotification({
    name,
    on: [on],
    kind,
    topic: StaffNotificationTopic.TRANSFERS,
    source: transferSource,
    audience: { byAccess: (access) => access.inventory },
    data: ({ transfer }) => ({
      kind,
      documentId: transfer.id,
      sourceLocationName: transfer.sourceLocationName,
      productCount: transfer.productCount,
    }),
    link: ({ locationId, transfer }) => ({
      type: StaffNotificationLinkType.INVENTORY_DOCUMENT,
      locationId,
      documentId: transfer.id,
    }),
    email: null,
  });
}

/** A transfer from another location was posted: who sees the stock of the destination. */
export const transferReceived = transferNotification(
  'transfer-received',
  InventoryTransferReceived,
  StaffNotificationKind.TRANSFER_RECEIVED,
);

/** A posted transfer to this location was voided: who sees the stock of the destination. */
export const transferCancelled = transferNotification(
  'transfer-cancelled',
  InventoryTransferReceiptVoided,
  StaffNotificationKind.TRANSFER_CANCELLED,
);
