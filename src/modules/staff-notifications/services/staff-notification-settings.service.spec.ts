import { StaffNotificationScope, StaffNotificationTopic } from '@prisma/client';
import { STAFF_NOTIFICATION_TOPICS } from '../constants/staff-notification-topics.constants.js';
import { StaffNotificationSettingsService } from './staff-notification-settings.service.js';

const master = {
  all: false,
  manageSettings: false,
  inventory: false,
  locationCount: 1,
};

function setup(saved: unknown = null) {
  const db = {
    staffNotificationSettings: {
      findUnique: vi.fn().mockResolvedValue(saved),
      upsert: vi.fn(),
    },
  };
  const access = { bookingReadAccess: vi.fn().mockResolvedValue(master) };
  const users = {
    findAccessParticipants: vi
      .fn()
      .mockResolvedValue([{ email: 'olga@example.com' }]),
  };
  return {
    service: new StaffNotificationSettingsService(
      db as never,
      access as never,
      users as never,
    ),
    db,
  };
}

describe('StaffNotificationSettingsService', () => {
  it('a master sees only the topics they can get', async () => {
    const { service } = setup();
    const view = await service.view('olga', 'loc');
    expect(view).toMatchObject({
      scope: StaffNotificationScope.OWN,
      canChooseScope: false,
      emailAvailable: true,
    });
    expect(view.topics.map((row) => row.topic)).toEqual([
      StaffNotificationTopic.NEW,
      StaffNotificationTopic.REQUESTED,
      StaffNotificationTopic.CHANGED,
      StaffNotificationTopic.CANCELLED,
      StaffNotificationTopic.CLIENT_CONFIRMED,
      StaffNotificationTopic.REVIEW,
    ]);
    expect(view.topics.every((row) => row.inApp && row.email === true)).toBe(
      true,
    );
  });

  it('saving a few topics keeps the rest, unavailable ones included', async () => {
    const { service, db } = setup({
      userId: 'olga',
      locationId: 'loc',
      scope: StaffNotificationScope.OWN,
      inApp: [...STAFF_NOTIFICATION_TOPICS],
      email: [StaffNotificationTopic.LOW_STOCK],
      updatedAt: new Date(),
    });
    await service.save('olga', 'loc', StaffNotificationScope.OWN, [
      { topic: StaffNotificationTopic.NEW, inApp: false, email: true },
      // Not available to a master: ignored.
      { topic: StaffNotificationTopic.LOW_STOCK, inApp: false, email: false },
    ]);
    const data = db.staffNotificationSettings.upsert.mock.calls[0][0].update;
    expect(data.inApp).not.toContain(StaffNotificationTopic.NEW);
    expect(data.inApp).toContain(StaffNotificationTopic.LOW_STOCK);
    expect(data.email.sort()).toEqual(
      [StaffNotificationTopic.LOW_STOCK, StaffNotificationTopic.NEW].sort(),
    );
  });

  it('«Все записи филиала» needs booking read', async () => {
    const { service } = setup();
    await expect(
      service.save('olga', 'loc', StaffNotificationScope.ALL, []),
    ).rejects.toMatchObject({ status: 400 });
  });
});
