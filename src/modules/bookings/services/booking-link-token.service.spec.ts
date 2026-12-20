import { NotFoundException } from '@nestjs/common';
import { DurationMode, ResourceTerm, StaffKind } from '@prisma/client';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingLinkTokenService } from './booking-link-token.service.js';

function setup(bookingId: string | null = 'b1') {
  const clientNotifications = {
    resolveShortLink: vi.fn().mockResolvedValue(bookingId),
    shortLink: vi.fn().mockResolvedValue('https://klendo.by/v/Ab3dE7k'),
  };
  const locations = {
    findPublicProfile: vi.fn().mockResolvedValue({
      city: 'Минск',
      addressLine: 'ул. Ленина, 5',
      phone: null,
      brand: { name: 'Локон' },
      businessType: null,
      personTerm: null,
      resourceTerm: ResourceTerm.TABLE,
    }),
  };
  const bookings = {
    findById: vi.fn().mockResolvedValue(booking({ id: 'b1' })),
  };
  const tokens = { generateClientToken: vi.fn().mockReturnValue('token-1') };
  const service = new BookingLinkTokenService(
    clientNotifications as never,
    bookings as never,
    tokens as never,
    locations as never,
  );
  return { service, clientNotifications, bookings, tokens };
}

describe('BookingLinkTokenService.resolveToken', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('issues a fresh management token of the linked booking', async () => {
    const { service, clientNotifications, tokens } = setup();
    await expect(service.resolveToken('Ab3dE7k')).resolves.toBe('token-1');
    expect(clientNotifications.resolveShortLink).toHaveBeenCalledWith(
      'Ab3dE7k',
    );
    expect(tokens.generateClientToken).toHaveBeenCalledWith('b1');
  });

  it('answers 404 for an unknown code', async () => {
    const { service, tokens } = setup(null);
    await expect(service.resolveToken('Ab3dE7k')).rejects.toMatchObject({
      errorCode: 'BOOKING_LINK_NOT_FOUND',
      status: 404,
    });
    expect(tokens.generateClientToken).not.toHaveBeenCalled();
  });

  it.each(['short', 'Ab3dE7k8', 'Ab3-E7k'])(
    'does not look up a malformed code %s',
    async (code) => {
      const { service, clientNotifications } = setup();
      await expect(service.resolveToken(code)).rejects.toMatchObject({
        errorCode: 'BOOKING_LINK_NOT_FOUND',
      });
      expect(clientNotifications.resolveShortLink).not.toHaveBeenCalled();
    },
  );

  it('answers 404 for a deleted booking or an inactive location', async () => {
    const { service, bookings } = setup();
    bookings.findById.mockRejectedValue(new NotFoundException());
    await expect(service.resolveToken('Ab3dE7k')).rejects.toMatchObject({
      errorCode: 'BOOKING_LINK_NOT_FOUND',
    });
  });

  it('answers 404 once the management access has expired', async () => {
    const { service, tokens } = setup();
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    await expect(service.resolveToken('Ab3dE7k')).rejects.toMatchObject({
      errorCode: 'BOOKING_LINK_NOT_FOUND',
    });
    expect(tokens.generateClientToken).not.toHaveBeenCalled();
  });

  it('builds the calendar file of the linked booking with its salon and link', async () => {
    const { service, bookings } = setup();
    bookings.findById.mockResolvedValue(
      booking({ id: 'b1', status: BookingStatus.CANCELLED }),
    );
    const file = await service.calendarFile(
      'Ab3dE7k',
      new Date('2026-09-23T10:00:00Z'),
    );
    expect(file).toContain('UID:b1@klendo');
    expect(file).toContain('SUMMARY:Локон: ');
    expect(file).toContain('LOCATION:Минск\\, ул. Ленина\\, 5');
    expect(file).toContain('URL:https://klendo.by/v/Ab3dE7k');
    expect(file).toContain('STATUS:CANCELLED');
  });

  it('names several tables of an hourly service once in the calendar file', async () => {
    const { service, bookings } = setup();
    const [line] = booking({ id: 'b1' }).items;
    const table = {
      ...line,
      serviceTitle: 'Пул',
      serviceDuration: 120,
      staffKind: StaffKind.RESOURCE,
      stage: 0,
      service: { durationMode: DurationMode.RANGE },
    };
    bookings.findById.mockResolvedValue(
      booking({ id: 'b1', items: [table, { ...table, id: 'i2' }] }),
    );
    const file = await service.calendarFile(
      'Ab3dE7k',
      new Date('2026-09-23T10:00:00Z'),
    );
    expect(file).toContain('SUMMARY:Локон: Пул · 2 ч · 2 стола\r\n');
  });

  it('answers 404 for the calendar of an unknown code', async () => {
    const { service } = setup(null);
    await expect(service.calendarFile('Ab3dE7k')).rejects.toMatchObject({
      errorCode: 'BOOKING_LINK_NOT_FOUND',
    });
  });
});
