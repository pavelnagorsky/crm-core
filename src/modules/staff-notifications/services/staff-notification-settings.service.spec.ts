import { readFileSync } from 'node:fs';
import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
  UserRole,
} from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { PermissionScope } from '../../access/enums/permission-scope.enum.js';
import { staffNotificationPreferences } from '../rules/staff-notification-settings.rules.js';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import {
  STAFF_NOTIFICATION_TOPICS,
  STAFF_TELEGRAM_DEFAULT_TOPICS,
} from '../constants/staff-notification-topics.constants.js';
import { StaffNotificationSettingsService } from './staff-notification-settings.service.js';

const TG = new Set<StaffNotificationTopic>(STAFF_TELEGRAM_DEFAULT_TOPICS);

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

const master = access({ bookings: 'OWN', master: true });
// Sees every booking and works as a master: the only one who chooses the scope.
const ownerMaster = access({ bookings: 'ALL', master: true, owner: true });
// Sees every booking, is not a master: gets all of them.
const manager = access({ bookings: 'ALL' });

function row(
  overrides: Partial<StaffNotificationSettings>,
): StaffNotificationSettings {
  return {
    userId: 'olga',
    locationId: 'loc',
    scope: StaffNotificationScope.OWN,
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

function setup(
  saved: StaffNotificationSettings | null = null,
  who: StaffNotificationAccess | null = master,
  inBrand: StaffNotificationSettings[] = saved ? [saved] : [],
  permissions: Record<string, Record<string, string>> = {},
) {
  const other = { saved: null as StaffNotificationSettings | null };
  const tx = {
    $executeRaw: vi.fn(),
    staffNotificationSettings: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { userId_locationId: { locationId: string } };
        }) =>
          where.userId_locationId.locationId === 'loc' ? saved : other.saved,
      ),
      findMany: vi.fn().mockResolvedValue(inBrand),
      upsert: vi.fn(),
    },
  };
  const db = {
    staffNotificationSettings: {
      findUnique: vi.fn().mockResolvedValue(saved),
      findMany: vi.fn().mockResolvedValue(inBrand),
    },
    $transaction: vi.fn(async (work: (value: typeof tx) => unknown) =>
      work(tx),
    ),
  };
  const accessService = {
    staffNotificationAccess: vi.fn().mockResolvedValue(who),
    userAccess: vi.fn().mockResolvedValue({
      role: UserRole.USER,
      permissions,
      brandMemberships: [],
      locationMemberships: [
        { locationId: 'loc', brandId: 'brand' },
        { locationId: 'north', brandId: 'brand' },
        { locationId: 'far', brandId: 'other-brand' },
      ],
    }),
  };
  const users = {
    findAccessParticipants: vi
      .fn()
      .mockResolvedValue([{ email: 'olga@example.com' }]),
  };
  const reader = {
    locationBrands: vi.fn().mockResolvedValue(new Map([['loc', 'brand']])),
  };
  const links = new Map<string, unknown>();
  return {
    service: new StaffNotificationSettingsService(
      testDb(db),
      accessService as never,
      users as never,
      reader as never,
      { liveLinks: vi.fn(async () => links) } as never,
    ),
    links,
    db,
    tx,
    other,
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
    expect(view.topics.map((item) => item.topic)).toEqual([
      StaffNotificationTopic.NEW,
      StaffNotificationTopic.REQUESTED,
      StaffNotificationTopic.REQUESTS_UNANSWERED,
      StaffNotificationTopic.CHANGED,
      StaffNotificationTopic.CANCELLED,
      StaffNotificationTopic.REVIEW,
      StaffNotificationTopic.SCHEDULE_ENDING,
    ]);
    expect(view.topics.every((item) => item.inApp && item.email === true)).toBe(
      true,
    );
  });

  it('someone without booking read still sees the stock and SMS topics', async () => {
    const { service } = setup(
      null,
      access({ inventory: true, manageSettings: true }),
    );
    const view = await service.view('pavel', 'loc');
    expect(view.canChooseScope).toBe(false);
    expect(view.topics).toEqual([
      {
        topic: StaffNotificationTopic.SMS_SERVICE,
        inApp: true,
        email: true,
        telegram: TG.has(StaffNotificationTopic.SMS_SERVICE),
      },
      {
        topic: StaffNotificationTopic.SMS_BALANCE,
        inApp: true,
        email: true,
        telegram: TG.has(StaffNotificationTopic.SMS_BALANCE),
      },
      {
        topic: StaffNotificationTopic.LOW_STOCK,
        inApp: true,
        email: true,
        telegram: TG.has(StaffNotificationTopic.LOW_STOCK),
      },
      {
        topic: StaffNotificationTopic.TRANSFERS,
        inApp: true,
        email: null,
        telegram: TG.has(StaffNotificationTopic.TRANSFERS),
      },
    ]);
  });

  it('someone with nothing in the location sees no topics', async () => {
    const { service } = setup(null, null);
    await expect(service.view('gone', 'loc')).resolves.toMatchObject({
      topics: [],
    });
  });

  it('brand topics come from the latest row in the brand', async () => {
    const here = row({ userId: 'irina' });
    const latest = row({
      userId: 'irina',
      locationId: 'north',
      inApp: [StaffNotificationTopic.NEW],
      email: [],
    });
    const { service } = setup(here, access({ bookings: 'ALL', owner: true }), [
      latest,
      here,
    ]);
    const view = await service.view('irina', 'loc');
    const topic = (value: StaffNotificationTopic) =>
      view.topics.find((item) => item.topic === value);
    expect(topic(StaffNotificationTopic.SUBSCRIPTION)).toEqual({
      topic: StaffNotificationTopic.SUBSCRIPTION,
      inApp: false,
      email: null,
      telegram: true,
    });
    expect(topic(StaffNotificationTopic.NEW)?.inApp).toBe(true);
  });

  it('saving a few topics keeps the rest, unavailable ones included', async () => {
    const { service, tx } = setup(
      row({ email: [StaffNotificationTopic.LOW_STOCK] }),
    );
    await service.save('olga', 'loc', {
      scope: StaffNotificationScope.OWN,
      topics: [
        { topic: StaffNotificationTopic.NEW, inApp: false, email: true },
        // Not available to a master: ignored.
        { topic: StaffNotificationTopic.LOW_STOCK, inApp: false, email: false },
      ],
    });
    const data = tx.staffNotificationSettings.upsert.mock.calls[0][0].update;
    expect(data.inApp).not.toContain(StaffNotificationTopic.NEW);
    expect(data.inApp).toContain(StaffNotificationTopic.LOW_STOCK);
    expect(data.email.sort()).toEqual(
      [StaffNotificationTopic.LOW_STOCK, StaffNotificationTopic.NEW].sort(),
    );
  });

  it('a brand topic is saved to every location of the brand, other topics there stay', async () => {
    const { service, tx, other } = setup(
      null,
      access({ bookings: 'ALL', owner: true }),
    );
    other.saved = row({
      userId: 'irina',
      locationId: 'north',
      inApp: [StaffNotificationTopic.NEW, StaffNotificationTopic.SUBSCRIPTION],
      email: [StaffNotificationTopic.NEW],
    });
    await service.save('irina', 'loc', {
      scope: StaffNotificationScope.ALL,
      topics: [
        {
          topic: StaffNotificationTopic.SUBSCRIPTION,
          inApp: false,
          email: null,
        },
        { topic: StaffNotificationTopic.CANCELLED, inApp: false, email: false },
      ],
    });
    const calls = tx.staffNotificationSettings.upsert.mock.calls.map(
      ([call]) => call,
    );
    expect(
      calls.map((call) => call.where.userId_locationId.locationId),
    ).toEqual(['loc', 'north']);
    // NEW stays as it was there; the brand topics are as in «Центр»: SUBSCRIPTION off, TEAM on.
    expect(calls[1].update.inApp).toEqual([
      StaffNotificationTopic.NEW,
      StaffNotificationTopic.TEAM,
    ]);
    expect(calls[1].update.email).not.toContain(
      StaffNotificationTopic.CANCELLED,
    );
    expect(calls[1].create.scope).toBe(StaffNotificationScope.ALL);
  });

  it('a location without a row gets one with the defaults and the brand topic', async () => {
    const { service, tx } = setup(
      null,
      access({ bookings: 'ALL', owner: true }),
    );
    await service.save('irina', 'loc', {
      scope: StaffNotificationScope.ALL,
      topics: [
        {
          topic: StaffNotificationTopic.SUBSCRIPTION,
          inApp: false,
          email: null,
        },
      ],
    });
    const north = tx.staffNotificationSettings.upsert.mock.calls[1][0];
    expect(north.create.inApp).toContain(StaffNotificationTopic.NEW);
    expect(north.create.inApp).not.toContain(
      StaffNotificationTopic.SUBSCRIPTION,
    );
  });

  it('«Все записи филиала» needs booking read', async () => {
    const { service } = setup();
    await expect(
      service.save('olga', 'loc', {
        scope: StaffNotificationScope.ALL,
        topics: [],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('a master with booking read chooses the scope and the saved one counts', async () => {
    const { service } = setup(
      row({ userId: 'irina', scope: StaffNotificationScope.OWN }),
      ownerMaster,
    );
    await expect(service.view('irina', 'loc')).resolves.toMatchObject({
      scope: StaffNotificationScope.OWN,
      canChooseScope: true,
    });
  });

  it('someone with booking read who is not a master has no choice and gets every booking', async () => {
    const { service } = setup(
      row({ userId: 'maria', scope: StaffNotificationScope.OWN }),
      manager,
    );
    await expect(service.view('maria', 'loc')).resolves.toMatchObject({
      scope: StaffNotificationScope.ALL,
      canChooseScope: false,
    });
  });

  it('a switch of a daily message keeps the scope and the topics saved by then', async () => {
    const saved = row({ inApp: [StaffNotificationTopic.NEW] });
    const { service, tx } = setup(saved, ownerMaster);
    await service.save('irina', 'loc', { topics: [], daySummary: false });
    expect(tx.$executeRaw).toHaveBeenCalledBefore(
      tx.staffNotificationSettings.findUnique,
    );
    expect(
      tx.staffNotificationSettings.upsert.mock.calls[0][0].update,
    ).toMatchObject({
      scope: StaffNotificationScope.OWN,
      inApp: [StaffNotificationTopic.NEW],
      tomorrowSchedule: true,
      daySummary: false,
    });
  });

  it('someone who is not a master cannot save «Только мои», only the scope they have', async () => {
    const { service, tx } = setup(null, manager);
    await expect(
      service.save('maria', 'loc', {
        scope: StaffNotificationScope.OWN,
        topics: [],
      }),
    ).rejects.toMatchObject({ status: 400 });
    await service.save('maria', 'loc', {
      scope: StaffNotificationScope.ALL,
      topics: [],
    });
    expect(tx.staffNotificationSettings.upsert).toHaveBeenCalled();
  });

  it('Telegram: connected or not, and the column of each topic', async () => {
    const { service, links } = setup(
      row({ telegram: [StaffNotificationTopic.CHANGED] }),
    );
    await expect(service.view('olga', 'loc')).resolves.toMatchObject({
      telegramConnected: false,
    });
    links.set('olga', { linkId: 'link', userId: 'olga' });
    const view = await service.view('olga', 'loc');
    expect(view.telegramConnected).toBe(true);
    expect(
      view.topics.filter((item) => item.telegram).map((item) => item.topic),
    ).toEqual([StaffNotificationTopic.CHANGED]);
  });

  it('the daily messages are offered to who can get them', async () => {
    const mine = await setup().service.view('olga', 'loc');
    expect(mine).toMatchObject({
      tomorrowSchedule: true,
      daySummary: null,
      weekSummary: null,
    });
    const owner = await setup(null, manager, [], {
      [`${PermissionScope.LOCATION}:loc`]: {
        [Claim.ANALYTICS_LOCATION]: PermissionAccess.READ,
      },
    }).service.view('maria', 'loc');
    expect(owner).toMatchObject({
      tomorrowSchedule: null,
      daySummary: true,
      weekSummary: true,
    });
  });

  it.each([
    ['without the Telegram fields', {}],
    ['with null for Telegram', { telegram: null }],
  ])('a save %s keeps the saved values', async (_name, fields) => {
    const { service, tx } = setup(
      row({
        telegram: [StaffNotificationTopic.CHANGED],
        tomorrowSchedule: false,
      }),
    );
    await service.save('olga', 'loc', {
      scope: StaffNotificationScope.OWN,
      topics: [StaffNotificationTopic.NEW, StaffNotificationTopic.CHANGED].map(
        (topic) => ({ topic, inApp: false, email: true, ...fields }),
      ),
    });
    expect(
      tx.staffNotificationSettings.upsert.mock.calls[0][0].update,
    ).toMatchObject({
      telegram: [StaffNotificationTopic.CHANGED],
      tomorrowSchedule: false,
      daySummary: true,
    });
  });

  it('Telegram of a brand topic goes to every location of the brand', async () => {
    const { service, tx } = setup(
      null,
      access({ bookings: 'ALL', owner: true }),
    );
    await service.save('irina', 'loc', {
      scope: StaffNotificationScope.ALL,
      topics: [
        {
          topic: StaffNotificationTopic.SUBSCRIPTION,
          inApp: true,
          email: null,
          telegram: false,
        },
      ],
    });
    const north = tx.staffNotificationSettings.upsert.mock.calls[1][0];
    expect(north.create.telegram).not.toContain(
      StaffNotificationTopic.SUBSCRIPTION,
    );
  });

  it('the defaults of someone without a row are those of the database', () => {
    const schema = readFileSync('src/database/schema.prisma', 'utf8');
    const [, model] = schema.split('model StaffNotificationSettings {');
    const ofField = (name: string) =>
      model
        .split('\n')
        .find((line) => line.trim().startsWith(`${name} `))!
        .split('@default(')[1]
        .trim();
    const defaults = staffNotificationPreferences(null, manager);
    expect(ofField('telegram')).toBe(`[${defaults.telegram.join(', ')}])`);
    expect(ofField('tomorrowSchedule')).toBe(`${defaults.tomorrowSchedule})`);
    expect(ofField('daySummary')).toBe(`${defaults.daySummary})`);
    expect(ofField('weekSummary')).toBe(`${defaults.weekSummary})`);
  });
});
