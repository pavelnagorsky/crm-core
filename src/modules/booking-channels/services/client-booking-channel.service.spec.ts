import { BookingPalette, BookingVisibility } from '@prisma/client';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { resolveBookingPresetTheme } from '../rendering/booking-form.js';
import { ClientBookingChannelService } from './client-booking-channel.service.js';

function form(palette: BookingPalette, showStaff = true) {
  return {
    palette,
    customBackground: null,
    customSurface: null,
    customText: null,
    customMuted: null,
    customAccent: null,
    customAccentText: null,
    headline: 'Запись',
    caption: '',
    showStaff,
    showBranding: true,
  };
}

function setup() {
  const db = {
    bookingPage: { findUnique: vi.fn(), findFirst: vi.fn() },
    bookingWidget: { findUnique: vi.fn() },
  };
  return { db, service: new ClientBookingChannelService(db as never) };
}

const base = { locationId: 'l1', bookingPageId: null, bookingWidgetId: null };

describe('ClientBookingChannelService', () => {
  it('follows the published page the guest booked through', async () => {
    const { db, service } = setup();
    db.bookingPage.findUnique.mockResolvedValue({
      ...form(BookingPalette.SAGE, false),
      slug: 'lokon',
      status: BookingChannelStatus.PUBLISHED,
    });
    expect(
      await service.resolve(
        { ...base, bookingPageId: 'p1' },
        BookingVisibility.PUBLIC,
      ),
    ).toEqual({
      bookingPageSlug: 'lokon',
      theme: resolveBookingPresetTheme(BookingPalette.SAGE),
      showStaff: false,
    });
    expect(db.bookingPage.findFirst).not.toHaveBeenCalled();
  });

  it('keeps the colors of an unpublished page and leads to the first published one', async () => {
    const { db, service } = setup();
    db.bookingPage.findUnique.mockResolvedValue({
      ...form(BookingPalette.WINE),
      slug: 'old',
      status: BookingChannelStatus.DRAFT,
    });
    db.bookingPage.findFirst.mockResolvedValue({
      ...form(BookingPalette.SKY),
      slug: 'main',
    });
    expect(
      await service.resolve(
        { ...base, bookingPageId: 'p1' },
        BookingVisibility.PUBLIC,
      ),
    ).toMatchObject({
      bookingPageSlug: 'main',
      theme: resolveBookingPresetTheme(BookingPalette.WINE),
    });
  });

  it('takes the widget colors and the page of the location for a widget booking', async () => {
    const { db, service } = setup();
    db.bookingWidget.findUnique.mockResolvedValue(
      form(BookingPalette.DUSK, false),
    );
    db.bookingPage.findFirst.mockResolvedValue({
      ...form(BookingPalette.SKY),
      slug: 'main',
    });
    expect(
      await service.resolve(
        { ...base, bookingWidgetId: 'w1' },
        BookingVisibility.PUBLIC,
      ),
    ).toEqual({
      bookingPageSlug: 'main',
      theme: resolveBookingPresetTheme(BookingPalette.DUSK),
      showStaff: false,
    });
  });

  it('a cabinet booking takes the page of the location, else the default look', async () => {
    const { db, service } = setup();
    db.bookingPage.findFirst.mockResolvedValue({
      ...form(BookingPalette.SKY),
      slug: 'main',
    });
    expect(
      await service.resolve(base, BookingVisibility.PUBLIC),
    ).toMatchObject({
      bookingPageSlug: 'main',
      theme: resolveBookingPresetTheme(BookingPalette.SKY),
    });
    db.bookingPage.findFirst.mockResolvedValue(null);
    expect(await service.resolve(base, BookingVisibility.PUBLIC)).toEqual({
      bookingPageSlug: null,
      theme: resolveBookingPresetTheme(BookingPalette.INK),
      showStaff: true,
    });
  });

  it('offers no page while the location is closed for online booking', async () => {
    const { db, service } = setup();
    db.bookingPage.findFirst.mockResolvedValue({
      ...form(BookingPalette.SKY),
      slug: 'main',
    });
    const hidden = Object.values(BookingVisibility).find(
      (value) => value !== BookingVisibility.PUBLIC,
    )!;
    expect(await service.resolve(base, hidden)).toMatchObject({
      bookingPageSlug: null,
      theme: resolveBookingPresetTheme(BookingPalette.SKY),
    });
  });
});
