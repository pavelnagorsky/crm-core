import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { BookingChannelStatsService } from '../services/booking-channel-stats.service.js';
import { SaveBookingPageDto } from '../dto/save-booking-page.dto.js';
import { SaveBookingWidgetDto } from '../dto/save-booking-widget.dto.js';
import { BookingWidgetResponseDto } from '../dto/booking-widget-response.dto.js';
import { PublicBookingWidgetResponseDto } from '../dto/public-booking-widget-response.dto.js';
import { PublicBookingChannelEventsController } from './public-booking-channel-events.controller.js';

describe('Public booking channel events (HTTP)', () => {
  let app: INestApplication;
  const id = '11111111-1111-4111-8111-111111111111';
  const stats = { recordPage: vi.fn(), recordWidget: vi.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicBookingChannelEventsController],
      providers: [{ provide: BookingChannelStatsService, useValue: stats }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });
  afterAll(async () => app?.close());
  beforeEach(() => vi.clearAllMocks());

  it.each(['pages', 'widgets'])(
    'accepts a public %s event without accepting client counters',
    async (kind) => {
      const { body, headers } = await request(app.getHttpServer())
        .post(`/public/booking-${kind}/${id}/events`)
        .set('Origin', 'https://example.com')
        .send({ event: 'VIEW', views: 10000, bookings: 10000 })
        .expect(200);
      expect(body).toMatchObject({ isSuccess: true, responseValue: null });
      expect(headers['cache-control']).toBe('no-store');
      if (kind === 'pages')
        expect(stats.recordPage).toHaveBeenCalledExactlyOnceWith(
          id,
          'VIEW',
          undefined,
          undefined,
        );
      else
        expect(stats.recordWidget).toHaveBeenCalledExactlyOnceWith(
          id,
          'VIEW',
          undefined,
          undefined,
        );
    },
  );

  it.each(['pages', 'widgets'])(
    'validates %s IDs and event types before recording',
    async (kind) => {
      await request(app.getHttpServer())
        .post(`/public/booking-${kind}/invalid/events`)
        .send({ event: 'VIEW' })
        .expect(400);
      for (const payload of [{}, { event: 'BOOKING' }, { event: ['VIEW'] }]) {
        await request(app.getHttpServer())
          .post(`/public/booking-${kind}/${id}/events`)
          .send(payload)
          .expect(400);
      }
      expect(stats.recordPage).not.toHaveBeenCalled();
      expect(stats.recordWidget).not.toHaveBeenCalled();
    },
  );

  it('accepts widget events from any referer origin', async () => {
    await request(app.getHttpServer())
      .post(`/public/booking-widgets/${id}/events`)
      .set('Referer', 'https://any.example/path?query=value')
      .send({ event: 'FORM_OPEN' })
      .expect(200);
    expect(stats.recordWidget).toHaveBeenCalledExactlyOnceWith(
      id,
      'FORM_OPEN',
      undefined,
      undefined,
    );
  });

  it.each(['pages', 'widgets'])(
    'passes the %s visit touch on, cleaned',
    async (kind) => {
      await request(app.getHttpServer())
        .post(`/public/booking-${kind}/${id}/events`)
        .send({
          event: 'VIEW',
          traffic: {
            utmSource: '  instagram ',
            utmMedium: 42,
            utmCampaign: 'anna@example.com',
            referrerHost: 'l.instagram.com',
            fbclid: 'abc',
            unknown: 'dropped',
          },
        })
        .expect(200);
      const recorded = kind === 'pages' ? stats.recordPage : stats.recordWidget;
      const traffic = recorded.mock.calls[0][3] as Record<string, unknown>;
      expect(traffic).toEqual({
        utmSource: 'instagram',
        referrerHost: 'l.instagram.com',
        fbclid: 'abc',
      });
    },
  );

  it.each([
    ['a string', 'utm_source=ig'],
    ['an array', [{ utmSource: 'ig' }]],
    ['a number', 7],
    ['null', null],
  ])('never rejects an event because traffic is %s', async (_name, traffic) => {
    await request(app.getHttpServer())
      .post(`/public/booking-pages/${id}/events`)
      .send({ event: 'VIEW', traffic })
      .expect(200);
    expect(stats.recordPage).toHaveBeenCalledExactlyOnceWith(
      id,
      'VIEW',
      undefined,
      undefined,
    );
  });

  it('documents full widget settings and public appearance without allowedDomains', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
      {
        extraModels: [
          SaveBookingWidgetDto,
          BookingWidgetResponseDto,
          PublicBookingWidgetResponseDto,
        ],
      },
    );
    const schemas = document.components!.schemas!;
    for (const name of [
      'SaveBookingWidgetDto',
      'BookingWidgetResponseDto',
      'PublicBookingWidgetDetailsDto',
    ]) {
      const schema = schemas[name];
      expect(
        JSON.stringify(
          schema && 'properties' in schema
            ? schema.properties?.buttonAppearance
            : null,
        ),
      ).toContain('#/components/schemas/BookingWidgetButtonAppearanceDto');
      expect(
        schema && 'properties' in schema ? schema.properties : {},
      ).not.toHaveProperty('allowedDomains');
    }
    expect(schemas.SaveBookingWidgetDto).toMatchObject({
      required: expect.arrayContaining(['status', 'buttonAppearance']),
    });
    expect(schemas.BookingWidgetButtonAppearanceDto).toMatchObject({
      properties: {
        color: { type: 'string', nullable: true, pattern: '^#[0-9A-Fa-f]{6}$' },
        textColor: { type: 'string', nullable: true },
        text: { minLength: 1, maxLength: 40 },
        offset: { minimum: 8, maximum: 64 },
      },
    });
    expect(schemas.BookingWidgetButtonIcon).toMatchObject({
      enum: expect.arrayContaining(['CALENDAR', 'CUP']),
    });
    expect(schemas.BookingWidgetButtonIcon).toMatchObject({
      enum: expect.not.arrayContaining(['NONE']),
    });
  });

  it('publishes inherited optional analytics fields in both OpenAPI schemas', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
      {
        extraModels: [SaveBookingPageDto, SaveBookingWidgetDto],
      },
    );
    for (const name of ['SaveBookingPageDto', 'SaveBookingWidgetDto']) {
      const schema = document.components?.schemas?.[name];
      expect(schema).toMatchObject({
        properties: {
          googleAnalyticsId: { type: 'string', nullable: true, maxLength: 32 },
          yandexMetrikaId: { type: 'string', nullable: true, maxLength: 15 },
        },
      });
      const required = schema && 'required' in schema ? schema.required : [];
      expect(required).not.toContain('googleAnalyticsId');
      expect(required).not.toContain('yandexMetrikaId');
    }
  });
});
