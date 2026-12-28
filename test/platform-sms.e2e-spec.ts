import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PhoneCodeSmsStatus,
  SmsMessageKind,
  SmsMessageStatus,
  SmsProviderKind,
  UserRole,
} from '@prisma/client';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/** The SMS journal over HTTP on a real database. Nothing is sent; every row belongs to one marked business. */
describe('platform sms', () => {
  const mark = `ps2e${randomUUID().slice(0, 8)}`;
  const digits = String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
  const day = (hour: number) => new Date(Date.UTC(2020, 0, 15, hour));
  const period =
    'from=2020-01-15T00:00:00.000Z&to=2020-01-15T23:59:59.999Z&pageSize=100';
  const userIds: string[] = [];
  let app: INestApplication;
  let db: DatabaseService;
  let brandId: string;
  let locationId: string;
  let adminToken: string;
  let userToken: string;

  const journal = async (query: string) =>
    (
      await request(app.getHttpServer())
        .get(`/admin/platform/sms?${period}${query}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
    ).body.responseValue;

  async function person(role: UserRole) {
    const user = await db.user.create({
      data: {
        email: `${mark}-${role.toLowerCase()}@example.com`,
        emailVerifiedAt: new Date(),
        role,
      },
    });
    userIds.push(user.id);
    return app.get(AuthService).issueShortAccessToken(user.id, 600);
  }

  const salonSms = (
    hour: number,
    phone: string,
    status: SmsMessageStatus,
    errorCode: string | null = null,
    over: { sentAt?: Date } = {},
  ) =>
    db.smsMessage.create({
      data: {
        locationId,
        phone,
        clientName: `Секрет ${mark}`,
        kind: SmsMessageKind.REMINDER,
        text: `Текст ${mark}`,
        segments: 1,
        provider: SmsProviderKind.ROCKET_SMS,
        status,
        errorCode,
        sendAt: day(hour),
        createdAt: day(hour),
        ...over,
      },
    });

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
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

    adminToken = await person(UserRole.ADMIN);
    userToken = await person(UserRole.USER);
    brandId = (await db.brand.create({ data: { name: `Локон ${mark}` } })).id;
    locationId = (
      await db.location.create({
        data: {
          brandId,
          name: `Филиал ${mark}`,
          countryCode: 'BY',
          currency: 'BYN',
          timezone: 'Europe/Minsk',
        },
      })
    ).id;
    await salonSms(9, `+37529${digits}`, SmsMessageStatus.DELIVERED);
    await salonSms(10, `+37533${digits}`, SmsMessageStatus.FAILED, 'BAD_PHONE');
    await salonSms(12, '+375447770011', SmsMessageStatus.QUEUED);
    // Waited for the morning: belongs to the day it left on.
    await salonSms(-3, '+375447770012', SmsMessageStatus.SENT, null, {
      sentAt: day(6),
    });
    await salonSms(20, '+375447770013', SmsMessageStatus.SENT, null, {
      sentAt: day(30),
    });
    const verification = await db.phoneVerification.create({
      data: { phone: `+37529${digits}`, locationId },
    });
    await db.phoneCodeSms.create({
      data: {
        verificationId: verification.id,
        phone: `+37529${digits}`,
        locationId,
        ip: '127.0.0.1',
        status: PhoneCodeSmsStatus.SENT,
        createdAt: day(11),
      },
    });
  }, 300_000);

  afterAll(async () => {
    if (db) {
      await db.phoneVerification.deleteMany({ where: { locationId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  });

  it('shows the messages of the business and the codes of Klendo together, newest first', async () => {
    const { items, totalItems, counts } = await journal(`&search=${mark}`);
    expect(items.map((sms: { kind: string }) => sms.kind)).toEqual([
      'REMINDER',
      null,
      'REMINDER',
      'REMINDER',
      'REMINDER',
    ]);
    expect(totalItems).toBe(5);
    expect(counts).toEqual({ all: 5, sent: 3, failed: 1 });
    expect(items[4].sentAt).toBe(day(6).toISOString());
    expect(items[1]).toMatchObject({
      status: 'SENT',
      business: { id: brandId, name: `Локон ${mark}` },
    });
  });

  it('gives away neither the client nor the text', async () => {
    const answer = JSON.stringify(await journal(`&search=${mark}`));
    expect(answer).not.toContain('Секрет');
    expect(answer).not.toContain('Текст');
    expect(answer).not.toContain(digits);
    expect(answer).toContain(`···-${digits.slice(3, 5)}-${digits.slice(5)}`);
  });

  it('finds by the last digits of the phone and by the tab', async () => {
    const byPhone = await journal(`&search=29${digits}`);
    expect(byPhone.totalItems).toBe(2);
    const failed = await journal(`&search=${mark}&outcome=FAILED`);
    expect(failed.items).toHaveLength(1);
    expect(failed.items[0]).toMatchObject({ errorCode: 'BAD_PHONE' });
    expect(failed.totalItems).toBe(1);
    expect(failed.counts.all).toBe(5);
  });

  it('is closed for everyone else', async () => {
    await request(app.getHttpServer())
      .get(`/admin/platform/sms?${period}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
  });
});
