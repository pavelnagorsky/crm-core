import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import { STAFF_NOTIFICATION_TOPICS } from '../constants/staff-notification-topics.constants.js';
import { clientBookingCancelled } from '../definitions/client-booking-cancelled.definition.js';
import { clientBookingRequested } from '../definitions/client-booking-requested.definition.js';
import { colleagueBookingChange } from '../definitions/colleague-booking-change.definition.js';
import { lowStock } from '../definitions/low-stock.definition.js';
import { reviewCreated } from '../definitions/review-created.definition.js';
import { smsFailed } from '../definitions/sms-failed.definition.js';
import { smsServiceFailed } from '../definitions/sms-service-failed.definition.js';
import { StaffInstantNotificationDefinition } from '../interfaces/staff-instant-notification-definition.interface.js';
import { staffNotificationRecipients } from './staff-notification-recipients.rules.js';
import { mayReceive } from './staff-notification-registry.rules.js';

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

function recipients(
  definition: StaffInstantNotificationDefinition,
  ownUserIds: string[],
  saved = new Map<string, StaffNotificationSettings>(),
  actorUserId: string | null = null,
  people = readers,
): string[] {
  return staffNotificationRecipients(
    definition.reach,
    definition.spec.topic,
    ownUserIds,
    actorUserId,
    people,
    saved,
  ).sort();
}

describe('staffNotificationRecipients by the definitions', () => {
  it('an online request reaches its master and everyone following the location', () => {
    expect(recipients(clientBookingRequested, ['olga'])).toEqual([
      'irina',
      'maria',
      'olga',
    ]);
  });

  it("a colleague's change reaches only the masters, never its author", () => {
    expect(
      staffNotificationRecipients(
        colleagueBookingChange.reach,
        StaffNotificationTopic.NEW,
        ['dmitry', 'maria'],
        'maria',
        readers,
        new Map(),
      ),
    ).toEqual(['dmitry']);
  });

  it('a failed SMS reaches the location followers but not the master', () => {
    expect(recipients(smsFailed, ['olga'])).toEqual(['irina', 'maria']);
  });

  it('a broken SMS service reaches those who can fix it, whatever their scope', () => {
    const saved = new Map([
      ['irina', settings('irina', { scope: StaffNotificationScope.OWN })],
    ]);
    expect(recipients(smsServiceFailed, [], saved)).toEqual(['irina']);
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
    expect(recipients(smsServiceFailed, [], saved)).toEqual([]);
  });

  it('only access-bound notifications are checked by access at delivery', () => {
    expect(mayReceive(smsServiceFailed.reach, all)).toBe(false);
    expect(mayReceive(smsServiceFailed.reach, owner)).toBe(true);
    expect(mayReceive(smsFailed.reach, own)).toBe(true);
    expect(mayReceive(lowStock.reach, own)).toBe(false);
  });

  it('low stock reaches everyone who sees the stock, whatever their scope', () => {
    const saved = new Map([
      ['maria', settings('maria', { scope: StaffNotificationScope.OWN })],
    ]);
    expect(recipients(lowStock, [], saved)).toEqual(['irina', 'maria']);
  });

  it('low stock skips someone who switched it off in both channels', () => {
    const saved = new Map([
      [
        'maria',
        settings('maria', { inApp: [StaffNotificationTopic.NEW], email: [] }),
      ],
    ]);
    expect(recipients(lowStock, [], saved)).toEqual(['irina']);
  });

  it('a master of the booking who also follows the location gets it once', () => {
    expect(recipients(clientBookingCancelled, ['maria'])).toEqual([
      'irina',
      'maria',
    ]);
  });

  it('«Только мои» leaves out other bookings; both channels off leaves out the topic', () => {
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
    expect(recipients(clientBookingCancelled, ['olga'], saved)).toEqual([
      'olga',
    ]);
  });

  it('a saved «Все записи филиала» does not reach someone who lost booking read', () => {
    expect(
      recipients(
        reviewCreated,
        [],
        new Map([['olga', settings('olga', {})]]),
        null,
        new Map([['olga', own]]),
      ),
    ).toEqual([]);
  });

  it('people without access to the bookings are not readers and get nothing', () => {
    expect(recipients(clientBookingCancelled, ['gone'])).not.toContain('gone');
  });
});
