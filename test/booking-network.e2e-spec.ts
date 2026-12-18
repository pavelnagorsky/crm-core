import { BusinessRole, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { authorizeTestToken } from '../src/modules/auth/testing/factories/token-payload.factory.js';
import { SaveBookingPageDto } from '../src/modules/booking-channels/dto/save-booking-page.dto.js';
import { SaveBookingWidgetDto } from '../src/modules/booking-channels/dto/save-booking-widget.dto.js';
import { BookingChannelEvent } from '../src/modules/booking-channels/enums/booking-channel-event.enum.js';
import { BookingChannelStatus } from '../src/modules/booking-channels/enums/booking-channel-status.enum.js';
import { BookingPageScope } from '../src/modules/booking-channels/enums/booking-page-scope.enum.js';
import { BookingChannelAttributionService } from '../src/modules/booking-channels/services/booking-channel-attribution.service.js';
import { BookingChannelStatsService } from '../src/modules/booking-channels/services/booking-channel-stats.service.js';
import { BookingPageLinksService } from '../src/modules/booking-channels/services/booking-page-links.service.js';
import { BookingPagesService } from '../src/modules/booking-channels/services/booking-pages.service.js';
import { BookingWidgetsService } from '../src/modules/booking-channels/services/booking-widgets.service.js';
import { PublicChannelResponseService } from '../src/modules/booking-channels/services/public-channel-response.service.js';
import { ChannelMembershipSubscriber } from '../src/modules/booking-channels/subscribers/channel-membership.subscriber.js';
import { BookingChannel } from '../src/modules/bookings/enums/booking-channel.enum.js';
import { DomainEventMessage } from '../src/modules/domain-events/interfaces/domain-event-message.interface.js';
import { expectOrderIndependent } from '../src/modules/domain-events/testing/expect-order-independent.js';
import { pickLocationBookingSlug } from '../src/modules/location/rules/location-booking-slug.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';
import {
  bootMailings,
  MailingsHarness,
} from './support/mailings-e2e.harness.js';
import { TIMEZONE } from './support/mailings-e2e.seed.js';

/**
 * A network of locations in the booking channels (docs/booking-network-tech.md, section 5) on the
 * local PostgreSQL: the real services, every write in a transaction that is rolled back, except
 * the concurrency checks, which commit rows of a brand of their own and remove it afterwards.
 */
const url = process.env.TEST_DATABASE_URL;
const MARK = `booking network e2e ${randomUUID().slice(0, 8)}`;
const actor = { name: 'Владелец', role: AuditActorRole.OWNER };
type Tx = Prisma.TransactionClient;

const form = {
  paletteId: 'INK',
  customPalette: null,
  headline: 'Запись',
  caption: '',
  showStaff: true,
  showBranding: true,
};

function pageDto(slug: string, extra: object = {}) {
  return plainToInstance(SaveBookingPageDto, {
    title: 'Сеть',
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

function widgetDto(extra: object = {}) {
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
    ...extra,
  });
}

/** An owner of these locations only. */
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

const slug = () => `e2e-net-${randomUUID().slice(0, 8)}`;

async function seedNetworkBrand(tx: Tx, names: string[]) {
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
          bookingSlug: `f${index + 1}-${randomUUID().slice(0, 6)}`,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
        },
      }),
    );
  return { brand, locations };
}

/** A service with a master who has a shift tomorrow: the location takes bookings. */
async function makeOpen(tx: Tx, locationId: string): Promise<void> {
  const service = await tx.service.create({
    data: {
      performerKind: 'PERSON',
      locationId,
      title: 'Стрижка',
      price: 40,
      durationMinutes: 60,
    },
  });
  const staff = await tx.staff.create({
    data: { kind: 'PERSON', locationId, name: 'Анна' },
  });
  await tx.staffService.create({
    data: { kind: 'PERSON', staffId: staff.id, serviceId: service.id },
  });
  const tomorrow = TimeUtils.addDaysStr(
    TimeUtils.zonedDateStr(new Date(), TIMEZONE),
    1,
  );
  await tx.staffShift.create({
    data: {
      staffId: staff.id,
      date: new Date(`${tomorrow}T00:00:00.000Z`),
      startTime: new Date('1970-01-01T08:00:00.000Z'),
      endTime: new Date('1970-01-01T20:00:00.000Z'),
    },
  });
}

describe.skipIf(!url)('Booking network on PostgreSQL', () => {
  let h: MailingsHarness;
  const pages = () => h.get(BookingPagesService);
  const widgets = () => h.get(BookingWidgetsService);
  const links = () => h.get(BookingPageLinksService);

  beforeAll(async () => {
    h = await bootMailings(url!);
  }, 300_000);

  afterAll(async () => {
    if (h) {
      for (const brand of await h.db.brand.findMany({
        where: { name: MARK },
        select: { id: true },
      }))
        await h.db.$transaction(async (tx) => {
          const ids = (
            await tx.location.findMany({
              where: { brandId: brand.id },
              select: { id: true },
            })
          ).map((row) => row.id);
          await tx.domainEvent.deleteMany({
            where: { OR: [{ brandId: brand.id }, { locationId: { in: ids } }] },
          });
          await tx.auditLog.deleteMany({ where: { brandId: brand.id } });
          await tx.bookingPage.deleteMany({
            where: { locationId: { in: ids } },
          });
          await tx.bookingWidget.deleteMany({
            where: { locationId: { in: ids } },
          });
          await tx.location.deleteMany({ where: { brandId: brand.id } });
          await tx.brand.delete({ where: { id: brand.id } });
        });
      await h.close();
    }
  }, 120_000);

  it('backfills addresses as the application picks them', async () => {
    const sql = readFileSync(
      new URL(
        '../src/database/migrations/20261215130100_booking_network/migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    const block = sql.slice(
      sql.indexOf('DO $$'),
      sql.indexOf('END $$;') + 'END $$;'.length,
    );
    const names = [
      'Филиал',
      'Филиал',
      'Филиал 2',
      'ЩУКА Ёж Ўзда',
      '  ',
      'Sitemap',
      'Очень длинное название филиала на проспекте Независимости дом сто',
    ];
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations } = await seedNetworkBrand(tx, names);
      await tx.$executeRawUnsafe(
        'ALTER TABLE "Location" ALTER COLUMN "bookingSlug" DROP NOT NULL',
      );
      await tx.$executeRaw`UPDATE "Location" SET "bookingSlug" = NULL WHERE "brandId" = ${brand.id}`;
      await tx.$executeRawUnsafe(
        block.replace(
          'FROM "Location" ORDER BY',
          `FROM "Location" WHERE "brandId" = '${brand.id}' ORDER BY`,
        ),
      );
      const rows = await tx.location.findMany({
        where: { brandId: brand.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, bookingSlug: true },
      });
      const taken = new Set<string>();
      const expected = locations.map((location) => {
        const picked = pickLocationBookingSlug(
          location.name,
          taken,
          () => 'random',
        );
        taken.add(picked);
        return picked;
      });
      expect(rows.map((row) => row.bookingSlug)).toEqual(expected);
      expect(expected.slice(0, 6)).toEqual([
        'filial',
        'filial-2',
        'filial-2-2',
        'schuka-ezh-uzda',
        'filial-3',
        'sitemap-2',
      ]);
      expect(rows[6].bookingSlug!.length).toBeLessThanOrEqual(44);
    });
  });

  it('runs every cabinet operation of a network page from a member, not the anchor', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations } = await seedNetworkBrand(tx, [
        'Центр',
        'Немига',
        'Запад',
      ]);
      const [a, b, c] = locations.map((location) => location.id);
      const owner = token(brand.id, [a, b, c]);
      const address = slug();
      const page = await pages().create(
        b,
        pageDto(address, {
          scope: BookingPageScope.NETWORK,
          locationIds: [b, a],
        }),
        owner,
        actor,
      );
      expect(page.scope).toBe(BookingPageScope.NETWORK);
      expect(page.locationId).toBe(b);
      expect(page.locations.map((member) => member.location.id)).toEqual([
        b,
        a,
      ]);

      // A second network page of the brand is refused.
      await expect(
        pages().create(
          c,
          pageDto(slug(), {
            scope: BookingPageScope.NETWORK,
            locationIds: [c, a],
          }),
          owner,
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: 'BOOKING_NETWORK_PAGE_EXISTS',
        status: 409,
      });

      // A member reads it, its network summary sees it, the anchor is not needed.
      expect((await pages().findInLocation(a, page.id)).id).toBe(page.id);
      expect((await pages().list(a)).map((item) => item.id)).toContain(page.id);
      expect(await pages().findNetwork(a)).toMatchObject({
        page: { id: page.id },
      });
      await expect(pages().findInLocation(c, page.id)).rejects.toMatchObject({
        status: 404,
      });
      expect(await pages().checkSlug(address, page.id)).toMatchObject({
        isAvailable: true,
      });

      const updated = await pages().update(
        a,
        page.id,
        pageDto(address, { locationIds: [a, c] }),
        owner,
        actor,
      );
      expect(updated.locations.map((member) => member.location.id)).toEqual([
        a,
        c,
      ]);
      // The anchor left the page: the first member is the new anchor.
      expect(updated.locationId).toBe(a);

      // No member is open: publishing is refused; one open member is enough.
      await expect(
        pages().changeStatus(
          c,
          page.id,
          BookingChannelStatus.PUBLISHED,
          owner,
          actor,
        ),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_CHANNEL_NOT_BOOKABLE' });
      await makeOpen(tx, c);
      const published = await pages().changeStatus(
        c,
        page.id,
        BookingChannelStatus.PUBLISHED,
        owner,
        actor,
      );
      expect(published.status).toBe(BookingChannelStatus.PUBLISHED);

      await pages().delete(c, page.id, owner, actor);
      expect(
        await tx.bookingPage.findUnique({ where: { id: page.id } }),
      ).toBeNull();
      expect(
        await tx.bookingPageLocation.count({ where: { pageId: page.id } }),
      ).toBe(0);
    });
  });

  it('checks permissions over the old and the new locations', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations } = await seedNetworkBrand(tx, [
        'Центр',
        'Немига',
        'Запад',
        'Восток',
      ]);
      const [a, b, c, d] = locations.map((location) => location.id);
      const page = await pages().create(
        a,
        pageDto(slug(), {
          scope: BookingPageScope.NETWORK,
          locationIds: [a, b, c],
        }),
        token(brand.id, [a, b, c]),
        actor,
      );
      // Not an owner of the new location.
      await expect(
        pages().update(
          a,
          page.id,
          pageDto(page.slug, { locationIds: [a, b, c, d] }),
          token(brand.id, [a, b, c]),
          actor,
        ),
      ).rejects.toMatchObject({ status: 403 });
      // Not an owner of a location being removed.
      await expect(
        pages().update(
          a,
          page.id,
          pageDto(page.slug, { locationIds: [a, b] }),
          token(brand.id, [a, b]),
          actor,
        ),
      ).rejects.toMatchObject({ status: 403 });
      // A deleted member does not block: it is not among the active old locations.
      await tx.location.update({
        where: { id: c },
        data: { deletedAt: new Date() },
      });
      const saved = await pages().update(
        a,
        page.id,
        pageDto(page.slug, { locationIds: [a, b] }),
        token(brand.id, [a, b]),
        actor,
      );
      expect(saved.locations.map((member) => member.location.id)).toEqual([
        a,
        b,
      ]);
      // One location is not a network.
      await expect(
        pages().update(
          a,
          page.id,
          pageDto(page.slug, { locationIds: [a] }),
          token(brand.id, [a, b]),
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: 'BOOKING_CHANNEL_LOCATIONS_INVALID',
        status: 400,
      });
    });
  });

  it('leads links to the own page, else to the network address', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations } = await seedNetworkBrand(tx, [
        'Центр',
        'Немига',
        'Запад',
        'Восток',
      ]);
      const [own, both, networkOnly, none] = locations;
      const owner = token(
        brand.id,
        locations.map((location) => location.id),
      );
      const network = await pages().create(
        own.id,
        pageDto(slug(), {
          scope: BookingPageScope.NETWORK,
          locationIds: [both.id, networkOnly.id],
        }),
        owner,
        actor,
      );
      await tx.bookingPage.update({
        where: { id: network.id },
        data: {
          status: BookingChannelStatus.PUBLISHED,
          publishedAt: new Date(),
        },
      });
      for (const location of [own, both]) {
        const page = await pages().create(
          location.id,
          pageDto(slug()),
          owner,
          actor,
        );
        await tx.bookingPage.update({
          where: { id: page.id },
          data: {
            status: BookingChannelStatus.PUBLISHED,
            publishedAt: new Date(),
          },
        });
      }
      const result = await links().pathsByLocation(
        locations.map((location) => location.id),
      );
      const ownSlugs = new Map(
        (
          await tx.bookingPage.findMany({
            where: {
              scope: BookingPageScope.LOCATION,
              locationId: { in: [own.id, both.id] },
            },
          })
        ).map((page) => [page.locationId, page.slug]),
      );
      expect(result.get(own.id)?.path).toBe(ownSlugs.get(own.id));
      expect(result.get(both.id)?.path).toBe(ownSlugs.get(both.id));
      // No shifts and no services: the link is there all the same.
      expect(result.get(networkOnly.id)).toEqual({
        pageId: network.id,
        path: `${network.slug}/${networkOnly.bookingSlug}`,
      });
      expect(result.has(none.id)).toBe(false);
      expect(await links().pathFor(network.id, networkOnly.id)).toBe(
        `${network.slug}/${networkOnly.bookingSlug}`,
      );
      expect(await links().pathFor(network.id, none.id)).toBeNull();
    });
  });

  it('serves the network root, open and closed members, and refuses a non-member', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations } = await seedNetworkBrand(tx, [
        'Центр',
        'Немига',
        'Запад',
      ]);
      const [open, closed, outside] = locations;
      await makeOpen(tx, open.id);
      const owner = token(
        brand.id,
        locations.map((location) => location.id),
      );
      const network = await pages().create(
        closed.id,
        pageDto(slug(), {
          scope: BookingPageScope.NETWORK,
          locationIds: [closed.id, open.id],
        }),
        owner,
        actor,
      );
      await pages().changeStatus(
        open.id,
        network.id,
        BookingChannelStatus.PUBLISHED,
        owner,
        actor,
      );
      const match = await pages().findPublishedBySlug(network.slug);
      const responses = h.get(PublicChannelResponseService);

      const root = await responses.page(match.page);
      expect(root.setup).toBeNull();
      expect(root.locations?.map((item) => item.location.id)).toEqual([
        open.id,
      ]);

      expect(
        (await responses.pageLocation(match, open.bookingSlug)).location.id,
      ).toBe(open.id);
      // A closed member opens its address with its own (empty) setup.
      expect(
        (await responses.pageLocation(match, closed.bookingSlug)).location.id,
      ).toBe(closed.id);
      await expect(
        responses.pageLocation(match, outside.bookingSlug),
      ).rejects.toMatchObject({ status: 404 });

      // A location page of a member links to the network.
      const own = await pages().create(open.id, pageDto(slug()), owner, actor);
      await pages().changeStatus(
        open.id,
        own.id,
        BookingChannelStatus.PUBLISHED,
        owner,
        actor,
      );
      const ownView = await responses.page(
        await pages().getPublishedBySlug(own.slug),
      );
      expect(ownView.network).toMatchObject({ slug: network.slug });
      await expect(
        responses.pageLocation(
          await pages().findPublishedBySlug(own.slug),
          open.bookingSlug,
        ),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  it('attributes a guest booking at a member and counts a location pick', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations } = await seedNetworkBrand(tx, [
        'Центр',
        'Немига',
        'Запад',
      ]);
      const [a, b, outside] = locations.map((location) => location.id);
      await makeOpen(tx, b);
      const owner = token(brand.id, [a, b, outside]);
      const network = await pages().create(
        a,
        pageDto(slug(), {
          scope: BookingPageScope.NETWORK,
          locationIds: [a, b],
        }),
        owner,
        actor,
      );
      await pages().changeStatus(
        a,
        network.id,
        BookingChannelStatus.PUBLISHED,
        owner,
        actor,
      );
      const attribution = h.get(BookingChannelAttributionService);
      expect(await attribution.resolve(b, network.id, undefined)).toEqual({
        channel: BookingChannel.PUBLIC_PAGE,
        bookingPageId: network.id,
        bookingWidgetId: null,
      });
      await expect(
        attribution.resolve(outside, network.id, undefined),
      ).rejects.toMatchObject({
        status: 404,
      });

      const stats = h.get(BookingChannelStatsService);
      await stats.recordPage(network.id, BookingChannelEvent.VIEW, undefined);
      await stats.recordPage(network.id, BookingChannelEvent.BRANCH_SELECT, b);
      await expect(
        stats.recordPage(
          network.id,
          BookingChannelEvent.BRANCH_SELECT,
          outside,
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        (await stats.forPages([network.id])).get(network.id),
      ).toMatchObject({
        views: 1,
        branchSelects: 1,
      });
    });
  });

  it('keeps the network in step with deleted and created locations in any order', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const { brand, locations } = await seedNetworkBrand(tx, [
        'Центр',
        'Немига',
        'Запад',
        'Восток',
      ]);
      const [a, gone, added, later] = locations;
      const owner = token(
        brand.id,
        locations.map((location) => location.id),
      );
      const network = await pages().create(
        gone.id,
        pageDto(slug(), {
          scope: BookingPageScope.NETWORK,
          locationIds: [gone.id, a.id],
        }),
        owner,
        actor,
      );
      const subscriber = h.get(ChannelMembershipSubscriber);
      const message = (
        type: string,
        locationId: string,
      ): DomainEventMessage<{ locationId: string }> => ({
        id: randomUUID(),
        type,
        version: 1,
        occurredAt: new Date().toISOString(),
        brandId: brand.id,
        locationId,
        actor,
        subject: null,
        data: { locationId },
      });
      const events = [
        message('location.deleted', gone.id),
        message('location.created', added.id),
        message('location.created', later.id),
        message('location.deleted', later.id),
      ];
      await expectOrderIndependent({
        events,
        arrange: async () => {
          await tx.domainEventInbox.deleteMany({
            where: { eventId: { in: events.map((event) => event.id) } },
          });
          await tx.location.updateMany({
            where: { id: { in: [gone.id, later.id] } },
            data: { deletedAt: new Date() },
          });
          await tx.bookingPageLocation.deleteMany({
            where: { pageId: network.id },
          });
          await tx.bookingPageLocation.createMany({
            data: [
              { pageId: network.id, locationId: gone.id, sortOrder: 0 },
              { pageId: network.id, locationId: a.id, sortOrder: 1 },
            ],
          });
          await tx.bookingPage.update({
            where: { id: network.id },
            data: { locationId: gone.id },
          });
        },
        deliver: (event) =>
          event.type === 'location.deleted'
            ? subscriber.onLocationDeleted(event)
            : subscriber.onLocationCreated(event),
        read: async () => {
          const page = await tx.bookingPage.findUniqueOrThrow({
            where: { id: network.id },
            include: { locations: { orderBy: { sortOrder: 'asc' } } },
          });
          return {
            anchor: page.locationId,
            members: page.locations.map((member) => member.locationId),
          };
        },
      });
      const page = await tx.bookingPage.findUniqueOrThrow({
        where: { id: network.id },
        include: { locations: true },
      });
      expect(page.locationId).toBe(a.id);
      expect(page.locations.map((member) => member.locationId).sort()).toEqual(
        [a.id, added.id].sort(),
      );
    });
  }, 120_000);

  describe('at once, with committed rows', () => {
    beforeAll(() => h.useCommitted());

    it('creates one network page of two at once', async () => {
      const { brand, locations } = await h.db.$transaction((tx) =>
        seedNetworkBrand(tx, ['Центр', 'Немига']),
      );
      const ids = locations.map((location) => location.id);
      const owner = token(brand.id, ids);
      const results = await Promise.allSettled(
        ids.map((id) =>
          pages().create(
            id,
            pageDto(slug(), {
              scope: BookingPageScope.NETWORK,
              locationIds: ids,
            }),
            owner,
            actor,
          ),
        ),
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const rejected = results.find(
        (result) => result.status === 'rejected',
      ) as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({
        errorCode: 'BOOKING_NETWORK_PAGE_EXISTS',
        status: 409,
      });
    }, 60_000);

    it('saves a widget twice at once without losing or mixing its locations', async () => {
      const { brand, locations } = await h.db.$transaction((tx) =>
        seedNetworkBrand(tx, ['Центр', 'Немига', 'Запад']),
      );
      const [a, b, c] = locations.map((location) => location.id);
      const owner = token(brand.id, [a, b, c]);
      const widget = await widgets().create(
        a,
        widgetDto({ locationIds: [a, b] }),
        owner,
        actor,
      );
      for (let round = 0; round < 5; round++) {
        await Promise.all([
          widgets().update(
            a,
            widget.id,
            widgetDto({ locationIds: [a, b] }),
            owner,
            actor,
          ),
          widgets().update(
            a,
            widget.id,
            widgetDto({ locationIds: [a, c] }),
            owner,
            actor,
          ),
        ]);
        const rows = await h.db.bookingWidgetLocation.findMany({
          where: { widgetId: widget.id },
          orderBy: { sortOrder: 'asc' },
        });
        expect([
          [a, b],
          [a, c],
        ]).toContainEqual(rows.map((row) => row.locationId));
      }
    }, 60_000);
  });
});
