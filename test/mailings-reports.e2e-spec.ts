import {
  BookingChannelStatus,
  BookingStatus,
  MailingCampaignStatus,
  MailingScenarioType,
  MailingSendStatus,
  MailingSkipReason,
  PriceRuleKind,
  PriceScheduleType,
  PriceValueType,
  Prisma,
  PromotionChannel,
  PromotionClientFilter,
  PromotionScenario,
  SmsMessageKind,
  SmsMessageStatus,
} from '@prisma/client';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../src/modules/audit/enums/audit-event.enum.js';
import { SmsDeliveryService } from '../src/modules/client-notifications/services/sms-delivery.service.js';
import { shortLinkCode } from '../src/modules/client-notifications/rules/sms-link.rules.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';
import { MailingSendStatusFilter } from '../src/modules/mailings/enums/mailing-send-status-filter.enum.js';
import { MailingWarningKind } from '../src/modules/mailings/enums/mailing-warning-kind.enum.js';
import { MailingLinksService } from '../src/modules/mailings/services/mailing-links.service.js';
import { MailingOverviewService } from '../src/modules/mailings/services/mailing-overview.service.js';
import { MailingScenarioPassService } from '../src/modules/mailings/services/mailing-scenario-pass.service.js';
import { MailingSendsService } from '../src/modules/mailings/services/mailing-sends.service.js';
import { MailingServiceIntervalsService } from '../src/modules/mailings/services/mailing-service-intervals.service.js';
import { MailingStatsService } from '../src/modules/mailings/services/mailing-stats.service.js';
import { bootMailings, MailingsHarness } from './support/mailings-e2e.harness.js';
import {
  minskNoon,
  seedBooking,
  seedBrand,
  seedClient,
  seedLocation,
  seedPage,
  seedService,
} from './support/mailings-e2e.seed.js';

/**
 * Reading what mailings did, on PostgreSQL (docs/mailings-api.md, sections 3.1, 3.5, 3.7, 6, 7):
 * the report and its last-touch attribution, the log statuses, the recheck of a queued SMS before
 * it goes out, the public link, the opt-out of the client card, the bulk service intervals and
 * the overview. Every test runs in one transaction that is rolled back; the clock is frozen at
 * 12:00 in Minsk.
 */
const url = process.env.TEST_DATABASE_URL;

const TODAY = '2030-03-10';
const NOW = minskNoon(TODAY);
const DAY = 86_400_000;

describe.skipIf(!url)('mailing reports on PostgreSQL', () => {
  let h: MailingsHarness;

  beforeAll(async () => {
    h = await bootMailings(url!);
  }, 300_000);

  afterAll(async () => {
    vi.useRealTimers();
    await h?.close();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => vi.useRealTimers());

  async function world(tx: Prisma.TransactionClient) {
    const { brand, user } = await seedBrand(tx);
    const actor = { id: user.id, name: 'Анна Владелец', role: AuditActorRole.OWNER };
    const main = await seedLocation(tx, brand.id, { name: 'Центр', createdAt: new Date(NOW.getTime() - 90 * DAY) });
    const manicure = await seedService(tx, main.location.id, 'Маникюр', 21);
    const booking = (
      clientId: string,
      createdAt: Date,
      patch: { status?: BookingStatus; startAt?: Date; chargedPrice?: number; customPrice?: number | null } = {},
    ) =>
      seedBooking(tx, {
        locationId: main.location.id,
        clientId,
        serviceId: manicure.id,
        serviceTitle: manicure.title,
        staffId: main.staff.id,
        startAt: patch.startAt ?? new Date(createdAt.getTime() + DAY),
        createdAt,
        status: patch.status,
        chargedPrice: patch.chargedPrice,
        customPrice: patch.customPrice,
      });
    const sms = (clientId: string, phone: string, kind: SmsMessageKind, sendAt: Date, status: SmsMessageStatus) =>
      tx.smsMessage.create({
        data: {
          locationId: main.location.id,
          clientId,
          phone,
          kind,
          text: 'x',
          provider: 'ROCKET_SMS',
          sender: 'Salon',
          sendAt,
          status,
          segments: 1,
        },
      });
    const promotion = (patch: Partial<Prisma.PriceRuleUncheckedCreateInput> = {}) =>
      tx.priceRule.create({
        data: {
          locationId: main.location.id,
          kind: PriceRuleKind.PROMOTION,
          scheduleType: PriceScheduleType.WEEKLY,
          name: 'Весна',
          publicName: 'Весна -10%',
          valueType: PriceValueType.PERCENT,
          value: 10,
          weekdaysMask: 127,
          appliesToAllServices: true,
          scenario: PromotionScenario.CUSTOM,
          channels: [PromotionChannel.ONLINE],
          ...patch,
        },
      });
    return { brand, user, actor, main, manicure, booking, sms, promotion };
  }

  it('attributes a booking once to the last send within 14 days; revenue of completed items', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const x = await seedClient(tx, w.brand.id, 'Икс');
      const y = await seedClient(tx, w.brand.id, 'Игрек');
      const t1 = new Date(NOW.getTime() - 25 * DAY);
      const t2 = new Date(NOW.getTime() - 20 * DAY);
      const repeatSms = await w.sms(x.id, x.phone, SmsMessageKind.MAILING_REPEAT, t1, SmsMessageStatus.DELIVERED);
      const repeatSend = await tx.mailingSend.create({
        data: {
          brandId: w.brand.id,
          clientId: x.id,
          scenario: MailingScenarioType.REPEAT,
          occasionKey: 'visit-1',
          locationId: w.main.location.id,
          smsMessageId: repeatSms.id,
          status: MailingSendStatus.QUEUED,
          sendAt: t1,
        },
      });
      await tx.mailingSend.create({
        data: {
          brandId: w.brand.id,
          clientId: y.id,
          scenario: MailingScenarioType.REPEAT,
          occasionKey: 'visit-2',
          locationId: w.main.location.id,
          status: MailingSendStatus.SKIPPED,
          skipReason: MailingSkipReason.HAS_FUTURE_BOOKING,
          sendAt: t1,
        },
      });
      const campaign = await tx.mailingCampaign.create({
        data: {
          brandId: w.brand.id,
          authorName: 'Анна',
          filters: {},
          text: '{clientName}, весна',
          status: MailingCampaignStatus.SENT,
          sentAt: t2,
        },
      });
      const campaignSms = await w.sms(x.id, x.phone, SmsMessageKind.MAILING_CAMPAIGN, t2, SmsMessageStatus.SENT);
      const campaignSend = await tx.mailingSend.create({
        data: {
          brandId: w.brand.id,
          clientId: x.id,
          campaignId: campaign.id,
          occasionKey: campaign.id,
          locationId: w.main.location.id,
          smsMessageId: campaignSms.id,
          status: MailingSendStatus.QUEUED,
          sendAt: t2,
        },
      });
      // The SMS of «Игрек» was dropped before sending: the row stays, the message is gone.
      const droppedSms = await w.sms(y.id, y.phone, SmsMessageKind.MAILING_CAMPAIGN, t2, SmsMessageStatus.QUEUED);
      const droppedSend = await tx.mailingSend.create({
        data: {
          brandId: w.brand.id,
          clientId: y.id,
          campaignId: campaign.id,
          occasionKey: campaign.id,
          locationId: w.main.location.id,
          smsMessageId: droppedSms.id,
          status: MailingSendStatus.QUEUED,
          sendAt: t2,
        },
      });
      await tx.smsMessage.delete({ where: { id: droppedSms.id } });
      expect((await tx.mailingSend.findUniqueOrThrow({ where: { id: droppedSend.id } })).smsMessageId).toBeNull();

      const b1 = await w.booking(x.id, new Date(t1.getTime() + 2 * DAY), {
        status: BookingStatus.COMPLETED,
        chargedPrice: 40,
        customPrice: 35,
      });
      const b2 = await w.booking(x.id, new Date(t2.getTime() + DAY), { status: BookingStatus.COMPLETED, chargedPrice: 50 });
      await w.booking(x.id, new Date(t2.getTime() + 3 * DAY), {
        status: BookingStatus.CONFIRMED,
        startAt: new Date(NOW.getTime() + 2 * DAY),
      });
      const late = await w.booking(x.id, new Date(t2.getTime() + 15 * DAY), { status: BookingStatus.COMPLETED });
      const deleted = await w.booking(x.id, new Date(t2.getTime() + 2 * DAY), { status: BookingStatus.COMPLETED });
      await tx.booking.update({ where: { id: deleted.id }, data: { deletedAt: NOW } });
      // Before any message: not attributed.
      await w.booking(x.id, new Date(t1.getTime() - DAY), { status: BookingStatus.COMPLETED });

      const stats = h.get(MailingStatsService);
      const repeat = await stats.stats(
        w.brand.id,
        { scenario: MailingScenarioType.REPEAT, sendAt: { gte: new Date(NOW.getTime() - 30 * DAY) } },
        NOW,
      );
      expect({ ...repeat, revenue: repeat.revenue.toFixed(2) }).toEqual({
        sent: 1,
        delivered: 1,
        booked: 1,
        upcoming: 0,
        revenue: '35.00',
        skipped: 1,
      });
      const ofCampaign = await stats.stats(w.brand.id, { campaignId: campaign.id }, NOW);
      expect({ ...ofCampaign, revenue: ofCampaign.revenue.toFixed(2) }).toEqual({
        sent: 1,
        delivered: 0,
        booked: 2,
        upcoming: 1,
        revenue: '50.00',
        skipped: 0,
      });

      // The log: the status of each row and its first attributed booking.
      const log = await h.get(MailingSendsService).page(w.brand.id, { page: 1, pageSize: 50 });
      const row = (id: string) => log.items.find((item) => item.id === id)!;
      expect(log.totalItems).toBe(4);
      expect(row(repeatSend.id)).toMatchObject({
        status: 'DELIVERED',
        source: { scenario: MailingScenarioType.REPEAT },
        booking: { id: b1.id, status: BookingStatus.COMPLETED },
        client: { id: x.id, name: 'Икс Тест', phone: x.phone },
        locationName: 'Центр',
      });
      expect(row(campaignSend.id)).toMatchObject({
        status: 'SENT',
        source: { campaignId: campaign.id, text: '{clientName}, весна' },
        booking: { id: b2.id },
      });
      expect(row(droppedSend.id)).toMatchObject({ status: 'CANCELLED', booking: null });
      expect(log.items.find((item) => item.status === 'SKIPPED')).toMatchObject({
        skipReason: MailingSkipReason.HAS_FUTURE_BOOKING,
      });
      expect(late.id).not.toBe(b2.id);

      const filtered = async (status: MailingSendStatusFilter) =>
        (await h.get(MailingSendsService).page(w.brand.id, { page: 1, pageSize: 50, status })).items.map((item) => item.id);
      expect(await filtered(MailingSendStatusFilter.CANCELLED)).toEqual([droppedSend.id]);
      expect(await filtered(MailingSendStatusFilter.DELIVERED)).toEqual([repeatSend.id]);
      expect(await filtered(MailingSendStatusFilter.SENT)).toEqual([campaignSend.id]);
      expect(await filtered(MailingSendStatusFilter.SKIPPED)).toHaveLength(1);
      expect(await filtered(MailingSendStatusFilter.FAILED)).toEqual([]);
      const searched = await h.get(MailingSendsService).page(w.brand.id, { page: 1, pageSize: 50, search: 'Игрек' });
      expect(searched.items.every((item) => item.client.id === y.id)).toBe(true);
      expect(searched.totalItems).toBe(2);
    });
  });

  it('a queued mailing SMS is dropped when the client opted out or booked; one-off mailings ignore bookings', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const delivery = h.get(SmsDeliveryService);
      // Nothing may leave: the delivery is muted (test/setup/local-database.guard.ts).
      expect(delivery.enabled).toBe(false);
      const w = await world(tx);
      await tx.mailingScenario.create({
        data: {
          brandId: w.brand.id,
          type: MailingScenarioType.REPEAT,
          enabled: true,
          enabledAt: new Date('2030-03-01T09:00:00.000Z'),
        },
      });
      const names = ['Отказ', 'Записалась', 'Остаётся'];
      const clients = await Promise.all(names.map((name) => seedClient(tx, w.brand.id, name)));
      for (const client of clients)
        await seedBooking(tx, {
          locationId: w.main.location.id,
          clientId: client.id,
          serviceId: w.manicure.id,
          serviceTitle: w.manicure.title,
          staffId: w.main.staff.id,
          startAt: minskNoon('2030-02-17'),
        });
      await h.get(MailingScenarioPassService).passBrand(w.brand.id, NOW);
      const [optedOut, booked, stays] = await Promise.all(
        clients.map((client) => tx.mailingSend.findFirstOrThrow({ where: { clientId: client.id } })),
      );
      expect([optedOut, booked, stays].every((send) => send.smsMessageId)).toBe(true);

      await h.get(ClientsService).setMailingsOptOut(clients[0].id, true, w.actor, w.brand.id);
      await w.booking(clients[1].id, NOW, { status: BookingStatus.CONFIRMED, startAt: new Date(NOW.getTime() + 3 * DAY) });
      for (const send of [optedOut, booked, stays])
        await delivery.process(send.smsMessageId!, { lastAttempt: false });

      expect(await tx.smsMessage.findUnique({ where: { id: optedOut.smsMessageId! } })).toBeNull();
      expect(await tx.smsMessage.findUnique({ where: { id: booked.smsMessageId! } })).toBeNull();
      expect((await tx.smsMessage.findUniqueOrThrow({ where: { id: stays.smsMessageId! } })).status).toBe(
        SmsMessageStatus.SENT,
      );
      const after = await tx.mailingSend.findMany({ where: { brandId: w.brand.id }, orderBy: { id: 'asc' } });
      expect(after.filter((send) => send.smsMessageId === null).map((send) => send.id).sort()).toEqual(
        [optedOut.id, booked.id].sort(),
      );
      const log = await h.get(MailingSendsService).page(w.brand.id, {
        page: 1,
        pageSize: 10,
        status: MailingSendStatusFilter.CANCELLED,
      });
      expect(log.items.map((item) => item.id).sort()).toEqual([optedOut.id, booked.id].sort());

      // A one-off mailing message to a client with a future booking still goes; to a banned one it does not.
      const banned = await seedClient(tx, w.brand.id, 'Бан');
      const campaignToBooked = await w.sms(clients[1].id, clients[1].phone, SmsMessageKind.MAILING_CAMPAIGN, NOW, SmsMessageStatus.QUEUED);
      const campaignToBanned = await w.sms(banned.id, banned.phone, SmsMessageKind.MAILING_CAMPAIGN, NOW, SmsMessageStatus.QUEUED);
      await tx.client.update({ where: { id: banned.id }, data: { bannedAt: NOW } });
      await delivery.process(campaignToBooked.id, { lastAttempt: false });
      await delivery.process(campaignToBanned.id, { lastAttempt: false });
      expect((await tx.smsMessage.findUniqueOrThrow({ where: { id: campaignToBooked.id } })).status).toBe(
        SmsMessageStatus.SENT,
      );
      expect(await tx.smsMessage.findUnique({ where: { id: campaignToBanned.id } })).toBeNull();
    });
  });

  it('a public link: live, expired, another published page, no page, a dead promotion', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const promo = await w.promotion({ promoCode: 'VESNA' });
      const links = h.get(MailingLinksService);
      const link = (patch: Partial<Prisma.MailingLinkUncheckedCreateInput> = {}) =>
        tx.mailingLink.create({
          data: {
            code: shortLinkCode(),
            locationId: w.main.location.id,
            bookingPageId: w.main.page!.id,
            serviceId: w.manicure.id,
            staffId: w.main.staff.id,
            priceRuleId: promo.id,
            utmCampaign: 'repeat',
            expiresAt: new Date(NOW.getTime() + 60 * DAY),
            ...patch,
          },
        });
      const utm = { source: 'klendo', medium: 'sms', campaign: 'repeat' };

      const live = await link();
      expect(await links.resolve(live.code)).toEqual({
        slug: w.main.page!.slug,
        serviceId: w.manicure.id,
        staffId: w.main.staff.id,
        promotion: { id: promo.id, code: 'VESNA' },
        utm,
      });

      const expired = await link({ expiresAt: new Date(NOW.getTime() - 1000) });
      expect(await links.resolve(expired.code)).toEqual({
        slug: w.main.page!.slug,
        serviceId: null,
        staffId: null,
        promotion: null,
        utm,
      });

      await tx.priceRule.update({ where: { id: promo.id }, data: { enabled: false } });
      expect((await links.resolve(live.code)).promotion).toBeNull();

      // The page of the link is no longer published: another published page of the location.
      const other = await seedPage(tx, w.main.location.id, BookingChannelStatus.PUBLISHED);
      await tx.bookingPage.update({ where: { id: w.main.page!.id }, data: { status: BookingChannelStatus.DRAFT } });
      expect((await links.resolve(live.code)).slug).toBe(other.slug);
      // The page was deleted: the link keeps its location.
      await tx.bookingPage.delete({ where: { id: w.main.page!.id } });
      expect((await tx.mailingLink.findUniqueOrThrow({ where: { code: live.code } })).bookingPageId).toBeNull();
      expect((await links.resolve(live.code)).slug).toBe(other.slug);

      await tx.bookingPage.update({ where: { id: other.id }, data: { status: BookingChannelStatus.DRAFT } });
      await expect(links.resolve(live.code)).rejects.toMatchObject({ errorCode: 'MAILING_LINK_NOT_FOUND' });
      await expect(links.resolve('Zz9Zz9Z')).rejects.toMatchObject({ errorCode: 'MAILING_LINK_NOT_FOUND' });
      await expect(links.resolve('../etc')).rejects.toMatchObject({ errorCode: 'MAILING_LINK_NOT_FOUND' });
    });
  });

  it('the opt-out of the client card publishes its event with audit once per change', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await seedClient(tx, w.brand.id, 'Мария');
      const clients = h.get(ClientsService);
      const events = () =>
        tx.domainEvent.findMany({
          where: { type: 'client.mailings-opt-out-changed', subjectId: client.id },
          orderBy: { occurredAt: 'asc' },
        });
      await clients.setMailingsOptOut(client.id, true, w.actor, w.brand.id);
      expect((await tx.client.findUniqueOrThrow({ where: { id: client.id } })).mailingsOptOutAt).toEqual(NOW);
      await clients.setMailingsOptOut(client.id, true, w.actor, w.brand.id);
      expect((await events()).map((event) => event.data)).toEqual([{ clientId: client.id, optedOut: true }]);
      vi.setSystemTime(new Date(NOW.getTime() + 60_000));
      await clients.setMailingsOptOut(client.id, false, w.actor, w.brand.id);
      expect((await tx.client.findUniqueOrThrow({ where: { id: client.id } })).mailingsOptOutAt).toBeNull();
      const all = await events();
      expect(all.map((event) => event.data)).toEqual([
        { clientId: client.id, optedOut: true },
        { clientId: client.id, optedOut: false },
      ]);
      expect(all.every((event) => event.brandId === w.brand.id && event.actorId === w.user.id)).toBe(true);
      const audit = await tx.auditLog.findMany({
        where: { entityId: client.id, eventType: AuditEvent.CLIENT_MAILINGS_OPT_OUT_CHANGED },
      });
      expect(audit).toHaveLength(2);
      // Another brand's client is not found through this brand.
      const { brand: stranger } = await seedBrand(tx, 'mailings e2e other');
      await expect(clients.setMailingsOptOut(client.id, true, w.actor, stranger.id)).rejects.toThrow();
    });
  });

  it('bulk service intervals publish service.updated with audit per changed service only', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const haircut = await seedService(tx, w.main.location.id, 'Стрижка', null);
      const color = await seedService(tx, w.main.location.id, 'Окрашивание', null);
      await h.get(MailingServiceIntervalsService).update(
        w.brand.id,
        {
          locationId: w.main.location.id,
          items: [
            { serviceId: w.manicure.id, repeatIntervalDays: 14 },
            { serviceId: haircut.id, repeatIntervalDays: null },
            { serviceId: color.id, repeatIntervalDays: 42 },
          ],
        },
        w.actor,
      );
      const intervals = await tx.service.findMany({
        where: { id: { in: [w.manicure.id, haircut.id, color.id] } },
        select: { id: true, repeatIntervalDays: true },
      });
      expect(Object.fromEntries(intervals.map((row) => [row.id, row.repeatIntervalDays]))).toEqual({
        [w.manicure.id]: 14,
        [haircut.id]: null,
        [color.id]: 42,
      });
      const events = await tx.domainEvent.findMany({
        where: { type: 'service.updated', locationId: w.main.location.id },
      });
      expect(events.map((event) => event.subjectId).sort()).toEqual([w.manicure.id, color.id].sort());
      expect(
        await tx.auditLog.count({
          where: { entityId: { in: [w.manicure.id, color.id, haircut.id] }, eventType: AuditEvent.SERVICE_UPDATED },
        }),
      ).toBe(2);
      const listed = await h.get(MailingServiceIntervalsService).list(w.brand.id, w.main.location.id);
      expect(listed.categories.flatMap((category) => category.services).map((service) => service.repeatIntervalDays).sort()).toEqual(
        [14, 42, null].sort(),
      );

      // A service of another location: nothing changes.
      const elsewhere = await seedLocation(tx, w.brand.id, { name: 'Другой' });
      const foreign = await seedService(tx, elsewhere.location.id, 'Чужая', null);
      await expect(
        h.get(MailingServiceIntervalsService).update(
          w.brand.id,
          { locationId: w.main.location.id, items: [{ serviceId: foreign.id, repeatIntervalDays: 7 }] },
          w.actor,
        ),
      ).rejects.toThrow();
      expect((await tx.service.findUniqueOrThrow({ where: { id: foreign.id } })).repeatIntervalDays).toBeNull();
    });
  });

  it('the overview: three scenarios, warnings with skips, the birthday promotion preselected', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const noSms = await seedLocation(tx, w.brand.id, { name: 'Без SMS', sms: false });
      const noPage = await seedLocation(tx, w.brand.id, { name: 'Без страницы', page: false });
      const birthdayPromo = await w.promotion({
        name: 'Именинникам',
        publicName: 'С днём рождения',
        scenario: PromotionScenario.BIRTHDAY,
        clientFilter: PromotionClientFilter.BIRTHDAY,
        birthdayWindowDays: 7,
      });
      const gone = await w.promotion({ name: 'Зима' });
      await tx.mailingScenario.create({
        data: {
          brandId: w.brand.id,
          type: MailingScenarioType.REPEAT,
          enabled: true,
          enabledAt: new Date('2030-03-01T09:00:00.000Z'),
          promotions: [{ locationId: w.main.location.id, priceRuleId: gone.id }],
        },
      });
      await tx.priceRule.update({ where: { id: gone.id }, data: { archivedAt: NOW } });
      const client = await seedClient(tx, w.brand.id, 'Мария', { birthDate: new Date('1990-05-01'), birthMonthDay: 501 });
      await seedClient(tx, w.brand.id, 'Ирина');
      for (const [location, reason] of [
        [noSms, MailingSkipReason.NO_SMS_SERVICE],
        [noSms, MailingSkipReason.NO_SMS_SERVICE],
        [noPage, MailingSkipReason.NO_BOOKING_PAGE],
      ] as const)
        await tx.mailingSend.create({
          data: {
            brandId: w.brand.id,
            clientId: client.id,
            scenario: MailingScenarioType.LAPSED,
            occasionKey: shortLinkCode(),
            locationId: location.location.id,
            status: MailingSendStatus.SKIPPED,
            skipReason: reason,
            sendAt: new Date(NOW.getTime() - 5 * DAY),
          },
        });

      const overview = await h.get(MailingOverviewService).overview(w.brand.id);
      expect(overview.settings).toEqual({ frequencyDays: 3, sendTime: '11:00' });
      expect(overview.scenarios.map((scenario) => scenario.type)).toEqual(['REPEAT', 'LAPSED', 'BIRTHDAY']);
      const [repeat, lapsed, birthday] = overview.scenarios;
      expect(repeat).toMatchObject({ enabled: true, enabledAt: '2030-03-01T09:00:00.000Z', text: null, days: null });
      expect(lapsed).toMatchObject({ enabled: false, enabledAt: null, days: 60, promotions: [] });
      expect(lapsed.stats).toEqual({ sent: 0, delivered: 0, booked: 0, upcoming: 0, revenue: '0.00', skipped: 3 });
      expect(birthday).toMatchObject({
        enabled: false,
        days: 3,
        promotions: [{ locationId: w.main.location.id, priceRuleId: birthdayPromo.id }],
      });
      expect(overview.locations.map((location) => [location.name, location.smsReady, location.bookingPage])).toEqual([
        ['Центр', true, true],
        ['Без SMS', false, true],
        ['Без страницы', true, false],
      ]);
      expect(overview.warnings).toEqual(
        expect.arrayContaining([
          {
            kind: MailingWarningKind.NO_SMS_SERVICE,
            locationId: noSms.location.id,
            locationName: 'Без SMS',
            scenario: null,
            promotionName: null,
            skipped30d: 2,
          },
          {
            kind: MailingWarningKind.NO_BOOKING_PAGE,
            locationId: noPage.location.id,
            locationName: 'Без страницы',
            scenario: null,
            promotionName: null,
            skipped30d: 1,
          },
          {
            kind: MailingWarningKind.PROMOTION_ENDED,
            locationId: w.main.location.id,
            locationName: 'Центр',
            scenario: MailingScenarioType.REPEAT,
            promotionName: 'Зима',
            skipped30d: 0,
          },
        ]),
      );
      expect(overview.warnings).toHaveLength(3);
      expect(overview.coverage).toEqual({
        servicesWithInterval: 1,
        servicesTotal: 1,
        clientsWithBirthDate: 1,
        clientsTotal: 2,
      });
      expect(overview.filters).toEqual({ levels: null, abonements: false });
      expect(Object.keys(overview.defaults).sort()).toEqual(['BIRTHDAY', 'CAMPAIGN', 'LAPSED', 'REPEAT']);
      expect(overview.lengthContext).toMatchObject({ salon: w.brand.name });

      // Saved once and turned on: the stored (empty) choice is shown, no preselect any more.
      await tx.mailingScenario.create({
        data: {
          brandId: w.brand.id,
          type: MailingScenarioType.BIRTHDAY,
          enabled: false,
          enabledAt: new Date('2030-03-02T09:00:00.000Z'),
          days: 3,
        },
      });
      const again = await h.get(MailingOverviewService).overview(w.brand.id);
      expect(again.scenarios[2].promotions).toEqual([]);
    });
  });
});
