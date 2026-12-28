import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import request from 'supertest';
import { DatabaseService } from '../src/database/database.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';
import { GrafanaClient } from '../src/modules/platform-health/clients/grafana.client.js';
import {
  healthyMetrics,
  quietRules,
} from '../src/modules/platform-health/testing/health-fixtures.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { ResponseInterceptor } from '../src/shared/interceptors/response.interceptor.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/** «Состояние системы» over HTTP: without Grafana and with a stubbed one. Only two throwaway accounts are written. */
describe('platform health', () => {
  const mark = `ph2e${randomUUID().slice(0, 8)}`;
  const apps: INestApplication[] = [];
  const tokens: Record<string, string> = {};
  const ids: string[] = [];
  let db: DatabaseService;

  async function start(grafana?: object) {
    const { AppModule } = await import('../src/app.module.js');
    let builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NotificationsService)
      .useValue({ enqueue: vi.fn(), sendSecret: vi.fn(), sendEmail: vi.fn() });
    if (grafana)
      builder = builder.overrideProvider(GrafanaClient).useValue(grafana);
    const app = (await builder.compile()).createNestApplication();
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
    apps.push(app);
    return app;
  }

  const get = (app: INestApplication, path: string, who = 'admin') =>
    request(app.getHttpServer())
      .get(path)
      .set('Authorization', `Bearer ${tokens[who]}`);

  let absent: INestApplication;

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    // The report is cached for half a minute, and the two apps would share it.
    process.env.CACHE_ENABLED = 'false';
    process.env.GRAFANA_API_TOKEN = '';
    process.env.GRAFANA_PUBLIC_URL = 'https://grafana.example.com';
    absent = await start();
    db = absent.get(DatabaseService);
    for (const [key, role] of [
      ['admin', UserRole.ADMIN],
      ['other', undefined],
    ] as const) {
      const user = await db.user.create({
        data: {
          firstName: key,
          lastName: mark,
          email: `${mark}-${key}@example.com`,
          role,
          emailVerifiedAt: new Date(),
        },
      });
      ids.push(user.id);
      tokens[key] = await absent
        .get(AuthService)
        .issueShortAccessToken(user.id, 600);
    }
  }, 300_000);

  afterAll(async () => {
    await db?.user.deleteMany({ where: { id: { in: ids } } });
    for (const app of apps) await app.close();
  }, 60_000);

  it('is only for a platform administrator', async () => {
    for (const path of [
      '/admin/platform/health',
      '/admin/platform/health/history',
    ]) {
      await request(absent.getHttpServer()).get(path).expect(401);
      await get(absent, path, 'other').expect(403);
    }
  });

  it('answers without Grafana', async () => {
    const response = await get(absent, '/admin/platform/health').expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = response.body.responseValue;
    expect(body.grafanaUrl).toBe('https://grafana.example.com');
    expect(typeof body.alertsConfigured).toBe('boolean');
    const status = Object.fromEntries(
      body.rows.map((row: { key: string; status: string }) => [
        row.key,
        row.status,
      ]),
    );
    expect(Object.keys(status)).toHaveLength(9);
    for (const key of ['SITE', 'BOOKING', 'JOBS', 'BACKUPS', 'SERVER'])
      expect(status[key]).toBe('NO_DATA');
    const history = await get(absent, '/admin/platform/health/history').expect(
      200,
    );
    expect(history.body.responseValue).toEqual({
      available: false,
      incidents: [],
    });
    await get(absent, '/admin/platform/health/history?days=31').expect(400);
  });

  it('answers with Grafana', async () => {
    const app = await start({
      configured: true,
      // Evaluated just now, whatever the clock of the fixtures says.
      rules: () =>
        Promise.resolve(
          quietRules().map((rule) => ({
            ...rule,
            lastEvaluation: new Date().toISOString(),
          })),
        ),
      query: () =>
        Promise.resolve({
          ...healthyMetrics(),
          scrapedAt: Date.now() / 1000,
        }),
      annotations: () => Promise.resolve([]),
    });
    const body = (await get(app, '/admin/platform/health').expect(200)).body
      .responseValue;
    expect(body.rows[0]).toMatchObject({
      key: 'SITE',
      status: 'OK',
      facts: { responseMs: 42 },
      problems: [],
    });
    const history = await get(
      app,
      '/admin/platform/health/history?days=30',
    ).expect(200);
    expect(history.body.responseValue).toEqual({
      available: true,
      incidents: [],
    });
  }, 300_000);
});
