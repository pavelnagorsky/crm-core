import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { PAYROLL_EARNINGS_QUEUE } from '../../constants/payroll-sync.constants.js';
import { PayrollSyncStatusService } from './payroll-sync-status.service.js';

function setup(pending: boolean) {
  const events = { pending: vi.fn().mockResolvedValue(pending) };
  return { events, service: new PayrollSyncStatusService(events as never) };
}

describe('PayrollSyncStatusService', () => {
  it('lets a period go on when nothing of the location is on the way', async () => {
    const { service, events } = setup(false);
    await expect(service.assertSynced('location-1')).resolves.toBeUndefined();
    expect(events.pending).toHaveBeenCalledWith(
      PAYROLL_EARNINGS_QUEUE,
      'location-1',
    );
  });

  it('refuses with 409 PAYROLL_SYNC_PENDING while the payroll queue has work of the location', async () => {
    const { service } = setup(true);

    const error = await service
      .assertSynced('location-1')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('PAYROLL_SYNC_PENDING');
    expect((error as AppException).getStatus()).toBe(409);
  });
});
