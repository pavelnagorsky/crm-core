import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
const actor = {
  id: 'owner',
  name: 'Owner',
  role: AuditActorRole.OWNER,
} as const;
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import {
  SupplierDeactivated,
  SupplierUpdated,
} from '../events/supplier.events.js';
import { SuppliersService } from './suppliers.service.js';

function setup() {
  const events = new RecordingPublisher();
  const db = {
    supplier: {
      create: vi.fn(),
      update: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    $transaction: vi.fn(
      (work: Promise<unknown>[] | ((tx: unknown) => unknown)): unknown =>
        Array.isArray(work) ? Promise.all(work) : work(db),
    ),
  };
  return {
    db,
    events,
    service: new SuppliersService(testDb(db), events.publisher),
  };
}

describe('SuppliersService', () => {
  it('records changed supplier details and deactivation', async () => {
    const { service, db, events } = setup();
    const supplier = {
      id: 'supplier',
      brandId: 'brand',
      name: 'Acme',
      taxId: 'old-tax',
      isActive: true,
    };
    db.supplier.findFirst.mockResolvedValue(supplier);
    db.supplier.update.mockResolvedValueOnce({ ...supplier, taxId: 'new-tax' });
    await service.update('brand', 'supplier', { taxId: 'new-tax' }, actor);
    const updated = events.expectPublished(SupplierUpdated, {
      supplierId: 'supplier',
    });
    expect(updated.tx).toBe(db);
    expect(updated.input).toMatchObject({
      brandId: 'brand',
      actor,
      audit: {
        eventType: 'SUPPLIER_UPDATED',
        payload: {
          title: 'Acme',
          changes: [{ field: 'taxId', from: 'old-tax', to: 'new-tax' }],
        },
      },
    });
    db.supplier.update.mockResolvedValueOnce({ ...supplier, isActive: false });
    await service.deactivate('brand', 'supplier', actor);
    expect(
      events.expectPublished(SupplierDeactivated, { supplierId: 'supplier' })
        .input.audit,
    ).toMatchObject({
      eventType: 'SUPPLIER_DEACTIVATED',
      payload: {
        title: 'Acme',
        changes: [{ field: 'isActive', from: 'true', to: 'false' }],
      },
    });
  });

  it('does not record a supplier update when saving fails', async () => {
    const { service, db, events } = setup();
    db.supplier.findFirst.mockResolvedValue({
      id: 'supplier',
      brandId: 'brand',
      name: 'Acme',
    });
    db.supplier.update.mockRejectedValue(new Error('Save failed'));
    await expect(
      service.update('brand', 'supplier', { name: 'New name' }, actor),
    ).rejects.toThrow('Save failed');
    events.expectNotPublished();
  });
  it('creates a supplier with a normalized unique name key', async () => {
    const { service, db } = setup();
    db.supplier.create.mockResolvedValue({ id: 'supplier-1' });

    await service.create(
      'brand-1',
      {
        name: '  Acme   Supply  ',
        phone: ' +375 29 000-00-00 ',
      },
      actor,
    );

    expect(db.supplier.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        brandId: 'brand-1',
        name: 'Acme   Supply',
        normalizedName: 'acme supply',
        phone: '+375 29 000-00-00',
      }),
    });
  });

  it('maps duplicate supplier names to a domain error code', async () => {
    const { service, db } = setup();
    db.supplier.create.mockRejectedValue({
      code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
    });

    await expect(
      service.create('brand-1', { name: 'Acme Supply' }, actor),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SUPPLIER_NAME_EXISTS.code,
    });
  });

  it('rejects inactive suppliers for inventory documents', async () => {
    const { service, db } = setup();
    db.supplier.findFirst.mockResolvedValue({
      id: 'supplier-1',
      brandId: 'brand-1',
      isActive: false,
    });

    await expect(
      service.resolveActiveForDocument('brand-1', 'supplier-1'),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SUPPLIER_INACTIVE.code,
    });
  });

  it('returns only active lightweight options', async () => {
    const { service, db } = setup();
    db.supplier.findMany.mockResolvedValue([
      { id: 'supplier-1', name: 'Acme' },
    ]);

    const options = await service.listOptions('brand-1', { search: 'ac' });

    expect(options).toEqual([{ id: 'supplier-1', name: 'Acme' }]);
    expect(db.supplier.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          brandId: 'brand-1',
          isActive: true,
        }),
        select: { id: true, name: true },
        take: 20,
      }),
    );
  });
});
