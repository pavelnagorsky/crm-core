import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BusinessRole, EmailStatus, Prisma, UserRole } from '@prisma/client';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { FileStorageService } from '../src/modules/files/services/file-storage.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';
import { TelegramSettings } from '../src/modules/telegram/services/telegram-settings.service.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/**
 * «Обращения» over HTTP on a real database. Everything written carries a random mark and is deleted; no letter leaves:
 * the notifications only add a row to the email log.
 */
const BOT_KEY = 'e2e-bot-key';

interface Row {
  id: string;
  status: string;
  message: string | null;
  user: { id: string } | null;
  business: { id: string; name: string } | null;
  waitingSince: string | null;
}

describe('platform requests', () => {
  const mark = `pr2e${randomUUID().slice(0, 8)}`;
  const digits = String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
  const ownerPhone = `+37529${digits}`;
  const strangerPhone = `+37533${digits}`;
  const topicId = `-1001:${mark}`;
  const telegramUserId = String(Math.floor(Math.random() * 1e12) + 1e12);
  const deleted: string[] = [];
  let app: INestApplication;
  let db: DatabaseService;
  let brandId: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const letters: string[] = [];

  /** Queues nothing, like a paused mail server. */
  const enqueue = vi.fn(
    async (
      notification: { emailTemplate: string; toEmail(): { to: string } },
      tx: Prisma.TransactionClient,
    ) => {
      const letter = await tx.emailMessage.create({
        data: {
          template: notification.emailTemplate,
          audience: 'ACCOUNT',
          deliveryMode: 'QUEUED',
          recipient: notification.toEmail().to,
          status: EmailStatus.QUEUED,
        },
      });
      letters.push(letter.id);
      return letter;
    },
  );

  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    who = 'admin',
  ) =>
    request(app.getHttpServer())
      [method](path)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const guest = (path: string, body: object) =>
    request(app.getHttpServer()).post(path).send(body);
  const base = '/admin/platform/requests';
  const list = async (
    query = '',
  ): Promise<{ items: Row[]; totalItems: number }> =>
    (
      await call('get', `${base}?search=${mark}&pageSize=100${query}`).expect(
        200,
      )
    ).body.responseValue;
  const card = async (id: string) =>
    (await call('get', `${base}/${id}`).expect(200)).body.responseValue;
  const question = async (body: object, who?: string): Promise<string> => {
    const sent = who
      ? call('post', '/public/support-requests', who).send(body)
      : guest('/public/support-requests', body);
    return (await sent.expect(201)).body.responseValue.id;
  };
  const reply = (id: string, text: string, key: string) =>
    call('post', `${base}/${id}/replies`)
      .set('Idempotency-Key', key)
      .send({ text });
  const event = (kind: string, second: number, number = 1) =>
    request(app.getHttpServer())
      .post('/telegram/support/requests')
      .set('X-Bot-Key', BOT_KEY)
      .send({
        eventKey: `${topicId}:${number}:${second}`,
        kind,
        at: new Date(Date.UTC(2026, 11, 1, 10, 0, second)).toISOString(),
        topicId,
        case: number,
        topicUrl: 'https://t.me/c/1/15',
        telegramUserId,
        name: `Ольга ${mark}`,
      });

  async function person(
    key: string,
    data: Partial<Prisma.UserUncheckedCreateInput> = {},
  ) {
    const user = await db.user.create({
      data: {
        firstName: key,
        lastName: mark,
        email: `${mark}-${key}@example.com`,
        emailVerifiedAt: new Date(),
        ...data,
      },
    });
    ids[key] = user.id;
    tokens[key] = await app
      .get(AuthService)
      .issueShortAccessToken(user.id, 600);
  }

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NotificationsService)
      .useValue({ enqueue, sendSecret: vi.fn(), sendEmail: vi.fn() })
      .overrideProvider(TelegramSettings)
      .useValue({ config: { botKey: BOT_KEY }, enabled: true })
      .overrideProvider(FileStorageService)
      .useValue({
        signPrivateUrl: async (key: string) => ({
          url: `https://files.test/${key}`,
          expiresAt: new Date(),
        }),
        delete: async (_: unknown, key: string) => {
          deleted.push(key);
        },
      })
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

    brandId = (await db.brand.create({ data: { name: `Локон ${mark}` } })).id;
    await person('admin', { role: UserRole.ADMIN });
    await person('owner', { phone: ownerPhone, phoneVerifiedAt: new Date() });
    await person('stranger', { phone: strangerPhone, emailVerifiedAt: null });
    await db.brandMembership.create({
      data: { userId: ids.owner, brandId, role: BusinessRole.OWNER },
    });
  }, 300_000);

  afterAll(async () => {
    if (db) {
      const userIds = Object.values(ids);
      await db.platformRequest.deleteMany({
        where: {
          OR: [
            { userId: { in: userIds } },
            { email: { startsWith: mark } },
            { name: { contains: mark } },
            { telegramTopicId: topicId },
          ],
        },
      });
      await db.privateFile.deleteMany({ where: { userId: { in: userIds } } });
      await db.emailMessage.deleteMany({ where: { id: { in: letters } } });
      await db.domainEvent.deleteMany({ where: { brandId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  }, 60_000);

  beforeEach(() => {
    enqueue.mockClear();
  });

  it('is closed to everyone but the administrator', async () => {
    await call('get', base, 'owner').expect(403);
    await request(app.getHttpServer()).get(base).expect(401);
    await request(app.getHttpServer())
      .post('/telegram/support/requests')
      .set('X-Bot-Key', 'wrong')
      .send({})
      .expect(401);
  });

  it('takes a question with files from a signed-in person and links the only business', async () => {
    const file = await db.privateFile.create({
      data: {
        userId: ids.owner,
        storageKey: `${mark}/photo`,
        fileName: 'photo.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 10,
      },
    });
    const id = await question(
      { message: ` Не печатает чек ${mark} `, fileIds: [file.id] },
      'owner',
    );
    expect(enqueue.mock.calls.map(([letter]) => letter.emailTemplate)).toEqual([
      'support-request-received',
      'support-request-forwarded',
    ]);
    const details = await card(id);
    expect(details).toMatchObject({
      channel: 'QUESTION',
      status: 'NEW',
      email: `${mark}-owner@example.com`,
      message: `Не печатает чек ${mark}`,
      user: { id: ids.owner },
      business: { id: brandId, name: `Локон ${mark}` },
      attachments: 1,
      possibleUser: null,
      files: [
        { fileName: 'photo.jpg', url: `https://files.test/${mark}/photo` },
      ],
    });
    expect(details.waitingSince).toBe(details.createdAt);

    await call('delete', `${base}/${id}`).expect(204);
    expect(deleted).toEqual([`${mark}/photo`]);
    expect(await db.privateFile.count({ where: { id: file.id } })).toBe(0);
    await call('get', `${base}/${id}`).expect(404);
    await call('delete', `${base}/${id}`).expect(404);
  });

  it('refuses a guest without an email and with files', async () => {
    await guest('/public/support-requests', { message: 'Вопрос' }).expect(400);
    await guest('/public/support-requests', {
      message: 'Вопрос',
      email: `${mark}-guest@example.com`,
      fileIds: [randomUUID()],
    }).expect(400);
    await guest('/public/feedback', { name: mark }).expect(400);
  });

  it('knows a person by a confirmed contact and only guesses by another one', async () => {
    const known = (
      await guest('/public/feedback', {
        name: `Анна ${mark}`,
        phone: ownerPhone,
        kind: 'MOVING',
        message: 'YCLIENTS',
      }).expect(201)
    ).body.responseValue.id;
    expect(await card(known)).toMatchObject({
      channel: 'SITE_FORM',
      kind: 'MOVING',
      user: { id: ids.owner },
      business: { id: brandId },
    });
    // The author left no email: only the sales mailbox gets a letter.
    expect(enqueue.mock.calls.map(([letter]) => letter.emailTemplate)).toEqual([
      'feedback-forwarded',
    ]);

    // The phone of the owner next to a stranger's email: the answer would go to the stranger.
    const foreign = (
      await guest('/public/feedback', {
        name: `Кто-то ${mark}`,
        phone: ownerPhone,
        email: `${mark}-other@example.com`,
      }).expect(201)
    ).body.responseValue.id;
    expect(await card(foreign)).toMatchObject({
      user: null,
      business: null,
      possibleUser: { id: ids.owner, matchedBy: 'PHONE' },
    });
    await call('delete', `${base}/${foreign}`).expect(204);
    const mask = (
      await guest('/public/feedback', {
        name: `Маска ${mark}`,
        email: '%@example.com',
      }).expect(201)
    ).body.responseValue.id;
    expect((await card(mask)).possibleUser).toBeNull();
    await call('delete', `${base}/${mask}`).expect(204);

    const guessed = await question({
      message: `Вопрос ${mark}`,
      email: `${mark}-stranger@example.com`,
    });
    expect(await card(guessed)).toMatchObject({
      user: null,
      possibleUser: { id: ids.stranger, matchedBy: 'EMAIL' },
    });
    await call('patch', `${base}/${guessed}`)
      .send({ dismissUserId: ids.stranger })
      .expect(204);
    expect((await card(guessed)).possibleUser).toBeNull();
    await call('patch', `${base}/${guessed}`)
      .send({ userId: ids.owner })
      .expect(204);
    const linked = await card(guessed);
    expect(linked).toMatchObject({
      user: { id: ids.owner },
      business: { id: brandId },
    });
    expect(linked.previous.map(({ id }: Row) => id)).toEqual([known]);
    await call('patch', `${base}/${guessed}`)
      .send({ userId: null, dismissUserId: ids.owner })
      .expect(204);
    // The business goes with its person, and the person is not offered again.
    expect(await card(guessed)).toMatchObject({
      user: null,
      business: null,
      possibleUser: null,
    });
    await call('patch', `${base}/${guessed}`)
      .send({ brandId: randomUUID() })
      .expect(404);
    await call('patch', `${base}/${guessed}`).send({}).expect(400);
  });

  it('answers once and waits for the client, then takes their words back to work', async () => {
    const id = await question({
      message: `Как убрать мастера ${mark}`,
      email: `${mark}-ask@example.com`,
    });
    await reply(id, 'Откройте «Команда»', '').expect(400);
    enqueue.mockClear();
    await Promise.all([
      reply(id, 'Откройте «Команда»', 'key-1').expect(204),
      reply(id, 'Откройте «Команда»', 'key-1').expect(204),
    ]);
    expect(enqueue).toHaveBeenCalledTimes(1);
    let details = await card(id);
    expect(details).toMatchObject({ status: 'WAITING', waitingSince: null });
    expect(details.messages).toMatchObject([
      {
        author: 'ADMIN',
        writtenBy: `admin ${mark}`,
        text: 'Откройте «Команда»',
        delivery: 'SENDING',
      },
    ]);

    const letter = letters[letters.length - 1];
    await db.emailMessage.update({
      where: { id: letter },
      data: { status: 'FAILED', failedAt: new Date() },
    });
    expect((await card(id)).messages[0].delivery).toBe('FAILED');
    // Sent again from the email log, which is cleaned up later.
    await db.emailMessage.update({
      where: { id: letter },
      data: { status: 'SENT', sentAt: new Date() },
    });
    expect((await card(id)).messages[0].delivery).toBe('SENT');
    await db.emailMessage.delete({ where: { id: letter } });
    expect((await card(id)).messages[0].delivery).toBe('SENT');

    await call('post', `${base}/${id}/client-messages`)
      .send({ text: 'Не вижу такого раздела' })
      .expect(204);
    details = await card(id);
    expect(details.status).toBe('IN_PROGRESS');
    expect(details.waitingSince).not.toBeNull();
    expect(
      details.messages.map(({ author }: { author: string }) => author),
    ).toEqual(['ADMIN', 'CLIENT']);
    expect(
      (await list('&status=IN_PROGRESS')).items.map((row) => row.id),
    ).toEqual([id]);
  });

  it('cannot answer by email to a phone', async () => {
    const id = (
      await guest('/public/feedback', {
        name: `Пётр ${mark}`,
        phone: `+37544${digits}`,
      }).expect(201)
    ).body.responseValue.id;
    const { body } = await reply(id, 'Здравствуйте', 'key').expect(409);
    expect(body.responseCode).toBe('PLATFORM_REQUEST_HAS_NO_EMAIL');
    expect((await card(id)).status).toBe('NEW');
  });

  it('leads a Telegram talk by its events, repeated and out of order', async () => {
    // A talk begins with the client: this one is of a talk nobody knows.
    await event('CLOSED', 9, 7).expect(204);
    await event('CLIENT_WROTE', 1).expect(204);
    await event('CLIENT_WROTE', 3).expect(204);
    await event('ANSWERED', 4).expect(204);
    await event('CLIENT_WROTE', 3).expect(204);
    const [talk] = (await list('&channel=TELEGRAM')).items;
    expect(talk).toMatchObject({ status: 'WAITING', message: null });
    expect(
      (await card(talk.id)).events.map(({ kind }: { kind: string }) => kind),
    ).toEqual(['CLIENT_WROTE', 'CLIENT_WROTE', 'ANSWERED']);
    await event('CLOSED', 5).expect(204);
    await event('CLIENT_WROTE', 6, 2).expect(204);
    const talks = (await list('&channel=TELEGRAM&orderDirection=asc')).items;
    expect(talks.map(({ status }) => status)).toEqual(['RESOLVED', 'NEW']);

    const { body } = await call('patch', `${base}/${talk.id}`)
      .send({ status: 'NEW' })
      .expect(409);
    expect(body.responseCode).toBe('PLATFORM_REQUEST_LED_BY_TELEGRAM');
    await reply(talk.id, 'Ответ', 'key').expect(409);
    await call('patch', `${base}/${talk.id}`)
      .send({ userId: ids.owner })
      .expect(204);
  });

  it('counts the tabs like the list and finds by notes, phone and business', async () => {
    const counts = (
      await call('get', `${base}/counts?search=${mark}`).expect(200)
    ).body.responseValue;
    expect(counts.all).toBe((await list()).totalItems);
    for (const [status, key] of [
      ['NEW', 'new'],
      ['IN_PROGRESS', 'inProgress'],
      ['WAITING', 'waiting'],
      ['RESOLVED', 'resolved'],
      ['SPAM', 'spam'],
    ])
      expect(counts[key]).toBe((await list(`&status=${status}`)).totalItems);

    const [first] = (await list('&status=NEW&channel=SITE_FORM')).items;
    const note = `звонок-${mark.slice(-6)}`;
    await call('post', '/admin/platform/notes')
      .send({ requestId: first.id, text: `Был ${note}` })
      .expect(201);
    await call('post', '/admin/platform/notes')
      .send({ requestId: first.id, userId: ids.owner, text: 'x' })
      .expect(400);
    const found = async (search: string): Promise<Row[]> =>
      (
        await call(
          'get',
          `${base}?search=${encodeURIComponent(search)}`,
        ).expect(200)
      ).body.responseValue.items;
    expect((await found(note)).map(({ id }) => id)).toEqual([first.id]);
    expect((await found(`80 44 ${digits}`)).length).toBe(1);
    expect(
      (await found(`Локон ${mark}`)).every(
        (row) => row.business?.id === brandId,
      ),
    ).toBe(true);
    await list('&orderBy=waitingSince&orderDirection=asc');
    await call('get', `${base}?orderBy=notes`).expect(400);
  });

  it('puts waiting requests on «Обзор» until they are answered', async () => {
    const id = await question({
      message: `Срочно ${mark}`,
      email: `${mark}-urgent@example.com`,
    });
    const line = async () => {
      const { today } = (
        await call('get', '/admin/platform/attention').expect(200)
      ).body.responseValue;
      return today.find(
        (item: { request: Row | null }) => item.request?.id === id,
      );
    };
    expect(await line()).toMatchObject({
      subjectId: id,
      reason: 'REQUEST_NEW',
      canSnooze: false,
      business: null,
      user: null,
    });
    const badges = async () =>
      (await call('get', '/admin/platform/badges').expect(200)).body
        .responseValue.newRequests;
    const before = await badges();
    await call('patch', `${base}/${id}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(204);
    expect(await badges()).toBe(before - 1);
    expect(await line()).toMatchObject({ reason: 'REQUEST_WAITING' });
    await reply(id, 'Уже смотрим', `${mark}-urgent`).expect(204);
    expect(await line()).toBeUndefined();
    // A promise about the request brings it back, with the answer as the last contact.
    await call('post', '/admin/platform/notes')
      .send({ requestId: id, text: 'Перезвонить', followUpOn: '2026-01-01' })
      .expect(201);
    expect(await line()).toMatchObject({
      subjectId: id,
      reason: 'FOLLOW_UP',
      note: { text: 'Перезвонить' },
      lastContact: { kind: 'NOTE' },
    });
    await call('patch', `${base}/${id}`)
      .send({ status: 'RESOLVED' })
      .expect(204);
    expect((await card(id)).resolvedAt).not.toBeNull();
  });
});
