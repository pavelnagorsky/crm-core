import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { PayrollSyncStatusService } from './payroll-sync-status.service.js';

function setup(event: { id: string } | null, jobPending: boolean) {
  const db = {
    location: {
      findUnique: vi.fn().mockResolvedValue({ brandId: 'brand-1' }),
    },
    domainEvent: { findFirst: vi.fn().mockResolvedValue(event) },
    $queryRaw: vi.fn().mockResolvedValue([{ pending: jobPending }]),
  };
  return { db, service: new PayrollSyncStatusService(db as never) };
}

describe('PayrollSyncStatusService', () => {
  it('lets a period go on when nothing of the location is on the way', async () => {
    const { service } = setup(null, false);
    await expect(service.assertSynced('location-1')).resolves.toBeUndefined();
  });

  it('refuses with 409 PAYROLL_SYNC_PENDING while an event waits for the relay', async () => {
    const { service, db } = setup({ id: 'event-1' }, false);

    const error = await service.assertSynced('location-1').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('PAYROLL_SYNC_PENDING');
    expect((error as AppException).getStatus()).toBe(409);
    // Brand-level loyalty events count too: they carry no location.
    expect(db.domainEvent.findFirst).toHaveBeenCalledWith({
      where: {
        dispatchedAt: null,
        OR: [{ locationId: 'location-1' }, { locationId: null, brandId: 'brand-1' }],
      },
      select: { id: true },
    });
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('refuses while a payroll job of the location waits or runs', async () => {
    const { service } = setup(null, true);
    await expect(service.assertSynced('location-1')).rejects.toMatchObject({
      errorCode: 'PAYROLL_SYNC_PENDING',
    });
  });
});
