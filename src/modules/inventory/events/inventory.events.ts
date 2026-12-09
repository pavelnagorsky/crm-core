import { InventoryDocumentType } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { StockFellProduct } from '../interfaces/stock-fell-product.interface.js';

/**
 * One stock operation (document post or void, sale) took products of a location to or below
 * their minimum. Published only for a crossing: `before > minimum && after <= minimum`.
 */
export const StockFell = defineDomainEvent<{
  products: StockFellProduct[];
}>('inventory.stock-fell');

/** Facts of stock documents. Subject: `INVENTORY` (the document); location of the document. */

export const InventoryDocumentCreated = defineDomainEvent<{
  documentId: string;
  number?: number;
  type: InventoryDocumentType;
}>('inventory.document-created');

export const InventoryDocumentUpdated = defineDomainEvent<{
  documentId: string;
  type: InventoryDocumentType;
}>('inventory.document-updated');

/** Its movements are applied; a receipt import posts the receipts it creates. */
export const InventoryDocumentPosted = defineDomainEvent<{
  documentId: string;
  number?: number;
  type: InventoryDocumentType;
  destinationLocationId: string | null;
}>('inventory.document-posted');

/** Voided, its movements reversed if it was posted. */
export const InventoryDocumentVoided = defineDomainEvent<{
  documentId: string;
  number?: number;
  type: InventoryDocumentType;
  destinationLocationId: string | null;
}>('inventory.document-voided');

/** A transfer from another location was posted: location of the destination. */
export const InventoryTransferReceived = defineDomainEvent<{
  documentId: string;
  number?: number;
  sourceLocationId: string;
}>('inventory.transfer-received');

/** A transfer to this location was voided: location of the destination. */
export const InventoryTransferReceiptVoided = defineDomainEvent<{
  documentId: string;
  number?: number;
  sourceLocationId: string;
}>('inventory.transfer-receipt-voided');
