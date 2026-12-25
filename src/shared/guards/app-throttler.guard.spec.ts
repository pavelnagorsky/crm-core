import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { throttlerConfig } from '../../config/throttler.config.js';
import { SkipRateLimit } from '../decorators/skip-rate-limit.decorator.js';
import { StrictRateLimit } from '../decorators/strict-rate-limit.decorator.js';
import { GlobalExceptionFilter } from '../filters/exception.filter.js';
import { AppThrottlerGuard } from './app-throttler.guard.js';

const BOT_KEY = 'k'.repeat(32);

@Controller()
class ProbeController {
  @StrictRateLimit()
  @Get('strict')
  strict(): string {
    return 'ok';
  }

  @Get('open')
  open(): string {
    return 'ok';
  }

  @Get('open-too')
  openToo(): string {
    return 'ok';
  }

  @SkipRateLimit()
  @Get('skipped')
  skipped(): string {
    return 'ok';
  }
}

describe('AppThrottlerGuard (HTTP)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot(throttlerConfig),
        ConfigModule.forRoot({
          ignoreEnvFile: true,
          isGlobal: true,
          load: [() => ({ telegram: { botKey: BOT_KEY } })],
        }),
      ],
      controllers: [ProbeController],
      providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });
  afterEach(async () => app?.close());

  it('rejects strict routes after 10 requests with TOO_MANY_REQUESTS', async () => {
    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer()).get('/strict').expect(200);
    }
    const res = await request(app.getHttpServer()).get('/strict').expect(429);
    expect(JSON.stringify(res.body)).toContain('TOO_MANY_REQUESTS');
    await request(app.getHttpServer()).get('/open').expect(200);
  });

  it('limits each endpoint separately at 300 per minute', async () => {
    const server = app.getHttpServer();
    const statuses: number[] = [];
    for (let i = 0; i < 302; i++) {
      statuses.push((await request(server).get('/open')).status);
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(300);
    expect(statuses.slice(300)).toEqual([429, 429]);
    await request(server).get('/open-too').expect(200);
    // 300+ sequential HTTP requests: well under a second alone, over 5s on a machine busy with the full suite.
  }, 30_000);

  describe('requests of the Telegram bot', () => {
    const statuses = async (headers: Record<string, string>, count: number) => {
      const result: number[] = [];
      for (let i = 0; i < count; i++)
        result.push(
          (await request(app.getHttpServer()).get('/strict').set(headers))
            .status,
        );
      return result;
    };

    it('counts by the person with the right key', async () => {
      const first = { 'X-Bot-Key': BOT_KEY, 'X-Bot-User': '100' };
      expect((await statuses(first, 11)).at(-1)).toBe(429);
      await expect(
        statuses({ 'X-Bot-Key': BOT_KEY, 'X-Bot-User': '200' }, 1),
      ).resolves.toEqual([200]);
    });

    it.each([
      ['a wrong key', { 'X-Bot-Key': 'wrong' }],
      ['no key', {}],
    ])('counts by IP with %s, whoever the request names', async (_, key) => {
      for (let i = 0; i < 10; i++)
        await statuses({ ...key, 'X-Bot-User': String(i + 1) }, 1);
      await expect(
        statuses({ ...key, 'X-Bot-User': '99' } as never, 1),
      ).resolves.toEqual([429]);
    });

    it('counts by IP when the right key names nobody', async () => {
      const nobody = { 'X-Bot-Key': BOT_KEY, 'X-Bot-User': 'x:1' };
      await statuses(nobody, 10);
      await expect(statuses({}, 1)).resolves.toEqual([429]);
    });
  });

  it('never throttles routes marked with SkipRateLimit', async () => {
    for (let i = 0; i < 80; i++) {
      await request(app.getHttpServer()).get('/skipped').expect(200);
    }
  });
});
