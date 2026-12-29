import {
  AbonementCounterMode,
  AbonementStartMode,
  BookingStatus,
  LoyaltyAccountType,
  LoyaltyRewardType,
  MailingCampaignStatus,
  MailingSendStatus,
  MailingSkipReason,
  OrderItemType,
  Prisma,
  SmsMessageKind,
  ValidityUnit,
} from '@prisma/client';
import { inTransaction } from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../src/modules/audit/enums/audit-event.enum.js';
import { ClientActivityService } from '../src/modules/clients/services/client-activity.service.js';
import { MailingFutureBookingFilter } from '../src/modules/mailings/enums/mailing-future-booking-filter.enum.js';
import { MailingCampaignFilters } from '../src/modules/mailings/interfaces/mailing-campaign-filters.interface.js';
import { MAILING_NO_FILTERS } from '../src/modules/mailings/rules/mailing-campaign-filters.rules.js';
import { MailingAudienceService } from '../src/modules/mailings/services/mailing-audience.service.js';
import { MailingBrandService } from '../src/modules/mailings/services/mailing-brand.service.js';
import { MailingCampaignRulesService } from '../src/modules/mailings/services/mailing-campaign-rules.service.js';
import { MailingCampaignsService } from '../src/modules/mailings/services/mailing-campaigns.service.js';
import { MailingDispatchService } from '../src/modules/mailings/services/mailing-dispatch.service.js';
import {
  bootMailings,
  MailingsHarness,
} from './support/mailings-e2e.harness.js';
import {
  minskNoon,
  seedBooking,
  seedBrand,
  seedClient,
  seedLocation,
  seedService,
} from './support/mailings-e2e.seed.js';

/**
 * One-off mailings on PostgreSQL (docs/mailings-api.md, section 3.6): the preview counts what the
 * send then does, every filter reads its owner's real rows, the send goes in batches (2 clients
 * here instead of 500, through the mocked constant), an Idempotency-Key repeat sends nothing, a
 * lost SENDING mailing is resumed and a planned one is changed, cancelled or sent by the cron.
 * Every test runs in one transaction that is rolled back; the clock is frozen at 12:00 in Minsk.
 */
vi.mock(
  '../src/modules/mailings/constants/mailing.constants.js',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    MAILING_CAMPAIGN_BATCH: 2,
  }),
);

const url = process.env.TEST_DATABASE_URL;

const TODAY = '2030-03-10';
const NOW = minskNoon(TODAY);
const DAY = 86_400_000;
const TEXT = '{clientName}, {salon}: весной скидка 10%. Записаться: {link}';

const filters = (
  patch: Partial<MailingCampaignFilters> = {},
): MailingCampaignFilters => ({
  ...MAILING_NO_FILTERS,
  ...patch,
});

describe.skipIf(!url)('one-off mailings on PostgreSQL', () => {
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

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function world(tx: Prisma.TransactionClient) {
    const { brand, user } = await seedBrand(tx);
    const actor = {
      id: user.id,
      name: 'Анна Владелец',
      role: AuditActorRole.OWNER,
    };
    const main = await seedLocation(tx, brand.id, {
      name: 'Центр',
      createdAt: new Date(NOW.getTime() - 90 * DAY),
    });
    const noSms = await seedLocation(tx, brand.id, {
      name: 'Без SMS',
      sms: false,
    });
    const noPage = await seedLocation(tx, brand.id, {
      name: 'Без страницы',
      page: false,
    });
    const second = await tx.staff.create({
      data: {
        kind: 'PERSON',
        locationId: main.location.id,
        name: 'Пётр Второй',
      },
    });
    const manicure = await seedService(tx, main.location.id, 'Маникюр', 21);
    const haircut = await seedService(tx, main.location.id, 'Стрижка', null);
    const visit = async (
      clientId: string,
      day: string,
      options: {
        service?: typeof manicure;
        staffId?: string;
        location?: typeof main;
        status?: BookingStatus;
        createdAt?: Date;
      } = {},
    ) => {
      const location = options.location ?? main;
      const service =
        options.service ??
        (location === main
          ? manicure
          : await seedService(tx, location.location.id, 'Услуга', null));
      return seedBooking(tx, {
        locationId: location.location.id,
        clientId,
        serviceId: service.id,
        serviceTitle: service.title,
        staffId: options.staffId ?? location.staff.id,
        startAt: minskNoon(day),
        status: options.status,
        createdAt: options.createdAt,
      });
    };
    const c = {
      ok1: await seedClient(tx, brand.id, 'Первая', {
        birthDate: new Date('1991-05-04'),
        birthMonthDay: 504,
      }),
      ok2: await seedClient(tx, brand.id, 'Вторая'),
      ok3: await seedClient(tx, brand.id, 'Третья'),
      optedOut: await seedClient(tx, brand.id, 'Отказ', {
        mailingsOptOutAt: new Date('2030-01-01'),
      }),
      banned: await seedClient(tx, brand.id, 'Бан', {
        bannedAt: new Date('2030-01-01'),
      }),
      recent: await seedClient(tx, brand.id, 'Недавно'),
      atNoSms: await seedClient(tx, brand.id, 'БезSMS'),
      atNoPage: await seedClient(tx, brand.id, 'БезСтраницы'),
      noVisit: await seedClient(tx, brand.id, 'БезВизита'),
    };
    await visit(c.ok1.id, '2030-02-01');
    await visit(c.ok2.id, '2030-03-01', {
      service: haircut,
      staffId: second.id,
    });
    await visit(c.ok2.id, '2030-03-20', {
      service: haircut,
      status: BookingStatus.CONFIRMED,
      createdAt: new Date(NOW.getTime() - 2 * DAY),
    });
    await visit(c.ok3.id, '2029-12-01', { service: haircut });
    for (const client of [c.optedOut, c.banned, c.recent])
      await visit(client.id, '2030-02-10');
    await visit(c.atNoSms.id, '2030-02-10', { location: noSms });
    await visit(c.atNoPage.id, '2030-02-10', { location: noPage });
    await inTransaction(tx, () =>
      h.get(ClientActivityService).sync(
        Object.values(c).map((client) => client.id),
        NOW,
      ),
    );
    // A scenario message went to «Недавно» yesterday.
    const sms = await tx.smsMessage.create({
      data: {
        locationId: main.location.id,
        clientId: c.recent.id,
        phone: c.recent.phone,
        kind: SmsMessageKind.MAILING_REPEAT,
        text: 'x',
        provider: 'ROCKET_SMS',
        sender: 'Salon',
        sendAt: new Date(NOW.getTime() - DAY),
        status: 'DELIVERED',
        segments: 1,
      },
    });
    await tx.mailingSend.create({
      data: {
        brandId: brand.id,
        clientId: c.recent.id,
        scenario: 'REPEAT',
        occasionKey: 'visit',
        locationId: main.location.id,
        smsMessageId: sms.id,
        status: MailingSendStatus.QUEUED,
        sendAt: new Date(NOW.getTime() - DAY),
      },
    });
    const campaigns = h.get(MailingCampaignsService);
    const create = (
      key: string,
      patch: Partial<{
        filters: MailingCampaignFilters;
        scheduledAt: string | null;
        text: string;
      }> = {},
    ) =>
      campaigns.create(
        brand.id,
        key,
        {
          filters: filters(),
          text: TEXT,
          promotions: [],
          scheduledAt: null,
          ...patch,
        },
        actor,
        user.id,
      );
    const audienceOf = async (patch: Partial<MailingCampaignFilters>) => {
      const context = await h.get(MailingBrandService).context(brand.id);
      const entries = await h
        .get(MailingAudienceService)
        .audience(context, filters(patch), new Date());
      const name = new Map(
        Object.entries(c).map(([key, client]) => [client.id, key]),
      );
      return entries.map((entry) => name.get(entry.clientId)).sort();
    };
    return {
      brand,
      user,
      actor,
      main,
      noSms,
      noPage,
      second,
      manicure,
      haircut,
      c,
      create,
      campaigns,
      audienceOf,
      visit,
    };
  }

  it('the preview counts exactly what the send queues and skips', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const preview = await h
        .get(MailingCampaignRulesService)
        .preview(w.brand.id, filters());
      expect(preview.recipients).toBe(3);
      expect(
        Object.fromEntries(
          preview.skipped.map((item) => [item.reason, item.count]),
        ),
      ).toEqual({
        [MailingSkipReason.OPTED_OUT]: 1,
        [MailingSkipReason.BANNED]: 1,
        [MailingSkipReason.RECENTLY_MESSAGED]: 1,
        [MailingSkipReason.NO_SMS_SERVICE]: 1,
        [MailingSkipReason.NO_BOOKING_PAGE]: 1,
      });
      expect(preview.byLocation).toEqual([
        { locationId: w.main.location.id, recipients: 3 },
      ]);

      const campaign = await w.create('key-1');
      expect(campaign.status).toBe(MailingCampaignStatus.SENT);
      expect(campaign.sentAt).toBe(NOW.toISOString());
      const row = await tx.mailingCampaign.findUniqueOrThrow({
        where: { id: campaign.id },
      });
      expect({ queued: row.queued, skipped: row.skipped }).toEqual({
        queued: 3,
        skipped: 5,
      });
      const sends = await tx.mailingSend.findMany({
        where: { campaignId: campaign.id },
      });
      expect(sends).toHaveLength(8);
      const skips = Object.fromEntries(
        sends
          .filter((send) => send.status === MailingSendStatus.SKIPPED)
          .map((send) => [send.clientId, send.skipReason]),
      );
      expect(skips).toEqual({
        [w.c.optedOut.id]: MailingSkipReason.OPTED_OUT,
        [w.c.banned.id]: MailingSkipReason.BANNED,
        [w.c.recent.id]: MailingSkipReason.RECENTLY_MESSAGED,
        [w.c.atNoSms.id]: MailingSkipReason.NO_SMS_SERVICE,
        [w.c.atNoPage.id]: MailingSkipReason.NO_BOOKING_PAGE,
      });
      const queued = sends.filter(
        (send) => send.status === MailingSendStatus.QUEUED,
      );
      expect(queued.map((send) => send.clientId).sort()).toEqual(
        [w.c.ok1.id, w.c.ok2.id, w.c.ok3.id].sort(),
      );
      const sms = await tx.smsMessage.findMany({
        where: { id: { in: queued.map((send) => send.smsMessageId!) } },
      });
      expect(
        sms.every(
          (message) => message.kind === SmsMessageKind.MAILING_CAMPAIGN,
        ),
      ).toBe(true);
      const first = sms.find((message) => message.clientId === w.c.ok1.id)!;
      const firstSend = queued.find((send) => send.clientId === w.c.ok1.id)!;
      expect(first.text).toMatch(
        new RegExp(
          `^Первая, ${w.brand.name}: весной скидка 10%\\. Записаться: \\S+/r/${firstSend.linkCode}$`,
        ),
      );
      const links = await tx.mailingLink.findMany({
        where: { code: { in: queued.map((send) => send.linkCode!) } },
      });
      expect(
        links.every(
          (link) =>
            link.utmCampaign === `campaign-${campaign.id}` &&
            link.serviceId === null,
        ),
      ).toBe(true);
      expect(h.jobs).toHaveLength(3);

      const sent = await tx.domainEvent.findMany({
        where: { type: 'mailing.campaign-sent', subjectId: campaign.id },
      });
      expect(sent).toHaveLength(1);
      expect(sent[0].data).toEqual({
        campaignId: campaign.id,
        queued: 3,
        skipped: 5,
      });
      const audit = await tx.auditLog.findMany({
        where: {
          entityId: campaign.id,
          eventType: AuditEvent.MAILING_CAMPAIGN_SENT,
        },
      });
      expect(audit).toHaveLength(1);
      expect(campaign.stats).toMatchObject({ sent: 3, skipped: 5, booked: 0 });

      // The same Idempotency-Key: the first mailing, nothing sent again.
      const replay = await w.create('key-1', { text: '{clientName}, другое' });
      expect(replay.id).toBe(campaign.id);
      expect(
        await tx.mailingSend.count({
          where: { brandId: w.brand.id, campaignId: { not: null } },
        }),
      ).toBe(8);
      expect(
        await tx.mailingCampaign.count({ where: { brandId: w.brand.id } }),
      ).toBe(1);
    });
  });

  it('filters read the real visits, bookings and loyalty rows', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const all = [
        'atNoPage',
        'atNoSms',
        'banned',
        'ok1',
        'ok2',
        'ok3',
        'optedOut',
        'recent',
      ];
      expect(await w.audienceOf({})).toEqual(all);
      expect(
        await w.audienceOf({ locationIds: [w.noSms.location.id] }),
      ).toEqual(['atNoSms']);
      expect(await w.audienceOf({ staffIds: [w.second.id] })).toEqual(['ok2']);
      expect(await w.audienceOf({ serviceIds: [w.haircut.id] })).toEqual([
        'ok2',
        'ok3',
      ]);
      expect(
        await w.audienceOf({
          lastVisitFrom: '2030-02-01',
          lastVisitTo: '2030-02-01',
        }),
      ).toEqual(['ok1']);
      expect(await w.audienceOf({ lastVisitTo: '2030-01-31' })).toEqual([
        'ok3',
      ]);
      expect(await w.audienceOf({ lastVisitFrom: '2030-02-11' })).toEqual([
        'ok2',
      ]);
      expect(await w.audienceOf({ birthMonth: 5 })).toEqual(['ok1']);
      expect(
        await w.audienceOf({ futureBooking: MailingFutureBookingFilter.YES }),
      ).toEqual(['ok2']);
      expect(
        await w.audienceOf({ futureBooking: MailingFutureBookingFilter.NO }),
      ).toEqual(all.filter((key) => key !== 'ok2'));

      // Bonus levels: a client without a bonus account is on the first level.
      await tx.loyaltyBonusProgram.create({
        data: {
          brandId: w.brand.id,
          enabled: true,
          enabledAt: new Date('2029-01-01T00:00:00.000Z'),
          countPurchasesFrom: new Date('2029-01-01'),
          maxPaymentPercent: 50,
          expiryDays: 60,
          welcomeBonus: 0,
          referralBonus: 0,
        },
      });
      const [base, gold] = await Promise.all(
        [0, 1].map((sortOrder) =>
          tx.loyaltyLevel.create({
            data: {
              brandId: w.brand.id,
              sortOrder,
              name: sortOrder ? 'Золото' : 'Старт',
              threshold: sortOrder ? 1000 : 0,
              rewardType: LoyaltyRewardType.BONUS,
              servicesPercent: 5,
              productsPercent: 5,
            },
          }),
        ),
      );
      await tx.loyaltyAccount.create({
        data: {
          brandId: w.brand.id,
          type: LoyaltyAccountType.BONUS,
          clientId: w.c.ok1.id,
          balance: 100,
          currency: 'BYN',
          levelId: gold.id,
          // Burns 60 days after 20.01, on 21.03: within the next 30 days.
          lastActivityOn: new Date('2030-01-20'),
          createdAt: new Date('2029-06-01T00:00:00.000Z'),
        },
      });
      await tx.loyaltyAccount.create({
        data: {
          brandId: w.brand.id,
          type: LoyaltyAccountType.BONUS,
          clientId: w.c.ok3.id,
          balance: 100,
          currency: 'BYN',
          // Active yesterday: burns in 60 days, on 08.05 - out of the window.
          lastActivityOn: new Date('2030-03-09'),
          createdAt: new Date('2029-06-01T00:00:00.000Z'),
        },
      });
      expect(await w.audienceOf({ levelIds: [gold.id] })).toEqual(['ok1']);
      expect(await w.audienceOf({ levelIds: [base.id] })).toEqual(
        all.filter((key) => key !== 'ok1'),
      );
      expect(await w.audienceOf({ bonusesExpiring: true })).toEqual(['ok1']);

      // Abonements: one visit left, or the last day within 14 days; an expired one does not count.
      await tx.abonementTemplate.create({
        data: {
          brandId: w.brand.id,
          name: 'Пять визитов',
          price: 100,
          counterMode: AbonementCounterMode.SHARED,
          visits: 5,
          validityValue: 3,
          validityUnit: ValidityUnit.MONTH,
          startMode: AbonementStartMode.ON_SALE,
        },
      });
      let serial = 0;
      const abonement = async (
        clientId: string,
        balance: number,
        validUntil: string,
      ) => {
        const order = await tx.order.create({
          data: {
            number: Math.floor(Math.random() * 1_000_000_000) + 1,
            locationId: w.main.location.id,
            clientId,
            currency: 'BYN',
            occurredAt: new Date('2030-01-01T10:00:00.000Z'),
            createdByName: 'Анна',
            items: {
              create: {
                locationId: w.main.location.id,
                type: OrderItemType.ABONEMENT,
                title: 'Пять визитов',
                quantity: 1,
                baseUnitPrice: 100,
                listUnitPrice: 100,
                unitPrice: 100,
                lineSubtotal: 100,
                lineTotal: 100,
              },
            },
          },
          include: { items: true },
        });
        await tx.loyaltyAccount.create({
          data: {
            brandId: w.brand.id,
            type: LoyaltyAccountType.ABONEMENT,
            clientId,
            serialNumber: ++serial,
            name: 'Пять визитов',
            initialAmount: 5,
            balance,
            currency: 'BYN',
            validUntil: new Date(validUntil),
            timezone: 'Europe/Minsk',
            soldLocationId: w.main.location.id,
            orderId: order.id,
            orderItemId: order.items[0].id,
            issuedAt: new Date('2030-01-01T10:00:00.000Z'),
          },
        });
      };
      await abonement(w.c.ok1.id, 1, '2030-06-01'); // one visit left
      await abonement(w.c.ok2.id, 3, '2030-03-20'); // ends in 10 days
      await abonement(w.c.ok3.id, 3, '2030-06-01'); // neither
      await abonement(w.c.optedOut.id, 1, '2030-03-01'); // already over
      expect(await w.audienceOf({ abonementEnding: true })).toEqual([
        'ok1',
        'ok2',
      ]);

      // The preview with a filter counts the same clients the send queues.
      const preview = await h
        .get(MailingCampaignRulesService)
        .preview(
          w.brand.id,
          filters({
            abonementEnding: true,
            futureBooking: MailingFutureBookingFilter.NO,
          }),
        );
      expect(preview).toEqual({
        recipients: 1,
        skipped: [],
        byLocation: [{ locationId: w.main.location.id, recipients: 1 }],
      });
      const campaign = await w.create('key-filter', {
        filters: filters({
          abonementEnding: true,
          futureBooking: MailingFutureBookingFilter.NO,
        }),
      });
      expect(
        (
          await tx.mailingSend.findMany({ where: { campaignId: campaign.id } })
        ).map((send) => send.clientId),
      ).toEqual([w.c.ok1.id]);
    });
  });

  it('a mailing left SENDING by a lost process is resumed by the cron, each client once', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const dispatcher = h.get(MailingDispatchService);
      const original = dispatcher.dispatch.bind(dispatcher);
      let calls = 0;
      // The process dies at the first client of the third batch: two batches (4 clients) are done.
      vi.spyOn(dispatcher, 'dispatch').mockImplementation(async (input) => {
        calls += 1;
        if (calls === 5) throw new Error('process lost');
        return original(input);
      });
      await expect(w.create('key-crash')).rejects.toThrow('process lost');
      const lost = await tx.mailingCampaign.findFirstOrThrow({
        where: { brandId: w.brand.id },
      });
      expect(lost.status).toBe(MailingCampaignStatus.SENDING);
      expect(lost.queued + lost.skipped).toBe(4);
      expect(
        await tx.mailingSend.count({ where: { campaignId: lost.id } }),
      ).toBe(4);

      // Not stale yet: the cron leaves it to its sender.
      await w.campaigns.sendDue(new Date(NOW.getTime() + 60_000));
      expect(
        (await tx.mailingCampaign.findUniqueOrThrow({ where: { id: lost.id } }))
          .status,
      ).toBe(MailingCampaignStatus.SENDING);

      vi.setSystemTime(new Date(NOW.getTime() + 6 * 60_000));
      await w.campaigns.sendDue(new Date(NOW.getTime() + 6 * 60_000));
      const done = await tx.mailingCampaign.findUniqueOrThrow({
        where: { id: lost.id },
      });
      expect(done.status).toBe(MailingCampaignStatus.SENT);
      expect({ queued: done.queued, skipped: done.skipped }).toEqual({
        queued: 3,
        skipped: 5,
      });
      const sends = await tx.mailingSend.findMany({
        where: { campaignId: lost.id },
      });
      expect(new Set(sends.map((send) => send.clientId)).size).toBe(8);
      expect(sends).toHaveLength(8);
      expect(
        await tx.domainEvent.count({
          where: { type: 'mailing.campaign-sent', subjectId: lost.id },
        }),
      ).toBe(1);
    });
  });

  it('a planned mailing is changed, cancelled, or sent by the cron when its time comes', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // 15:00 in Minsk the same day.
      const at = '2030-03-10T12:00:00.000Z';
      const planned = await w.create('key-plan', { scheduledAt: at });
      expect(planned).toMatchObject({
        status: MailingCampaignStatus.SCHEDULED,
        scheduledAt: at,
        stats: null,
      });
      expect(
        await tx.mailingSend.count({ where: { campaignId: planned.id } }),
      ).toBe(0);
      expect(
        await tx.auditLog.count({
          where: {
            entityId: planned.id,
            eventType: AuditEvent.MAILING_CAMPAIGN_SCHEDULED,
          },
        }),
      ).toBe(1);

      const later = '2030-03-10T14:00:00.000Z';
      const changed = await w.campaigns.update(
        w.brand.id,
        planned.id,
        {
          filters: filters({ serviceIds: [w.haircut.id] }),
          text: TEXT,
          promotions: [],
          scheduledAt: later,
        },
        w.actor,
      );
      expect(changed).toMatchObject({
        scheduledAt: later,
        filters: expect.objectContaining({ serviceIds: [w.haircut.id] }),
      });
      expect(
        await tx.domainEvent.count({
          where: { type: 'mailing.campaign-updated', subjectId: planned.id },
        }),
      ).toBe(1);
      // Out of 9:00-21:00 in Minsk.
      await expect(
        w.campaigns.update(
          w.brand.id,
          planned.id,
          {
            filters: filters(),
            text: TEXT,
            promotions: [],
            scheduledAt: '2030-03-10T19:00:00.000Z',
          },
          w.actor,
        ),
      ).rejects.toMatchObject({
        errorCode: 'MAILING_CAMPAIGN_SCHEDULE_INVALID',
      });

      // Not yet: the cron leaves it.
      await w.campaigns.sendDue(new Date('2030-03-10T13:59:00.000Z'));
      expect((await w.campaigns.get(w.brand.id, planned.id)).status).toBe(
        MailingCampaignStatus.SCHEDULED,
      );
      vi.setSystemTime(new Date('2030-03-10T14:00:30.000Z'));
      await w.campaigns.sendDue(new Date('2030-03-10T14:00:30.000Z'));
      const sent = await w.campaigns.get(w.brand.id, planned.id);
      expect(sent.status).toBe(MailingCampaignStatus.SENT);
      expect(
        (
          await tx.mailingSend.findMany({
            where: { campaignId: planned.id, status: MailingSendStatus.QUEUED },
          })
        )
          .map((send) => send.clientId)
          .sort(),
      ).toEqual([w.c.ok2.id, w.c.ok3.id].sort());
      await expect(
        w.campaigns.cancel(w.brand.id, planned.id, w.actor),
      ).rejects.toMatchObject({
        errorCode: 'MAILING_CAMPAIGN_NOT_SCHEDULED',
      });

      // Another one is cancelled: the cron never sends it.
      vi.setSystemTime(NOW);
      const other = await w.create('key-plan-2', { scheduledAt: at });
      const cancelled = await w.campaigns.cancel(w.brand.id, other.id, w.actor);
      expect(cancelled.status).toBe(MailingCampaignStatus.CANCELLED);
      expect(
        await tx.auditLog.count({
          where: {
            entityId: other.id,
            eventType: AuditEvent.MAILING_CAMPAIGN_CANCELLED,
          },
        }),
      ).toBe(1);
      await w.campaigns.sendDue(new Date('2030-03-10T15:00:00.000Z'));
      expect(
        await tx.mailingSend.count({ where: { campaignId: other.id } }),
      ).toBe(0);
      await expect(
        w.campaigns.update(
          w.brand.id,
          other.id,
          { filters: filters(), text: TEXT, promotions: [], scheduledAt: at },
          w.actor,
        ),
      ).rejects.toMatchObject({ errorCode: 'MAILING_CAMPAIGN_NOT_SCHEDULED' });

      // The list: planned first, then the newest.
      vi.setSystemTime(NOW);
      const third = await w.create('key-plan-3', { scheduledAt: later });
      const page = await w.campaigns.page(w.brand.id, 1, 10);
      expect(page.totalItems).toBe(3);
      expect(page.items[0]).toMatchObject({
        id: third.id,
        status: MailingCampaignStatus.SCHEDULED,
      });
      expect(
        page.items
          .slice(1)
          .map((item) => item.id)
          .sort(),
      ).toEqual([other.id, planned.id].sort());
    });
  });

  it('at night the preview judges «recently messaged» by the 9:00 the messages go out at', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // 23:00 in Minsk: the SMS wait for 9:00 tomorrow. «Недавно» got a message 2 days 20 hours
      // ago: within 3 days of now, but not of tomorrow 9:00, when the new one goes out.
      const night = new Date('2030-03-10T20:00:00.000Z');
      vi.setSystemTime(night);
      const earlier = new Date(night.getTime() - (2 * 24 + 20) * 3_600_000);
      const send = await tx.mailingSend.findFirstOrThrow({
        where: { clientId: w.c.recent.id },
      });
      await tx.mailingSend.update({
        where: { id: send.id },
        data: { sendAt: earlier },
      });
      await tx.smsMessage.update({
        where: { id: send.smsMessageId! },
        data: { sendAt: earlier },
      });

      const preview = await h
        .get(MailingCampaignRulesService)
        .preview(w.brand.id, filters());
      const campaign = await w.create('key-night');
      const row = await tx.mailingCampaign.findUniqueOrThrow({
        where: { id: campaign.id },
      });
      const skipped = Object.fromEntries(
        preview.skipped.map((item) => [item.reason, item.count]),
      );
      expect({ queued: row.queued, skipped: row.skipped }).toEqual({
        queued: preview.recipients,
        skipped: preview.skipped.reduce((sum, item) => sum + item.count, 0),
      });
      expect(skipped[MailingSkipReason.RECENTLY_MESSAGED]).toBeUndefined();
      const own = await tx.mailingSend.findFirstOrThrow({
        where: { campaignId: campaign.id, clientId: w.c.recent.id },
      });
      expect(own).toMatchObject({
        status: MailingSendStatus.QUEUED,
        sendAt: new Date('2030-03-11T06:00:00.000Z'),
      });
    });
  });

  it('a send now that reaches nobody is refused', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await expect(
        w.create('key-empty', { filters: filters({ birthMonth: 12 }) }),
      ).rejects.toMatchObject({
        errorCode: 'MAILING_AUDIENCE_EMPTY',
      });
      expect(
        await tx.mailingCampaign.count({ where: { brandId: w.brand.id } }),
      ).toBe(0);
    });
  });
});
