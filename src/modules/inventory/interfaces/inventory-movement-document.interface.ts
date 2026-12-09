import {
  InventoryDocumentStatus,
  InventoryDocumentType,
} from '@prisma/client';

/** The document a movement belongs to, as the movement list shows it. */
export interface InventoryMovementDocument {
  id: string;
  number: number;
  type: InventoryDocumentType;
  status: InventoryDocumentStatus;
  reference: string | null;
  supplierName: string | null;
  reason: string | null;
}
