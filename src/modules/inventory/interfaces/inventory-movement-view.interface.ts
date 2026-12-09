import { InventoryMovement } from '@prisma/client';
import { OrderCaption } from '../../orders/captions/interfaces/order-caption.interface.js';
import { InventoryMovementDocument } from './inventory-movement-document.interface.js';

/** A movement with what its row says about its cause. */
export interface InventoryMovementView extends InventoryMovement {
  document: InventoryMovementDocument | null;
  order: OrderCaption | null;
  /** A transfer: the other location of the document, from the point of view of this movement. */
  counterpartLocationName: string | null;
}
