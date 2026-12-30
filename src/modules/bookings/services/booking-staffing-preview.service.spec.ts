import { AnyStaffRule } from '@prisma/client';
import { PriceBook } from '../../pricing/engine/price-book.js';
import { PricingSession } from '../../pricing/session/pricing-session.js';
import {
  pricingSnapshot,
  pricingStaff,
  PRICING_TODAY,
} from '../../pricing/engine/testing/pricing-snapshot.factory.js';
import { BookingSchedulingService } from './booking-scheduling.service.js';
import { BookingStaffingPreviewService } from './booking-staffing-preview.service.js';

describe('BookingStaffingPreviewService', () => {
  const staff = {
    resolveStaffForService: vi.fn(),
    resolveStaffingForServices: vi.fn(),
  };
  const calendar = { freeStaffByLine: vi.fn() };
  const locations = { getBookingSettings: vi.fn() };
  const catalog = {
    resolveServicesForAvailability: vi.fn(),
    resolveBundleForAvailability: vi.fn(),
  };
  const staffLoad = { lastAssignedAt: vi.fn(), dayLoads: vi.fn() };
  // Ranking is the one booking creation uses.
  const scheduling = new BookingSchedulingService(
    staff as never,
    calendar as never,
    { assertPriceable: vi.fn() } as never,
    staffLoad as never,
  );
  const service = new BookingStaffingPreviewService(
    staff as never,
    calendar as never,
    locations as never,
    catalog as never,
    scheduling,
  );
  const book = new PriceBook(
    pricingSnapshot({
      services: { cut: 6000, color: 9000 },
      staff: [
        pricingStaff('anna', null, { cut: 7000 }),
        pricingStaff('boris', null, { cut: 5000 }),
      ],
    }),
    PRICING_TODAY,
  );
  const request = {
    serviceIds: ['cut'],
    bundleId: null,
    staffId: null,
    date: '2026-12-04',
    time: '18:00',
    pricing: { book: async () => book } as unknown as PricingSession,
  };

  beforeEach(() => {
    vi.resetAllMocks();
    locations.getBookingSettings.mockResolvedValue({
      timezone: 'UTC',
      anyStaffRule: AnyStaffRule.CHEAPER_AND_FREER,
    });
    catalog.resolveServicesForAvailability.mockResolvedValue([
      { id: 'cut', title: 'Cut', durationMinutes: 50, bufferMinutes: 10 },
    ]);
    staff.resolveStaffForService.mockResolvedValue([
      { id: 'anna' },
      { id: 'boris' },
    ]);
    calendar.freeStaffByLine.mockResolvedValue([
      [{ id: 'anna' }, { id: 'boris' }],
    ]);
    staffLoad.dayLoads.mockResolvedValue(new Map());
    staffLoad.lastAssignedAt.mockResolvedValue(new Map());
  });

  it('assigns the free staff member the location rule ranks first, over the whole visit', async () => {
    const result = await service.preview('location', request);
    expect(result).toEqual({
      qualifiedStaffIds: ['anna', 'boris'],
      freeStaffIds: ['anna', 'boris'],
      assignedStaffId: 'boris',
    });
    expect(calendar.freeStaffByLine.mock.calls[0][1]).toEqual([
      {
        candidates: [{ id: 'anna' }, { id: 'boris' }],
        startAt: new Date('2026-12-04T18:00:00.000Z'),
        serviceMinutes: 50,
        bufferMinutes: 10,
      },
    ]);
  });

  it('checks a single hourly service for the asked length', async () => {
    catalog.resolveServicesForAvailability.mockResolvedValue([
      {
        id: 'cut',
        title: 'Court',
        durationMode: 'RANGE',
        durationMinutes: 60,
        durationMinMinutes: 60,
        durationMaxMinutes: 180,
        durationStepMinutes: 30,
        bufferMinutes: 10,
      },
    ]);
    await service.preview('location', { ...request, durationMinutes: 125 });
    expect(calendar.freeStaffByLine.mock.calls[0][1][0]).toMatchObject({
      serviceMinutes: 125,
      bufferMinutes: 10,
    });
  });

  it('ranks only the free staff and reports nobody when none is free', async () => {
    calendar.freeStaffByLine.mockResolvedValue([[{ id: 'anna' }]]);
    expect((await service.preview('location', request)).assignedStaffId).toBe(
      'anna',
    );
    calendar.freeStaffByLine.mockResolvedValue([[]]);
    const none = await service.preview('location', request);
    expect(none.assignedStaffId).toBeNull();
    expect(none.qualifiedStaffIds).toEqual(['anna', 'boris']);
  });

  it('keeps the staff member that was asked for, free or not', async () => {
    calendar.freeStaffByLine.mockResolvedValue([[]]);
    const result = await service.preview('location', {
      ...request,
      staffId: 'anna',
    });
    expect(result.assignedStaffId).toBe('anna');
  });

  it('needs one staff member for a bundle and lasts the sum, or the longest when parallel', async () => {
    catalog.resolveServicesForAvailability.mockResolvedValue([
      { id: 'cut', title: 'Cut', durationMinutes: 30, bufferMinutes: 0 },
      { id: 'color', title: 'Color', durationMinutes: 45, bufferMinutes: 15 },
    ]);
    staff.resolveStaffingForServices.mockResolvedValue({
      coverableBySingle: [{ id: 'anna' }],
      requiresMultiple: false,
    });
    catalog.resolveBundleForAvailability.mockResolvedValue({
      executionMode: 'SEQUENTIAL',
    });
    const bundle = { ...request, serviceIds: ['cut', 'color'], bundleId: 'b' };
    await service.preview('location', bundle);
    // The last buffer is cut by the shift end: only the services must fit.
    expect(calendar.freeStaffByLine.mock.calls[0][1][0]).toMatchObject({
      serviceMinutes: 75,
      bufferMinutes: 15,
    });
    catalog.resolveBundleForAvailability.mockResolvedValue({
      executionMode: 'PARALLEL',
    });
    calendar.freeStaffByLine.mockClear();
    await service.preview('location', bundle);
    expect(calendar.freeStaffByLine.mock.calls[0][1][0]).toMatchObject({
      serviceMinutes: 45,
      bufferMinutes: 15,
    });
  });

  it('gives a bundle one staff member, ranked by the price of the whole visit', async () => {
    catalog.resolveServicesForAvailability.mockResolvedValue([
      { id: 'cut', title: 'Cut', durationMinutes: 30, bufferMinutes: 0 },
      { id: 'color', title: 'Color', durationMinutes: 45, bufferMinutes: 15 },
    ]);
    staff.resolveStaffingForServices.mockResolvedValue({
      coverableBySingle: [{ id: 'anna' }, { id: 'boris' }],
      requiresMultiple: false,
    });
    catalog.resolveBundleForAvailability.mockResolvedValue({
      executionMode: 'SEQUENTIAL',
    });
    // Boris is cheaper for the cut (50 against 70), color is 90 for both.
    const result = await service.preview('location', {
      ...request,
      serviceIds: ['cut', 'color'],
      bundleId: null,
    });
    expect(result.assignedStaffId).toBe('boris');
  });
});
