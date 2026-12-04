import {
  StaffNotificationEvent,
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import { STAFF_NOTIFICATION_TOPICS } from '../constants/staff-notification-topics.constants.js';
import {
  mayReceive,
  staffNotificationRecipients,
} from './staff-notification-recipients.rules.js';

const owner: BookingReadAccess = {
  all: true,
  manageSettings: true,
  inventory: true,
  locationCount: 1,
};
const all: BookingReadAccess = {
  all: true,
  manageSettings: false,
  inventory: true,
  locationCount: 1,
};
const own: BookingReadAccess = {
  all: false,
  manageSettings: false,
  inventory: false,
  locationCount: 1,
};

// Salon «Центр»: Irina owns it, Maria runs it, Olga and Dmitry are masters.
const readers = new Map<string, BookingReadAccess>([
  ['irina', owner],
  ['maria', all],
  ['olga', own],
  ['dmitry', own],
]);

function settings(
  userId: string,
  overrides: Partial<StaffNotificationSettings>,
): StaffNotificationSettings {
  return {
    userId,
    locationId: 'loc',
    scope: StaffNotificationScope.ALL,
    inApp: [...STAFF_NOTIFICATION_TOPICS],
    email: [...STAFF_NOTIFICATION_TOPICS],
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('staffNotificationRecipients', () => {
  it('an online request reaches its master and everyone following the location', () => {
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.BOOKING_REQUESTED,
        { ownUserIds: ['olga'], toAll: true, actorUserId: null },
        readers,
        new Map(),
      ).sort(),
    ).toEqual(['irina', 'maria', 'olga']);
  });

  it("a colleague's change reaches only the masters, never its author", () => {
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.BOOKING_CREATED,
        { ownUserIds: ['dmitry', 'maria'], toAll: false, actorUserId: 'maria' },
        readers,
        new Map(),
      ),
    ).toEqual(['dmitry']);
  });

  it('a failed SMS reaches the location followers but not the master', () => {
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.SMS_FAILED,
        { ownUserIds: [], toAll: true, actorUserId: null },
        readers,
        new Map(),
      ).sort(),
    ).toEqual(['irina', 'maria']);
  });

  it('a broken SMS service reaches those who can fix it, whatever their scope', () => {
    const saved = new Map([
      ['irina', settings('irina', { scope: StaffNotificationScope.OWN })],
    ]);
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.SMS_SERVICE_FAILED,
        { ownUserIds: [], toAll: false, actorUserId: null, byAccess: true },
        readers,
        saved,
      ),
    ).toEqual(['irina']);
  });

  it('a broken SMS service skips someone who switched it off in both channels', () => {
    const saved = new Map([
      [
        'irina',
        settings('irina', {
          inApp: [StaffNotificationTopic.SMS_FAILED],
          email: [],
        }),
      ],
    ]);
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.SMS_SERVICE_FAILED,
        { ownUserIds: [], toAll: false, actorUserId: null, byAccess: true },
        readers,
        saved,
      ),
    ).toEqual([]);
  });

  it('only a broken SMS service needs location.settings write at delivery', () => {
    expect(mayReceive(StaffNotificationEvent.SMS_SERVICE_FAILED, all)).toBe(
      false,
    );
    expect(mayReceive(StaffNotificationEvent.SMS_SERVICE_FAILED, owner)).toBe(
      true,
    );
    expect(mayReceive(StaffNotificationEvent.SMS_FAILED, own)).toBe(true);
    expect(mayReceive(StaffNotificationEvent.LOW_STOCK, own)).toBe(false);
  });

  it('low stock reaches everyone who sees the stock, whatever their scope', () => {
    const saved = new Map([
      ['maria', settings('maria', { scope: StaffNotificationScope.OWN })],
    ]);
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.LOW_STOCK,
        { ownUserIds: [], toAll: false, actorUserId: null, byAccess: true },
        readers,
        saved,
      ),
    ).toEqual(['irina', 'maria']);
  });

  it('low stock skips someone who switched it off in both channels', () => {
    const saved = new Map([
      [
        'maria',
        settings('maria', { inApp: [StaffNotificationTopic.NEW], email: [] }),
      ],
    ]);
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.LOW_STOCK,
        { ownUserIds: [], toAll: false, actorUserId: null, byAccess: true },
        readers,
        saved,
      ),
    ).toEqual(['irina']);
  });

  it('a master of the booking who also follows the location gets it once', () => {
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.BOOKING_CANCELLED,
        { ownUserIds: ['maria'], toAll: true, actorUserId: null },
        readers,
        new Map(),
      ).sort(),
    ).toEqual(['irina', 'maria']);
  });

  it('«Только мои» leaves out other bookings; both channels off leaves out the event', () => {
    const saved = new Map([
      ['irina', settings('irina', { scope: StaffNotificationScope.OWN })],
      [
        'maria',
        settings('maria', {
          inApp: [StaffNotificationTopic.NEW],
          email: [StaffNotificationTopic.NEW],
        }),
      ],
      [
        'olga',
        settings('olga', {
          scope: StaffNotificationScope.OWN,
          inApp: [],
          email: [StaffNotificationTopic.CANCELLED],
        }),
      ],
    ]);
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.BOOKING_UNASSIGNED,
        { ownUserIds: ['olga'], toAll: true, actorUserId: null },
        readers,
        saved,
      ),
    ).toEqual(['olga']);
  });

  it('a saved «Все записи филиала» does not reach someone who lost booking read', () => {
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.REVIEW_CREATED,
        { ownUserIds: [], toAll: true, actorUserId: null },
        new Map([['olga', own]]),
        new Map([['olga', settings('olga', {})]]),
      ),
    ).toEqual([]);
  });

  it('people without access to the bookings are not readers and get nothing', () => {
    expect(
      staffNotificationRecipients(
        StaffNotificationEvent.BOOKING_CREATED,
        { ownUserIds: ['gone'], toAll: true, actorUserId: null },
        readers,
        new Map(),
      ),
    ).not.toContain('gone');
  });
});
