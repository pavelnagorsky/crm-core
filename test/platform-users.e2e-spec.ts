import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BusinessRole, UserRole } from '@prisma/client';
import request from 'supertest';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AccessDirectoryService } from '../src/modules/access/directory/services/access-directory.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { BrandDirectoryService } from '../src/modules/brand/directory/services/brand-directory.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';
import { PlatformNotesFacade } from '../src/modules/platform-notes/services/platform-notes.facade.js';
import { StaffDirectoryService } from '../src/modules/staff/directory/services/staff-directory.service.js';
import { UserDirectoryService } from '../src/modules/user/directory/services/user-directory.service.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/**
 * The people and notes of the admin panel over HTTP on a real database. Everything read or written here belongs to
 * throwaway accounts and a throwaway business with a random mark; no letter leaves: the notifications are a stub.
 */
const DAY = 86_400_000;

describe('platform users and notes', () => {
  const mark = `pe2e${randomUUID().slice(0, 8)}`;
  const phoneTail = String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
  const notifications = {
    enqueue: vi.fn(),
    sendSecret: vi.fn(),
    sendEmail: vi.fn(),
  };
  let app: INestApplication;
  let db: DatabaseService;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  let brandId: string;
  let deletedBrandId: string;
  let locationId: string;

  const server = () => app.getHttpServer();
  const get = (path: string, who = 'admin') =>
    request(server()).get(path).set('Authorization', `Bearer ${tokens[who]}`);
  const post = (path: string, who = 'admin') =>
    request(server()).post(path).set('Authorization', `Bearer ${tokens[who]}`);

  async function person(
    key: string,
    data: {
      role?: UserRole;
      createdAt?: Date;
      confirmed?: boolean;
      phone?: string;
      firstName?: string;
    } = {},
  ) {
    const user = await db.user.create({
      data: {
        firstName: data.firstName ?? key,
        lastName: mark,
        email: `${mark}-${key.toLowerCase()}@example.com`,
        role: data.role,
        phone: data.phone,
        createdAt: data.createdAt,
        emailVerifiedAt: data.confirmed === false ? null : new Date(),
      },
    });
    ids[key] = user.id;
    tokens[key] = await app
      .get(AuthService)
      .issueShortAccessToken(user.id, 600);
  }

  async function invitation(userId: string, createdAt: Date) {
    await db.accessInvitation.create({
      data: {
        brandId,
        issuerId: ids.owner,
        tokenHash: randomUUID(),
        tokenEncrypted: 'e2e',
        expiresAt: new Date(Date.now() + DAY),
        acceptedAt: new Date(),
        acceptedById: userId,
        createdAt,
      },
    });
  }

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NotificationsService)
      .useValue(notifications)
      .compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        exceptionFactory,
      }),
    );
    await app.init();
    db = app.get(DatabaseService);

    brandId = (
      await db.brand.create({
        data: { name: `Ёлка ${mark}`, taxId: '191 234 567' },
      })
    ).id;
    deletedBrandId = (
      await db.brand.create({
        data: { name: `Old ${mark}`, deletedAt: new Date() },
      })
    ).id;
    locationId = (
      await db.location.create({
        data: {
          brandId,
          name: 'Центр',
          countryCode: 'BY',
          currency: 'BYN',
          timezone: 'Europe/Minsk',
        },
      })
    ).id;

    await person('admin', { role: UserRole.ADMIN });
    await person('owner', {
      createdAt: new Date(Date.now() - 100 * DAY),
      phone: `+37529${phoneTail}`,
      firstName: 'Алёна',
    });
    await person('staffer');
    await person('lonely', { confirmed: false });
    await person('former');

    await db.brandMembership.createMany({
      data: [
        { userId: ids.owner, brandId, role: BusinessRole.OWNER },
        {
          userId: ids.former,
          brandId: deletedBrandId,
          role: BusinessRole.OWNER,
        },
      ],
    });
    await db.locationMembership.create({
      data: { userId: ids.staffer, locationId, role: BusinessRole.STAFF },
    });
    await db.staff.createMany({
      data: [
        { kind: 'PERSON', locationId, name: 'Мастер', userId: ids.staffer },
        { kind: 'PERSON', locationId, name: 'Второй' },
        { kind: 'RESOURCE', locationId, name: 'Кабинет' },
      ],
    });
    // Invited before the account existed: registered by invitation.
    await invitation(ids.staffer, new Date(Date.now() - DAY));
    // The owner registered first and was invited later.
    await invitation(ids.owner, new Date());
  }, 120_000);

  afterAll(async () => {
    const userIds = Object.values(ids);
    const brandIds = [brandId, deletedBrandId].filter(Boolean);
    if (db) {
      await db.domainEvent.deleteMany({
        where: { brandId: { in: brandIds } },
      });
      await db.brand.deleteMany({ where: { id: { in: brandIds } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  }, 60_000);

  const listOf = async (query: string) =>
    (
      await get(
        `/admin/platform/users?search=${mark}&pageSize=100${query}`,
      ).expect(200)
    ).body.responseValue;

  it('puts each person in exactly one tab, with numbers equal to the list', async () => {
    const summary = (
      await get(`/admin/platform/users/summary?search=${mark}`).expect(200)
    ).body.responseValue;
    expect(summary.tabs).toEqual({ all: 5, owners: 1, staff: 1, none: 3 });
    const seen: string[] = [];
    for (const [segment, tab] of [
      ['OWNER', 'owners'],
      ['STAFF', 'staff'],
      ['NONE', 'none'],
    ]) {
      const list = await listOf(`&segment=${segment}`);
      expect(list.totalItems).toBe(summary.tabs[tab]);
      expect(list.items).toHaveLength(summary.tabs[tab]);
      seen.push(...list.items.map((item: { id: string }) => item.id));
    }
    expect(seen.sort()).toEqual(Object.values(ids).sort());
    expect((await listOf('')).totalItems).toBe(summary.tabs.all);
    const filtered = await get(
      `/admin/platform/users/summary?search=${mark}&emailConfirmed=false&signUpMethod=VK`,
    ).expect(200);
    expect(filtered.body.responseValue.tabs.all).toBe(0);
    expect(summary.total).toBeGreaterThanOrEqual(5);
    expect(summary.new30Days).toBeGreaterThanOrEqual(4);
    expect(summary.withoutBusiness).toBeGreaterThanOrEqual(3);
  });

  it('keeps the tabs of the whole platform equal to the list', async () => {
    const { tabs } = (await get('/admin/platform/users/summary').expect(200))
      .body.responseValue;
    expect(tabs.owners + tabs.staff + tabs.none).toBe(tabs.all);
    for (const [query, count] of [
      ['', tabs.all],
      ['&segment=OWNER', tabs.owners],
      ['&segment=STAFF', tabs.staff],
      ['&segment=NONE', tabs.none],
    ]) {
      const response = await get(
        `/admin/platform/users?pageSize=1${query}`,
      ).expect(200);
      expect(response.body.responseValue.totalItems).toBe(count);
    }
  });

  it('counts as invited only an account made after its invitation', async () => {
    const invited = await listOf('&invited=true');
    expect(invited.items.map((item: { id: string }) => item.id)).toEqual([
      ids.staffer,
    ]);
    expect((await listOf('&invited=false')).totalItems).toBe(4);
  });

  it('filters, searches and sorts', async () => {
    expect((await listOf('&emailConfirmed=false')).totalItems).toBe(1);
    expect((await listOf('&admins=true')).totalItems).toBe(1);
    expect((await listOf('&signUpMethod=GOOGLE')).totalItems).toBe(0);
    expect(
      (await listOf('&signUpSource=DIRECT&signUpSource=VK')).totalItems,
    ).toBe(0);
    const to = new Date(Date.now() - 50 * DAY).toISOString();
    expect((await listOf(`&createdTo=${to}`)).totalItems).toBe(1);
    expect((await listOf(`&createdFrom=${to}`)).totalItems).toBe(4);
    const oldest = await listOf('&orderDirection=asc');
    expect(oldest.items[0]).toMatchObject({
      id: ids.owner,
      segment: 'OWNER',
      invited: false,
      businesses: [{ brandId, role: 'OWNER' }],
    });
    await listOf('&orderBy=name');
    await listOf('&orderBy=lastSeenAt');
    for (const search of [`алена ${mark}`, `80 29 ${phoneTail}`]) {
      const found = await get(
        `/admin/platform/users?search=${encodeURIComponent(search)}`,
      ).expect(200);
      expect(found.body.responseValue.items[0].id).toBe(ids.owner);
    }
  });

  it('shows the card with businesses, channels and sign-ins', async () => {
    await db.userSignIn.create({
      data: { userId: ids.staffer, method: 'PASSWORD', userAgent: 'e2e' },
    });
    const used = new Date('2026-05-01T10:00:00Z');
    await db.telegramLink.create({
      data: {
        userId: ids.staffer,
        telegramUserId: BigInt(`9${phoneTail}1234567`),
        chatId: BigInt(1),
        name: 'e2e',
        lastUsedAt: used,
      },
    });
    await db.aiConnection.create({
      data: {
        userId: ids.staffer,
        kind: 'PLATFORM',
        level: 'WRITE',
        clientId: mark,
        clientName: mark,
        redirectHost: 'example.com',
        refreshTokenHash: randomUUID(),
        rotatedAt: used,
        refreshExpiresAt: new Date(Date.now() + 86_400_000),
        lastUsedAt: used,
      },
    });
    const response = await get(`/admin/platform/users/${ids.staffer}`).expect(
      200,
    );
    expect(response.body.responseValue).toMatchObject({
      segment: 'STAFF',
      invited: true,
      telegram: { connected: true, lastUsedAt: '2026-05-01T10:00:00.000Z' },
      ai: { connected: true, lastUsedAt: '2026-05-01T10:00:00.000Z' },
      businesses: [
        {
          brandId,
          role: 'STAFF',
          brandRole: null,
          locations: [{ locationId, name: 'Центр', role: 'STAFF' }],
        },
      ],
    });
    const signIns = await get(
      `/admin/platform/users/${ids.staffer}/sign-ins`,
    ).expect(200);
    expect(signIns.body.responseValue).toMatchObject({
      totalItems: 1,
      items: [{ method: 'PASSWORD', userAgent: 'e2e' }],
    });
    await get(`/admin/platform/users/${randomUUID()}`).expect(404);
  });

  it('serves the directories', async () => {
    const brands = app.get(BrandDirectoryService);
    expect(await brands.search(`елка ${mark}`)).toEqual([brandId]);
    expect(await brands.search('191234567')).toContain(brandId);
    expect(
      await app
        .get(UserDirectoryService)
        .findIdsByContact(`${mark}-lonely@example`),
    ).toEqual([ids.lonely]);
    expect(
      (
        await new StaffDirectoryService(testDb(db)).countsByBrands([brandId])
      ).get(brandId),
    ).toEqual({ people: 2, devices: 1 });
    const access = app.get(AccessDirectoryService);
    expect(await access.membersOf(brandId)).toHaveLength(2);
  });

  it('keeps notes of a business and a person', async () => {
    const created = (
      await post('/admin/platform/notes')
        .send({ brandId, text: '  Позвонить  ', followUpOn: '2026-01-10' })
        .expect(201)
    ).body.responseValue;
    expect(created).toMatchObject({
      brandId,
      userId: null,
      text: 'Позвонить',
      followUpOn: '2026-01-10',
      followedAt: null,
      authorId: ids.admin,
      authorName: `admin ${mark}`,
    });
    await post('/admin/platform/notes').send({ text: 'x' }).expect(400);
    await post('/admin/platform/notes')
      .send({ brandId, userId: ids.owner, text: 'x' })
      .expect(400);
    await post('/admin/platform/notes')
      .send({ userId: randomUUID(), text: 'x' })
      .expect(404);
    await get('/admin/platform/notes').expect(400);

    const facade = app.get(PlatformNotesFacade);
    const due = async () =>
      (await facade.openFollowUps(new Date('2026-01-10'))).map(
        (note) => note.id,
      );
    expect(await due()).toContain(created.id);
    expect((await facade.lastByBrands([brandId])).get(brandId)?.id).toBe(
      created.id,
    );

    const done = await post(`/admin/platform/notes/${created.id}/done`).expect(
      200,
    );
    expect(done.body.responseValue.followedAt).not.toBeNull();
    expect(await due()).not.toContain(created.id);

    const moved = await request(server())
      .patch(`/admin/platform/notes/${created.id}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ followUpOn: '2026-01-09' })
      .expect(200);
    expect(moved.body.responseValue).toMatchObject({
      text: 'Позвонить',
      followUpOn: '2026-01-09',
      followedAt: null,
    });

    const own = (
      await post('/admin/platform/notes')
        .send({ userId: ids.owner, text: 'О человеке' })
        .expect(201)
    ).body.responseValue;
    expect((await facade.lastByUsers([ids.owner])).get(ids.owner)?.id).toBe(
      own.id,
    );
    const list = await get(`/admin/platform/notes?userId=${ids.owner}`).expect(
      200,
    );
    expect(list.body.responseValue.totalItems).toBe(1);

    await request(server())
      .delete(`/admin/platform/notes/${own.id}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .expect(204);
  });

  it('refuses everyone but a platform administrator', async () => {
    const id = ids.lonely;
    for (const path of [
      '/admin/platform/users',
      '/admin/platform/users/summary',
      `/admin/platform/users/${id}`,
      `/admin/platform/users/${id}/sign-ins`,
      `/admin/platform/notes?userId=${id}`,
    ])
      await get(path, 'owner').expect(403);
    for (const path of [
      `/admin/platform/users/${id}/resend-confirmation`,
      `/admin/platform/users/${id}/send-password-help`,
      `/admin/platform/users/${id}/end-sessions`,
      '/admin/platform/notes',
      `/admin/platform/notes/${id}/done`,
    ])
      await post(path, 'owner').expect(403);
    await request(server())
      .patch(`/admin/platform/notes/${id}`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .expect(403);
    await request(server())
      .delete(`/admin/platform/notes/${id}`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .expect(403);
    await request(server()).get('/admin/platform/users').expect(401);
  });

  it('sends the letters about the account', async () => {
    await post(
      `/admin/platform/users/${ids.lonely}/resend-confirmation`,
    ).expect(204);
    expect(notifications.sendSecret).toHaveBeenCalledOnce();
    await post(
      `/admin/platform/users/${ids.lonely}/resend-confirmation`,
    ).expect(429);
    await post(`/admin/platform/users/${ids.owner}/resend-confirmation`).expect(
      409,
    );
    await post(`/admin/platform/users/${ids.lonely}/send-password-help`).expect(
      204,
    );
    expect(notifications.enqueue).toHaveBeenCalledOnce();
    expect(notifications.enqueue.mock.calls[0][0].toEmail().data.link).toMatch(
      new RegExp(
        `/auth/forgot-password\\?email=${mark}-lonely%40example\\.com$`,
      ),
    );
  });

  it('ends the sessions of another person only', async () => {
    await db.refreshToken.create({
      data: {
        userId: ids.staffer,
        tokenHash: randomUUID(),
        expiryDate: new Date(Date.now() + DAY),
      },
    });
    await get('/users/me', 'staffer').expect(200);
    // Revocation is kept to the second: a token of the same second stays valid.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await post(`/admin/platform/users/${ids.staffer}/end-sessions`).expect(204);
    expect(
      await db.refreshToken.count({ where: { userId: ids.staffer } }),
    ).toBe(0);
    await get('/users/me', 'staffer').expect(401);
    const own = await post(
      `/admin/platform/users/${ids.admin}/end-sessions`,
    ).expect(409);
    expect(own.body.responseCode).toBe('CANNOT_END_OWN_SESSIONS');
  });
});
