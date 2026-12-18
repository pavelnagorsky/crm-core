import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import { ResponseInterceptor } from '../../../shared/interceptors/response.interceptor.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { AccessService } from '../../access/services/access.service.js';
import { PermissionGuard, PERMISSIONS_KEY } from '../../auth/guards/permission.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { ResourceExportFactory } from '../factories/resource-export.factory.js';
import { ResourceInsightsService } from '../services/resource-insights.service.js';
import { ResourceInsightsController } from './resource-insights.controller.js';

const locationId = '22222222-2222-4222-8222-222222222222';

describe('Resource insights API (HTTP)', () => {
  let app: INestApplication;
  const insights = { get: vi.fn(), report: vi.fn() };
  const exports = { build: vi.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ResourceInsightsController],
      providers: [
        { provide: ResourceInsightsService, useValue: insights },
        { provide: ResourceExportFactory, useValue: exports },
        { provide: AccessService, useValue: {} },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(SessionGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.init();
  });
  afterAll(async () => app?.close());
  beforeEach(() => {
    vi.clearAllMocks();
    insights.get.mockResolvedValue([
      {
        staffId: 'r1',
        name: 'Сауна 1',
        bookedMinutes: 250,
        openMinutes: 600,
        load: 42,
        revenue: new Prisma.Decimal('120.5'),
        visits: 4,
      },
    ]);
  });

  it('returns the items with the revenue as a two-digit string', async () => {
    const { body } = await request(app.getHttpServer())
      .get(`/locations/${locationId}/staff-insights/resources`)
      .query({ from: '2026-12-01', to: '2026-12-07' })
      .expect(200);
    expect(insights.get).toHaveBeenCalledWith(locationId, '2026-12-01', '2026-12-07');
    expect(body.responseValue.items).toEqual([
      {
        staffId: 'r1',
        name: 'Сауна 1',
        bookedMinutes: 250,
        openMinutes: 600,
        load: 42,
        revenue: '120.50',
        visits: 4,
      },
    ]);
  });

  it.each([
    [{ from: '2026-12-08', to: '2026-12-01' }],
    [{ from: '2026-12-01' }],
    [{ from: '2024-01-01', to: '2026-12-01' }],
  ])('400 for a bad period %j', async (query) => {
    await request(app.getHttpServer())
      .get(`/locations/${locationId}/staff-insights/resources`)
      .query(query)
      .expect(400);
    expect(insights.get).not.toHaveBeenCalled();
  });

  it('the export is an xlsx download', async () => {
    const { Readable } = await import('node:stream');
    insights.report.mockResolvedValue({ items: [] });
    exports.build.mockReturnValue({
      filename: 'analitika-resursov.xlsx',
      stream: Readable.from(['x']),
    });
    const response = await request(app.getHttpServer())
      .get(`/locations/${locationId}/staff-insights/resources/export`)
      .query({ from: '2026-12-01', to: '2026-12-07' })
      .expect(200);
    expect(insights.report).toHaveBeenCalledWith(
      locationId,
      '2026-12-01',
      '2026-12-07',
    );
    expect(response.headers['content-disposition']).toContain(
      'analitika-resursov.xlsx',
    );
  });

  it('both routes need analytics.location:read', () => {
    for (const method of ['read', 'export'] as const) {
      expect(
        Reflect.getMetadata(
          PERMISSIONS_KEY,
          ResourceInsightsController.prototype[method],
        ),
      ).toEqual([{ claim: Claim.ANALYTICS_LOCATION, access: PermissionAccess.READ }]);
    }
  });
});
