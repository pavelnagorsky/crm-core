import { BookingPalette, BookingVisibility } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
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
    bookingPage: { findUnique: vi.fn() },
    bookingWidget: { findUnique: vi.fn() },
  };
  const links = {
    pathFor: vi.fn().mockResolvedValue(null),
    pathsByLocation: vi.fn().mockResolvedValue(new Map()),
  };
  return {
    db,
    links,
    service: new ClientBookingChannelService(testDb(db), links as never),
  };
}

const base = { locationId: 'l1', bookingPageId: null, bookingWidgetId: null };
const MAIN = new Map([['l1', { pageId: 'main-id', path: 'main' }]]);

describe('ClientBookingChannelService', () => {
  it('follows the published page the guest booked through', async () => {
    const { db, links, service } = setup();
    db.bookingPage.findUnique.mockResolvedValue(form(BookingPalette.SAGE, false));
    links.pathFor.mockResolvedValue('lokon');
    expect(
      await service.resolve({ ...base, bookingPageId: 'p1' }, BookingVisibility.PUBLIC),
    ).toEqual({
      bookingPagePath: 'lokon',
      theme: resolveBookingPresetTheme(BookingPalette.SAGE),
      showStaff: false,
      showResources: false,
    });
    expect(links.pathFor).toHaveBeenCalledWith('p1', 'l1');
    expect(links.pathsByLocation).not.toHaveBeenCalled();
  });

  it('leads to the location address in the network page it was booked through', async () => {
    const { db, links, service } = setup();
    db.bookingPage.findUnique.mockResolvedValue(form(BookingPalette.SAGE));
    links.pathFor.mockResolvedValue('set/centr');
    expect(
      await service.resolve({ ...base, bookingPageId: 'p1' }, BookingVisibility.PUBLIC),
    ).toMatchObject({ bookingPagePath: 'set/centr' });
  });

  it('keeps the colors of an unpublished page and leads to the link of the location', async () => {
    const { db, links, service } = setup();
    db.bookingPage.findUnique.mockResolvedValue(form(BookingPalette.WINE));
    links.pathsByLocation.mockResolvedValue(MAIN);
    expect(
      await service.resolve({ ...base, bookingPageId: 'p1' }, BookingVisibility.PUBLIC),
    ).toMatchObject({
      bookingPagePath: 'main',
      theme: resolveBookingPresetTheme(BookingPalette.WINE),
    });
    expect(db.bookingPage.findUnique).toHaveBeenCalledTimes(1);
  });

  it('takes the widget colors and the link of the location for a widget booking', async () => {
    const { db, links, service } = setup();
    db.bookingWidget.findUnique.mockResolvedValue(form(BookingPalette.DUSK, false));
    links.pathsByLocation.mockResolvedValue(MAIN);
    expect(
      await service.resolve({ ...base, bookingWidgetId: 'w1' }, BookingVisibility.PUBLIC),
    ).toEqual({
      bookingPagePath: 'main',
      theme: resolveBookingPresetTheme(BookingPalette.DUSK),
      showStaff: false,
      showResources: false,
    });
  });

  it('a cabinet booking takes the page of the location link, else the default look', async () => {
    const { db, links, service } = setup();
    links.pathsByLocation.mockResolvedValue(MAIN);
    db.bookingPage.findUnique.mockResolvedValue(form(BookingPalette.SKY));
    expect(await service.resolve(base, BookingVisibility.PUBLIC)).toMatchObject({
      bookingPagePath: 'main',
      theme: resolveBookingPresetTheme(BookingPalette.SKY),
    });
    expect(db.bookingPage.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'main-id' } }),
    );
    links.pathsByLocation.mockResolvedValue(new Map());
    expect(await service.resolve(base, BookingVisibility.PUBLIC)).toEqual({
      bookingPagePath: null,
      theme: resolveBookingPresetTheme(BookingPalette.INK),
      showStaff: true,
      showResources: false,
    });
  });

  it('offers no page while the location is closed for online booking', async () => {
    const { db, links, service } = setup();
    links.pathsByLocation.mockResolvedValue(MAIN);
    db.bookingPage.findUnique.mockResolvedValue(form(BookingPalette.SKY));
    const hidden = Object.values(BookingVisibility).find(
      (value) => value !== BookingVisibility.PUBLIC,
    )!;
    expect(await service.resolve(base, hidden)).toMatchObject({
      bookingPagePath: null,
      theme: resolveBookingPresetTheme(BookingPalette.SKY),
    });
  });
});
