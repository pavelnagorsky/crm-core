import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppRole } from '../../../shared/enums/app-role.enum.js';
import {
  STAFF_NOTIFICATION_DEAD_LETTER_QUEUE,
  STAFF_NOTIFICATION_QUEUE,
} from '../constants/staff-notification-queue.constants.js';
import { StaffNotificationQueueService } from './staff-notification-queue.service.js';

function setup(role: AppRole = AppRole.WORKER) {
  const jobQueue = { watchDeadLetter: vi.fn() };
  const delivery = { process: vi.fn() };
  const service = new StaffNotificationQueueService(
    jobQueue as never,
    delivery as never,
    new ConfigService({ app: { role } }),
  );
  return { service, jobQueue, delivery };
}

const job = (retryCount: number) => ({
  id: 'job-1',
  data: { notificationId: 'n1' },
  retryCount,
  retryLimit: 3,
});

describe('StaffNotificationQueueService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('has its dead letters replayed in worker roles only', () => {
    expect(setup().jobQueue.watchDeadLetter).toHaveBeenCalledExactlyOnceWith(
      STAFF_NOTIFICATION_QUEUE,
      STAFF_NOTIFICATION_DEAD_LETTER_QUEUE,
    );
    expect(setup(AppRole.API).jobQueue.watchDeadLetter).not.toHaveBeenCalled();
  });

  it('logs a job lost on the last failed attempt and lets pg-boss give it up', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const { service, delivery } = setup();
    delivery.process.mockRejectedValue(new Error('smtp down'));

    await expect(service.work(job(2))).rejects.toThrow('smtp down');
    expect(error).not.toHaveBeenCalled();

    await expect(service.work(job(3))).rejects.toThrow('smtp down');
    expect(error).toHaveBeenCalledExactlyOnceWith(
      `job lost: queue=${STAFF_NOTIFICATION_QUEUE} jobId=job-1 notificationId=n1 error=smtp down`,
    );
  });

  it('delivers the row of the job', async () => {
    const { service, delivery } = setup();
    await service.work(job(0));
    expect(delivery.process).toHaveBeenCalledExactlyOnceWith('n1');
  });
});
