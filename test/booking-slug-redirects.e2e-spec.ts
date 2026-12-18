import { BusinessRole, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { authorizeTestToken } from '../src/modules/auth/testing/factories/token-payload.factory.js';
import { SaveBookingPageDto } from '../src/modules/booking-channels/dto/save-booking-page.dto.js';
import { SaveBookingWidgetDto } from '../src/modules/booking-channels/dto/save-booking-widget.dto.js';
import { BookingChannelStatus } from '../src/modules/booking-channels/enums/booking-channel-status.enum.js';
import { BookingPageScope } from '../src/modules/booking-channels/enums/booking-page-scope.enum.js';
import { BookingPagesService } from '../src/modules/booking-channels/services/booking-pages.service.js';
import { BookingWidgetsService } from '../src/modules/booking-channels/services/booking-widgets.service.js';
import { PublicChannelResponseService } from '../src/modules/booking-channels/services/public-channel-response.service.js';
import { LocationService } from '../src/modules/location/services/location.service.js';
import { bootMailings, MailingsHarness } from './support/mailings-e2e.harness.js';
import { TIMEZONE } from './support/mailings-e2e.seed.js';

/**
 * Former booking addresses (docs/booking-network-api.md, 4.6) on the local PostgreSQL: the real
 * services, every write in a transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const MARK = `booking slug redirects e2e ${randomUUID().slice(0, 8)}`;
const actor = { name: 'Владелец', role: AuditActorRole.OWNER };
type Tx = Prisma.TransactionClient;

const form = {
  paletteId: 'INK',
  customPalette: null,
  headline: 'Запись',
  caption: '',
  showStaff: true,
  showResources: false,
  showBranding: true,
};

function pageDto(slug: string, extra: object = {}) {
  return plainToInstance(SaveBookingPageDto, {
    title: 'Страница',
    heading: null,
    slug,
    tagline: '',
    html: '',
    metaTitle: '',
    metaDescription: '',
    coverFileId: null,
    form,
    ...extra,
  });
}

function widgetDto(locationIds: string[]) {
  return plainToInstance(SaveBookingWidgetDto, {
    title: 'Виджет',
    placement: 'DIALOG',
    trigger: 'FLOATING_BUTTON',
    buttonPosition: 'BOTTOM_RIGHT',
    status: 'DRAFT',
    buttonAppearance: {
      text: 'Записаться',
      variant: 'FILLED',
      format: 'TEXT',
      radius: 'MEDIUM',
      size: 'MEDIUM',
      icon: 'CALENDAR',
      color: null,
      textColor: null,
      shadow: true,
      fullWidth: false,
      mobileIconOnly: false,
      offset: 24,
    },
    form,
    locationIds,
  });
}

function token(brandId: string, locationIds: string[]) {
  return authorizeTestToken({
    sub: 'user-1',
    role: 'USER',
    brandMemberships: [],
    locationMemberships: locationIds.map((locationId) => ({
      locationId,
      brandId,
      role: BusinessRole.OWNER,
    })),
  } as never);
}

const unique = () => randomUUID().slice(0, 8);
const slug = (name: string) => `e2e-${name}-${unique()}`;

async function seedBrand(tx: Tx, names: string[]) {
  const brand = await tx.brand.create({ data: { name: MARK } });
  const locations = [];
  for (const [index, name] of names.entries())
    locations.push(
      await tx.location.create({
        data: {
          brandId: brand.id,
          name,
          countryCode: 'BY',
          currency: 'BYN',
          timezone: TIMEZONE,
          bookingSlug: `f${index + 1}-${unique()}`,
        },
      }),
    );
  return { brand, locations, owner: token(brand.id, locations.map((location) => location.id)) };
}

async function publish(tx: Tx, pageId: string): Promise<void> {
  await tx.bookingPage.update({
    where: { id: pageId },
    data: { status: BookingChannelStatus.PUBLISHED, publishedAt: new Date() },
  });
}

describe.skipIf(!url)('Former booking addresses on PostgreSQL', () => {
  let h: MailingsHarness;
  const pages = () => h.get(BookingPagesService);
  const widgets = () => h.get(BookingWidgetsService);
  const responses = () => h.get(PublicChannelResponseService);
  const locations = () => h.get(LocationService);

  beforeAll(async () => {
    h = await bootMailings(url!);
  }, 300_000);

  afterAll(async () => {
    await h?.close();
  }, 120_000);

  const moved = (path: string) => ({
    status: 404,
    errorCode: 'BOOKING_PAGE_MOVED',
    payload: { path },
  });

  it('leads every former slug to the current one and frees a slug taken back', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { locations: [a], owner } = await seedBrand(tx, ['Центр']);
      const [first, second, third] = [slug('a'), slug('b'), slug('c')];
      const page = await pages().create(a.id, pageDto(first), owner, actor);
      await publish(tx, page.id);
      await pages().update(a.id, page.id, pageDto(second), owner, actor);
      await pages().update(a.id, page.id, pageDto(third), owner, actor);

      for (const former of [first, second]) {
        expect(await pages().findPublishedBySlug(former)).toMatchObject({
          page: { id: page.id, slug: third },
          moved: true,
        });
        await expect(pages().getPublishedBySlug(former)).rejects.toMatchObject(moved(third));
      }
      expect((await pages().getPublishedBySlug(third)).id).toBe(page.id);
      // Saving without a change of the slug writes nothing.
      await pages().update(a.id, page.id, pageDto(third, { title: 'Другая' }), owner, actor);
      expect(
        (await tx.bookingPageSlugRedirect.findMany({ where: { bookingPageId: page.id } }))
          .map((row) => row.oldSlug)
          .sort(),
      ).toEqual([first, second].sort());

      // Back to the first slug: it is live again, the others lead to it.
      await pages().update(a.id, page.id, pageDto(first), owner, actor);
      expect((await pages().getPublishedBySlug(first)).id).toBe(page.id);
      await expect(pages().getPublishedBySlug(second)).rejects.toMatchObject(moved(first));
      await expect(pages().getPublishedBySlug(third)).rejects.toMatchObject(moved(first));
      expect(await tx.bookingPageSlugRedirect.count({ where: { oldSlug: first } })).toBe(0);
    });
  });

  it('gives a former slug to the page that takes it and drops the move', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { locations: [a, b], owner } = await seedBrand(tx, ['Центр', 'Немига']);
      const [old, current] = [slug('old'), slug('new')];
      const page = await pages().create(a.id, pageDto(old), owner, actor);
      await publish(tx, page.id);
      await pages().update(a.id, page.id, pageDto(current), owner, actor);

      // A former slug is not reserved.
      expect(await pages().checkSlug(old)).toMatchObject({ isAvailable: true });
      const other = await pages().create(b.id, pageDto(old), owner, actor);
      expect(await tx.bookingPageSlugRedirect.count({ where: { oldSlug: old } })).toBe(0);
      // Not published yet: the old address is simply gone.
      await expect(pages().getPublishedBySlug(old)).rejects.toMatchObject({
        status: 404,
        errorCode: 'BOOKING_PAGE_NOT_FOUND',
      });
      await publish(tx, other.id);
      expect((await pages().getPublishedBySlug(old)).id).toBe(other.id);
    });
  });

  it('leads a former slug of an unpublished page nowhere', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { locations: [a], owner } = await seedBrand(tx, ['Центр']);
      const [old, current] = [slug('old'), slug('new')];
      const page = await pages().create(a.id, pageDto(old), owner, actor);
      await pages().update(a.id, page.id, pageDto(current), owner, actor);
      await expect(pages().findPublishedBySlug(old)).rejects.toMatchObject({
        status: 404,
        errorCode: 'BOOKING_PAGE_NOT_FOUND',
      });
    });
  });

  it('removes former addresses with the page and the location', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations: [a], owner } = await seedBrand(tx, ['Центр']);
      const page = await pages().create(a.id, pageDto(slug('old')), owner, actor);
      await pages().update(a.id, page.id, pageDto(slug('new')), owner, actor);
      expect(await tx.bookingPageSlugRedirect.count({ where: { bookingPageId: page.id } })).toBe(1);
      await pages().delete(a.id, page.id, owner, actor);
      expect(await tx.bookingPageSlugRedirect.count({ where: { bookingPageId: page.id } })).toBe(0);

      await locations().update(a.id, { bookingSlug: `moved-${unique()}` }, {}, actor);
      expect(await tx.locationBookingSlugRedirect.count({ where: { locationId: a.id } })).toBe(1);
      await tx.location.delete({ where: { id: a.id } });
      expect(await tx.locationBookingSlugRedirect.count({ where: { brandId: brand.id } })).toBe(0);
    });
  });

  it('leads a former branch address of a network page to the current one within the brand', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations: [a, b, outside], owner } = await seedBrand(tx, ['Центр', 'Немига', 'Запад']);
      const network = await pages().create(
        a.id,
        pageDto(slug('net'), { scope: BookingPageScope.NETWORK, locationIds: [a.id, b.id] }),
        owner,
        actor,
      );
      await publish(tx, network.id);
      const first = b.bookingSlug;
      const second = `nemiga-${unique()}`;
      const third = `nemiga-${unique()}`;
      await locations().update(b.id, { bookingSlug: second }, {}, actor);
      await locations().update(b.id, { bookingSlug: third }, {}, actor);

      const match = await pages().findPublishedBySlug(network.slug);
      for (const former of [first, second])
        await expect(responses().pageLocation(match, former)).rejects.toMatchObject(
          moved(`${network.slug}/${third}`),
        );
      expect((await responses().pageLocation(match, third)).location.id).toBe(b.id);

      // A former page slug and a former branch address at once: one move to the current pair.
      const netOld = network.slug;
      const netNew = slug('net');
      await pages().update(
        a.id,
        network.id,
        pageDto(netNew, { locationIds: [a.id, b.id] }),
        owner,
        actor,
      );
      const old = await pages().findPublishedBySlug(netOld);
      expect(old.moved).toBe(true);
      await expect(responses().pageLocation(old, first)).rejects.toMatchObject(
        moved(`${netNew}/${third}`),
      );
      await expect(responses().pageLocation(old, third)).rejects.toMatchObject(
        moved(`${netNew}/${third}`),
      );

      // Another brand does not see the move.
      const { brand: stranger } = await seedBrand(tx, ['Чужой']);
      expect(await locations().findIdByFormerBookingSlug(stranger.id, first)).toBeNull();
      expect(await locations().findIdByFormerBookingSlug(brand.id, first)).toBe(b.id);

      // A location outside the page: its former address is not the page's.
      const outsideOld = outside.bookingSlug;
      await locations().update(outside.id, { bookingSlug: `zapad-${unique()}` }, {}, actor);
      const current = await pages().findPublishedBySlug(netNew);
      await expect(responses().pageLocation(current, outsideOld)).rejects.toMatchObject({
        status: 404,
        errorCode: 'BOOKING_PAGE_NOT_FOUND',
      });

      // Another location takes the former address: it wins, the move is dropped.
      await locations().update(a.id, { bookingSlug: first }, {}, actor);
      expect(await locations().findIdByFormerBookingSlug(brand.id, first)).toBeNull();
      const taken = await pages().findPublishedBySlug(netNew);
      expect((await responses().pageLocation(taken, first)).location.id).toBe(a.id);

      // Back to a former address: it is live again.
      await locations().update(b.id, { bookingSlug: second }, {}, actor);
      expect(await locations().findIdByFormerBookingSlug(brand.id, second)).toBeNull();
      expect(await locations().findIdByFormerBookingSlug(brand.id, third)).toBe(b.id);
      const back = await pages().findPublishedBySlug(netNew);
      expect((await responses().pageLocation(back, second)).location.id).toBe(b.id);
    });
  });

  it('serves a widget at a former branch address as at the current one', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { locations: [a, b], owner } = await seedBrand(tx, ['Центр', 'Немига']);
      const widget = await widgets().create(a.id, widgetDto([a.id, b.id]), owner, actor);
      await tx.bookingWidget.update({
        where: { id: widget.id },
        data: { status: BookingChannelStatus.PUBLISHED, publishedAt: new Date() },
      });
      const old = b.bookingSlug;
      await locations().update(b.id, { bookingSlug: `nemiga-${unique()}` }, {}, actor);
      const published = await widgets().getPublished(widget.id);
      expect((await responses().widgetLocation(published, old)).location.id).toBe(b.id);
      await expect(responses().widgetLocation(published, `none-${unique()}`)).rejects.toMatchObject({
        status: 404,
        errorCode: 'BOOKING_WIDGET_NOT_FOUND',
      });
    });
  });

  it('keeps former slugs out of the sitemap', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { locations: [a], owner } = await seedBrand(tx, ['Центр']);
      const [old, current] = [slug('old'), slug('new')];
      const page = await pages().create(a.id, pageDto(old), owner, actor);
      await tx.location.update({ where: { id: a.id }, data: { bookingVisibility: 'PUBLIC' } });
      await publish(tx, page.id);
      await pages().update(a.id, page.id, pageDto(current), owner, actor);
      const { items } = await pages().listPublished(1, 100_000);
      const slugs = items.map((item) => item.slug);
      expect(slugs).toContain(current);
      expect(slugs).not.toContain(old);
    });
  });
});
