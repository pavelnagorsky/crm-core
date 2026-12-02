import { NotFoundException } from '@nestjs/common';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingLinkTokenService } from './booking-link-token.service.js';

function setup(bookingId: string | null = 'b1') {
  const clientNotifications = {
    resolveShortLink: vi.fn().mockResolvedValue(bookingId),
  };
  const bookings = {
    findById: vi.fn().mockResolvedValue(booking({ id: 'b1' })),
  };
  const tokens = { generateClientToken: vi.fn().mockReturnValue('token-1') };
  const service = new BookingLinkTokenService(
    clientNotifications as never,
    bookings as never,
    tokens as never,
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
});
