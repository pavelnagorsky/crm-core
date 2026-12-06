import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';

describe('Application smoke test (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          isSuccess: true,
          responseCode: 'SUCCESS',
          responseValue: { status: 'ok' },
        });
        expect(body.responseValue.timestamp).toEqual(expect.any(String));
      });
  });

  // The worker picks up jobs other specs left in the queues, and a graceful stop waits up to
  // 10 s for them (STOP_TIMEOUT_MS in job-queue.service.ts; compose gives the container 30 s).
  afterEach(async () => {
    await app.close();
  }, 30_000);
});
