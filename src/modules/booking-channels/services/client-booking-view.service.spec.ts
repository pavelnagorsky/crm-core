import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { booking } from '../../bookings/testing/factories/booking.factory.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { ClientBookingViewService } from './client-booking-view.service.js';

const NOW = new Date('2026-09-23T10:00:00Z');
const channel = { bookingPagePath: 'lokon', theme: {}, showStaff: true };

function setup(settings: Record<string, unknown> = {}) {
  const locations = {
    getBookingSettings: vi.fn().mockResolvedValue({
      clientChangesEnabled: true,
      clientChangeNoticeMinutes: 60,
      bookingVisibility: 'PUBLIC',
      reviewsEnabled: true,
      googleReviewUrl: 'https://g.page/r/abc',
      yandexReviewUrl: null,
      ...settings,
    }),
  };
  const reviews = {
    getBookingReviewState: vi
      .fn()
      .mockResolvedValue({ canReview: false, review: null }),
  };
  const loyalty = {
    abonementReserve: vi
      .fn()
      .mockResolvedValue({ held: [], byCounter: new Map([['c1', 2]]) }),
  };
  const notifications = {
    bookingSmsOutlook: vi.fn().mockResolvedValue({
      nextReminderAt: null,
      confirmationSms: true,
      bookedSmsWithLink: false,
    }),
    shortLink: vi.fn().mockResolvedValue('https://klendo.by/v/Ab3dE7k'),
  };
  const channels = { resolve: vi.fn().mockResolvedValue(channel) };
  const links = { brandPageSlug: vi.fn().mockResolvedValue('lokon-set') };
  const clients = {
    mailingsState: vi
      .fn()
      .mockResolvedValue({ brandId: 'b1', optedOut: false }),
  };
  const mailingAvailability = { available: vi.fn().mockResolvedValue(true) };
  const waitlist = { enrolledSessionId: vi.fn().mockResolvedValue('s1') };
  const service = new ClientBookingViewService(
    locations as never,
    reviews as never,
    loyalty as never,
    notifications as never,
    channels as never,
    links as never,
    clients as never,
    mailingAvailability as never,
    waitlist as never,
  );
  return { service, reviews, loyalty, channels, clients, waitlist };
}

function byAbonement(): BookingWithItems {
  const value = booking({
    item: { abonementAccountId: 'a1', abonementCounterId: 'c1' },
  });
  Object.assign(value.items[0], {
    abonementCounter: {
      title: 'Стрижки',
      initialVisits: 10,
      balance: 7,
      account: { name: 'Абонемент', validUntil: null },
    },
  });
  return value;
}

describe('ClientBookingViewService', () => {
  it('closes guest changes by the location deadline and passes the channel and SMS on', async () => {
    const { service, channels } = setup();
    const value = booking({ status: BookingStatus.PENDING });
    const view = await service.build(value, NOW);
    expect(view).toMatchObject({
      canCancel: true,
      canReschedule: true,
      changesUntil: new Date('2026-09-24T09:00:00Z'),
      cancelledBy: null,
      ...channel,
      guestPageSlug: 'lokon-set',
      nextSmsReminderAt: null,
      confirmationSms: true,
      shortUrl: 'https://klendo.by/v/Ab3dE7k',
    });
    expect(channels.resolve).toHaveBeenCalledWith(value, 'PUBLIC');
    expect(
      (await service.build(value, new Date('2026-09-24T09:00:00Z'))).canCancel,
    ).toBe(false);
  });

  it('shows what is left on the abonement line, upcoming visits taken off', async () => {
    const { service, loyalty } = setup();
    const view = await service.build(byAbonement(), NOW);
    expect(loyalty.abonementReserve).toHaveBeenCalledWith(['a1']);
    expect(view.items[0].abonement).toEqual({ remaining: 5, total: 10 });
  });

  it('asks no reserve without abonements', async () => {
    const { service, loyalty } = setup();
    const view = await service.build(booking(), NOW);
    expect(loyalty.abonementReserve).not.toHaveBeenCalled();
    expect(view.items[0].abonement).toBeNull();
  });

  it('says the seats came from the waitlist while the booking stays in that session', async () => {
    const { service, waitlist } = setup();
    expect((await service.build(booking(), NOW)).fromWaitlist).toBe(false);
    const enrolled = booking({ fromWaitlist: true, groupSessionId: 's1' });
    expect((await service.build(enrolled, NOW)).fromWaitlist).toBe(true);
    const byStaff = booking({
      fromWaitlist: true,
      groupSessionId: 's1',
      createdByUserId: 'user-1',
    });
    expect((await service.build(byStaff, NOW)).fromWaitlist).toBe(false);
    const moved = booking({ fromWaitlist: true, groupSessionId: 's2' });
    expect((await service.build(moved, NOW)).fromWaitlist).toBe(false);
    expect(waitlist.enrolledSessionId).toHaveBeenCalledWith(moved.id);
  });

  it('shows the certificate code as the guest reads it', async () => {
    const { service } = setup();
    expect(
      (await service.build(booking({ certificateCode: 'K7M4QX2' }), NOW))
        .certificateCode,
    ).toBe('K7M-4QX2');
  });

  it('sends map links while a review can be left or exists', async () => {
    const completed = booking({ status: BookingStatus.COMPLETED });
    const { service, reviews } = setup();
    expect((await service.build(completed, NOW)).reviewLinks).toBeNull();
    reviews.getBookingReviewState.mockResolvedValue({
      canReview: true,
      review: null,
    });
    expect((await service.build(completed, NOW)).reviewLinks).toEqual({
      google: 'https://g.page/r/abc',
      yandex: null,
    });
    expect(reviews.getBookingReviewState).toHaveBeenCalledWith(completed, true);
  });

  it('omits map links when the location has none', async () => {
    const { service, reviews } = setup({ googleReviewUrl: null });
    reviews.getBookingReviewState.mockResolvedValue({
      canReview: true,
      review: null,
    });
    expect(
      (await service.build(booking({ status: BookingStatus.COMPLETED }), NOW))
        .reviewLinks,
    ).toBeNull();
  });

  it('passes the mailings consent of the client and the brand availability', async () => {
    const { service, clients } = setup();
    const view = await service.build(booking(), NOW);
    expect(view.mailings).toEqual({ available: true, optedOut: false });
    expect(clients.mailingsState).toHaveBeenCalledWith('client');
  });

  it('has no mailings consent without a client', async () => {
    const { service, clients } = setup();
    const view = await service.build(booking({ clientId: null }), NOW);
    expect(view.mailings).toBeNull();
    expect(clients.mailingsState).not.toHaveBeenCalled();
  });
});
