import {
  InventoryDocumentStatus,
  InventoryDocumentType,
  InventoryMovementType,
} from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { InventoryReadService } from './inventory-read.service.js';

function setup() {
  const db = {
    $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    inventoryDocument: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      groupBy: vi.fn().mockResolvedValue([]),
    },
    inventoryMovement: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
  };
  const products = {
    resolveForInventory: vi.fn().mockResolvedValue([{ id: 'pl-1' }]),
  };
  const locations = { findNames: vi.fn().mockResolvedValue(new Map()) };
  const captions = { findCaptions: vi.fn().mockResolvedValue(new Map()) };
  const service = new InventoryReadService(
    testDb(db),
    products as never,
    {} as never,
    locations as never,
    captions as never,
  );
  return { service, db, locations, captions };
}

const page = { page: 1, pageSize: 20 };

describe('InventoryReadService document search (W3)', () => {
  const searchWhere = async (search: string) => {
    const { service, db } = setup();
    await service.searchDocuments('location-1', { ...page, search });
    return db.inventoryDocument.findMany.mock.calls[0][0].where;
  };

  it('searches the number, the invoice, the supplier, the reason and the lines', async () => {
    const where = await searchWhere('шампунь');

    expect(where.OR).toEqual([
      { reference: { contains: 'шампунь', mode: 'insensitive' } },
      { supplierName: { contains: 'шампунь', mode: 'insensitive' } },
      { reason: { contains: 'шампунь', mode: 'insensitive' } },
      {
        items: {
          some: {
            OR: [
              { productName: { contains: 'шампунь', mode: 'insensitive' } },
              { productSku: { contains: 'шампунь', mode: 'insensitive' } },
              {
                productLocation: {
                  product: { barcode: { contains: 'шампунь' } },
                },
              },
            ],
          },
        },
      },
    ]);
  });

  it('adds the number when the search is a number, with or without №', async () => {
    for (const search of ['17', '№17', '№ 17']) {
      const where = await searchWhere(search);
      expect(where.OR[0]).toEqual({ number: 17 });
      expect(where.OR).toHaveLength(5);
    }
  });

  it('does not filter by an empty search', async () => {
    expect((await searchWhere('  ')).OR).toBeUndefined();
  });

  it('counts the statuses by the same search as the list', async () => {
    const { service, db } = setup();

    await service.getDocumentStatusCounts('location-1', { search: '№17' });
    await service.searchDocuments('location-1', { ...page, search: '№17' });

    expect(db.inventoryDocument.groupBy.mock.calls[0][0].where).toEqual(
      db.inventoryDocument.findMany.mock.calls[0][0].where,
    );
  });
});

describe('InventoryReadService movement causes (W6)', () => {
  const base = {
    productLocationId: 'pl-1',
    documentId: null,
    orderId: null,
    sourceLocationId: 'location-1',
    locationId: 'location-1',
    document: null,
  };
  const document = (
    type: InventoryDocumentType,
    destinationLocationId: string | null = null,
  ) => ({
    id: 'document-1',
    number: 17,
    type,
    status: InventoryDocumentStatus.POSTED,
    reference: 'Н-5',
    supplierName: 'ООО «Лоринг»',
    reason: null,
    locationId: 'location-1',
    destinationLocationId,
  });

  async function search(rows: object[]) {
    const { service, db, locations, captions } = setup();
    db.inventoryMovement.findMany.mockResolvedValue(rows);
    captions.findCaptions.mockResolvedValue(
      new Map([
        [
          'order-1',
          {
            orderId: 'order-1',
            number: 412,
            bookingId: 'booking-1',
            clientName: 'Борисова Жанна',
            voided: false,
          },
        ],
        [
          'order-2',
          {
            orderId: 'order-2',
            number: 413,
            bookingId: null,
            clientName: null,
            voided: true,
          },
        ],
      ]),
    );
    locations.findNames.mockResolvedValue(
      new Map([
        ['location-1', 'Lokon'],
        ['location-2', 'Lokon-Восток'],
      ]),
    );
    const result = await service.searchMovements('location-1', 'product-1', page);
    return { items: result.items, captions, locations };
  }

  it('gives the document of a receipt without a counterpart location', async () => {
    const { items } = await search([
      {
        ...base,
        id: 'm-1',
        type: InventoryMovementType.RECEIPT,
        documentId: 'document-1',
        document: document(InventoryDocumentType.RECEIPT),
      },
    ]);

    expect(items[0].document).toEqual({
      id: 'document-1',
      number: 17,
      type: InventoryDocumentType.RECEIPT,
      status: InventoryDocumentStatus.POSTED,
      reference: 'Н-5',
      supplierName: 'ООО «Лоринг»',
      reason: null,
    });
    expect(items[0].order).toBeNull();
    expect(items[0].counterpartLocationName).toBeNull();
  });

  it('gives the sale in a visit and the sale without one, in one query for the page', async () => {
    const { items, captions } = await search([
      { ...base, id: 'm-1', type: InventoryMovementType.SALE, orderId: 'order-1' },
      { ...base, id: 'm-2', type: InventoryMovementType.SALE, orderId: 'order-2' },
    ]);

    expect(captions.findCaptions).toHaveBeenCalledOnce();
    expect(captions.findCaptions).toHaveBeenCalledWith(['order-1', 'order-2']);
    expect(items[0].order).toMatchObject({
      number: 412,
      bookingId: 'booking-1',
      clientName: 'Борисова Жанна',
    });
    expect(items[1].order).toMatchObject({ bookingId: null, voided: true });
    expect(items[0].document).toBeNull();
  });

  it('names the destination for a transfer out and the source for a transfer in', async () => {
    const transfer = document(InventoryDocumentType.TRANSFER, 'location-2');
    const { items } = await search([
      {
        ...base,
        id: 'm-1',
        type: InventoryMovementType.TRANSFER_OUT,
        document: transfer,
      },
      {
        ...base,
        id: 'm-2',
        type: InventoryMovementType.TRANSFER_IN,
        locationId: 'location-2',
        document: transfer,
      },
    ]);

    expect(items[0].counterpartLocationName).toBe('Lokon-Восток');
    expect(items[1].counterpartLocationName).toBe('Lokon');
  });

  it('keeps the document of a reversal and names the other side of a reversed transfer', async () => {
    const transfer = document(InventoryDocumentType.TRANSFER, 'location-2');
    const { items } = await search([
      {
        ...base,
        id: 'm-1',
        type: InventoryMovementType.REVERSAL,
        locationId: 'location-2',
        document: transfer,
      },
      {
        ...base,
        id: 'm-2',
        type: InventoryMovementType.REVERSAL,
        document: document(InventoryDocumentType.WRITE_OFF),
      },
    ]);

    expect(items[0].counterpartLocationName).toBe('Lokon');
    expect(items[1].counterpartLocationName).toBeNull();
    expect(items[1].document?.type).toBe(InventoryDocumentType.WRITE_OFF);
  });

  it('asks nothing when the page has no orders and no transfers', async () => {
    const { locations } = await search([
      { ...base, id: 'm-1', type: InventoryMovementType.ADJUSTMENT },
    ]);

    expect(locations.findNames).toHaveBeenCalledWith([]);
  });
});
