import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import {
  STAFF_NOTIFICATION_TOPICS,
  STAFF_TELEGRAM_DEFAULT_TOPICS,
} from '../constants/staff-notification-topics.constants.js';
import { clientBookingCancelled } from '../definitions/client-booking-cancelled.definition.js';
import { clientBookingRequested } from '../definitions/client-booking-requested.definition.js';
import { clientWaiting } from '../definitions/client-waiting.definition.js';
import { colleagueBookingChange } from '../definitions/colleague-booking-change.definition.js';
import { invitationAccepted } from '../definitions/invitation-accepted.definition.js';
import { lowStock } from '../definitions/low-stock.definition.js';
import { reviewCreated } from '../definitions/review-created.definition.js';
import { scheduleEnding } from '../definitions/schedule-ending.definition.js';
import { smsFailed } from '../definitions/sms-failed.definition.js';
import { smsServiceFailed } from '../definitions/sms-service-failed.definition.js';
import { requestsUnanswered } from '../definitions/requests-unanswered.definition.js';
import { StaffInstantNotificationDefinition } from '../interfaces/staff-instant-notification-definition.interface.js';
import { StaffNotificationViewer } from '../interfaces/staff-notification-viewer.interface.js';
import { staffNotificationRecipients } from './staff-notification-recipients.rules.js';
import { mayReceive, reachable } from './staff-notification-registry.rules.js';

function access(
  overrides: Partial<StaffNotificationAccess>,
): StaffNotificationAccess {
  return {
    bookings: null,
    manageBookings: false,
    manageBlocks: false,
    manageSettings: false,
    inventory: false,
    loyalty: false,
    staffSchedule: false,
    manageTeam: false,
    owner: false,
    master: false,
    locationCount: 1,
    ...overrides,
  };
}

const owner = access({
  bookings: 'ALL',
  manageBookings: true,
  manageSettings: true,
  inventory: true,
  loyalty: true,
  staffSchedule: true,
  manageTeam: true,
  master: true,
  owner: true,
});
const all = access({ bookings: 'ALL', inventory: true });
const own = access({ bookings: 'OWN', master: true });
const storekeeper = access({ inventory: true });

// Salon «Центр»: Irina owns it and also works as a master, Maria runs it without being one,
// Olga and Dmitry are masters, Pavel keeps the stock.
const readers = new Map<string, StaffNotificationAccess>([
  ['irina', owner],
  ['maria', all],
  ['olga', own],
  ['dmitry', own],
  ['pavel', storekeeper],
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
    telegram: [...STAFF_TELEGRAM_DEFAULT_TOPICS],
    tomorrowSchedule: true,
    daySummary: true,
    weekSummary: true,
    updatedAt: new Date(),
    ...overrides,
  };
}

function viewers(
  definition: StaffInstantNotificationDefinition,
  ownUserIds: string[],
  options: {
    saved?: Map<string, StaffNotificationSettings>;
    actorUserId?: string | null;
    people?: Map<string, StaffNotificationAccess>;
    namedUserIds?: string[];
    telegram?: Set<string>;
  } = {},
): StaffNotificationViewer[] {
  return staffNotificationRecipients({
    reach: definition.reach,
    topic: definition.spec.topic,
    ownUserIds,
    namedUserIds: options.namedUserIds ?? [],
    actorUserId: options.actorUserId ?? null,
    readers: options.people ?? readers,
    settings: options.saved ?? new Map(),
    telegram: options.telegram ?? new Set(),
  }).sort((a, b) => a.userId.localeCompare(b.userId));
}

function recipients(
  definition: StaffInstantNotificationDefinition,
  ownUserIds: string[],
  saved = new Map<string, StaffNotificationSettings>(),
  people = readers,
): string[] {
  return viewers(definition, ownUserIds, { saved, people }).map(
    (viewer) => viewer.userId,
  );
}

describe('staffNotificationRecipients by the definitions', () => {
  it('an online request reaches its master and everyone following the location, not the storekeeper', () => {
    expect(recipients(clientBookingRequested, ['olga'])).toEqual([
      'irina',
      'maria',
      'olga',
    ]);
  });

  it("a colleague's change reaches only the masters, never its author", () => {
    expect(
      staffNotificationRecipients({
        reach: colleagueBookingChange.reach,
        topic: StaffNotificationTopic.NEW,
        ownUserIds: ['dmitry', 'maria'],
        namedUserIds: [],
        actorUserId: 'maria',
        readers,
        settings: new Map(),
        telegram: new Set(),
      }).map((viewer) => viewer.userId),
    ).toEqual(['dmitry']);
  });

  it('a client of the bot waits: everyone who leads the bookings, never a master with own ones', () => {
    const people = new Map(readers).set(
      'maria',
      access({ bookings: 'ALL', manageBookings: true }),
    );
    expect(recipients(clientWaiting, [], undefined, people)).toEqual([
      'irina',
      'maria',
    ]);
  });

  it('a client who waits is not left without anyone: the owner hears of it with the topic off', () => {
    const off = (userId: string) =>
      settings(userId, { inApp: [], email: [], telegram: [] });
    const saved = new Map([
      ['irina', off('irina')],
      ['maria', off('maria')],
    ]);
    const people = new Map(readers).set(
      'maria',
      access({ bookings: 'ALL', manageBookings: true }),
    );
    expect(recipients(clientWaiting, [], saved, people)).toEqual(['irina']);
    saved.delete('maria');
    expect(recipients(clientWaiting, [], saved, people)).toEqual(['maria']);
    // Other topics stay off.
    expect(
      recipients(
        smsServiceFailed,
        [],
        new Map([['irina', off('irina')]]),
        new Map([['irina', owner]]),
      ),
    ).toEqual([]);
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

  it('access is checked again at delivery', () => {
    expect(mayReceive(smsServiceFailed.reach, all)).toBe(false);
    expect(mayReceive(smsServiceFailed.reach, owner)).toBe(true);
    expect(mayReceive(smsFailed.reach, all)).toBe(true);
    expect(mayReceive(smsFailed.reach, own)).toBe(false);
    expect(mayReceive(clientBookingCancelled.reach, own)).toBe(true);
    expect(mayReceive(clientBookingCancelled.reach, storekeeper)).toBe(false);
    expect(mayReceive(lowStock.reach, own)).toBe(false);
    expect(mayReceive(lowStock.reach, storekeeper)).toBe(true);
  });

  it('low stock reaches everyone who sees the stock, without booking read too', () => {
    const saved = new Map([
      ['maria', settings('maria', { scope: StaffNotificationScope.OWN })],
    ]);
    expect(recipients(lowStock, [], saved)).toEqual([
      'irina',
      'maria',
      'pavel',
    ]);
  });

  it('low stock skips someone who switched it off in both channels', () => {
    const saved = new Map([
      [
        'maria',
        settings('maria', { inApp: [StaffNotificationTopic.NEW], email: [] }),
      ],
    ]);
    expect(recipients(lowStock, [], saved)).toEqual(['irina', 'pavel']);
  });

  it('Telegram alone brings a topic, but only to someone whose Telegram is connected', () => {
    const saved = new Map([
      [
        'maria',
        settings('maria', {
          inApp: [],
          email: [],
          telegram: [StaffNotificationTopic.LOW_STOCK],
        }),
      ],
    ]);
    const reached = (telegram: Set<string>) =>
      viewers(lowStock, [], { saved, telegram }).map((item) => item.userId);
    expect(reached(new Set(['maria']))).toContain('maria');
    expect(reached(new Set(['pavel']))).not.toContain('maria');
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

  it('a saved «Только мои» does not limit someone who is not a master', () => {
    const saved = new Map([
      ['maria', settings('maria', { scope: StaffNotificationScope.OWN })],
    ]);
    expect(recipients(clientBookingCancelled, ['olga'], saved)).toEqual([
      'irina',
      'maria',
      'olga',
    ]);
  });

  it('a saved «Все записи филиала» does not reach someone who lost booking read', () => {
    expect(
      recipients(
        reviewCreated,
        [],
        new Map([['olga', settings('olga', {})]]),
        new Map([['olga', own]]),
      ),
    ).toEqual([]);
  });

  it('a master of the booking without any booking read gets nothing', () => {
    expect(recipients(clientBookingCancelled, ['pavel'])).not.toContain(
      'pavel',
    );
  });

  it('people without access are not readers and get nothing', () => {
    expect(recipients(clientBookingCancelled, ['gone'])).not.toContain('gone');
  });

  it('unanswered requests: the location followers whole, the masters their part', () => {
    const saved = new Map([
      ['irina', settings('irina', { scope: StaffNotificationScope.OWN })],
    ]);
    expect(viewers(requestsUnanswered, ['olga', 'irina'], { saved })).toEqual([
      { userId: 'irina', whole: false },
      { userId: 'maria', whole: true },
      { userId: 'olga', whole: false },
    ]);
  });

  it('schedule ending: who changes the schedule whole, a master only their own', () => {
    expect(viewers(scheduleEnding, ['olga', 'irina'])).toEqual([
      { userId: 'irina', whole: true },
      { userId: 'olga', whole: false },
    ]);
  });

  it('invitation accepted: the owners and the inviter, never the author', () => {
    expect(
      viewers(invitationAccepted, [], {
        namedUserIds: ['maria'],
        actorUserId: 'olga',
      }),
    ).toEqual([
      { userId: 'irina', whole: true },
      { userId: 'maria', whole: false },
    ]);
    expect(viewers(invitationAccepted, [], { actorUserId: 'irina' })).toEqual(
      [],
    );
  });

  it('«Мои» offers the team topic to who can invite, the schedule to masters and schedulers', () => {
    expect(reachable(invitationAccepted.reach, all)).toBe(false);
    expect(
      reachable(invitationAccepted.reach, access({ manageTeam: true })),
    ).toBe(true);
    expect(reachable(scheduleEnding.reach, own)).toBe(true);
    expect(reachable(scheduleEnding.reach, storekeeper)).toBe(false);
  });
});
