import {
  BookingStatus,
  MailingScenarioType,
  MailingSendStatus,
  MailingSkipReason,
  Prisma,
  SmsMessageKind,
} from '@prisma/client';
import { inTransaction } from '../src/shared/database/transactions/testing/test-database.js';
import { ClientActivityService } from '../src/modules/clients/services/client-activity.service.js';
import { MailingScenarioPassService } from '../src/modules/mailings/services/mailing-scenario-pass.service.js';
import { bootMailings, MailingsHarness } from './support/mailings-e2e.harness.js';
import {
  minskNoon,
  seedBooking,
  seedBrand,
  seedClient,
  seedLocation,
  seedService,
} from './support/mailings-e2e.seed.js';

/**
 * The daily scenario pass on PostgreSQL (docs/mailings-api.md, section 5): occasions found by the
 * real SQL of visits and clients, one send with its link and SMS per occasion, skips with their
 * reasons, the catch-up window, the day the scenario was turned on and the stored pass. Every test
 * runs in one transaction that is rolled back; the clock is frozen at 12:00 in Minsk.
 */
const url = process.env.TEST_DATABASE_URL;

const TODAY = '2030-03-10';
const NOW = minskNoon(TODAY);
const DAY = 86_400_000;

describe.skipIf(!url)('mailing scenarios on PostgreSQL', () => {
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

  /** A brand with a ready location, a 21-day service and one without an interval. */
  async function world(tx: Prisma.TransactionClient) {
    const { brand } = await seedBrand(tx);
    const main = await seedLocation(tx, brand.id, { name: 'Центр', createdAt: new Date(NOW.getTime() - 90 * DAY) });
    const manicure = await seedService(tx, main.location.id, 'Маникюр', 21);
    const haircut = await seedService(tx, main.location.id, 'Стрижка', null);
    const visit = (
      clientId: string,
      day: string,
      service = manicure,
      location = main,
      status: BookingStatus = BookingStatus.COMPLETED,
    ) =>
      seedBooking(tx, {
        locationId: location.location.id,
        clientId,
        serviceId: service.id,
        serviceTitle: service.title,
        staffId: location.staff.id,
        startAt: minskNoon(day),
        status,
      });
    const scenario = (
      type: MailingScenarioType,
      data: Partial<Prisma.MailingScenarioUncheckedCreateInput> = {},
    ) =>
      tx.mailingScenario.create({
        data: {
          brandId: brand.id,
          type,
          enabled: true,
          enabledAt: new Date('2030-03-01T09:00:00.000Z'),
          days: type === MailingScenarioType.LAPSED ? 60 : type === MailingScenarioType.BIRTHDAY ? 3 : null,
          ...data,
        },
      });
    const sync = (clientIds: string[]) =>
      inTransaction(tx, () =>
        h.get(ClientActivityService).sync(clientIds, NOW),
      );
    const pass = (now = NOW) => h.get(MailingScenarioPassService).passBrand(brand.id, now);
    const sends = (clientId: string) =>
      tx.mailingSend.findMany({ where: { clientId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return { brand, main, manicure, haircut, visit, scenario, sync, pass, sends };
  }

  it('REPEAT, LAPSED and BIRTHDAY each queue a send, a link and an SMS on their day', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await w.scenario(MailingScenarioType.REPEAT);
      await w.scenario(MailingScenarioType.LAPSED);
      await w.scenario(MailingScenarioType.BIRTHDAY);
      const repeat = await seedClient(tx, w.brand.id, 'Мария');
      const repeatVisit = await w.visit(repeat.id, '2030-02-17'); // + 21 = today
      const lapsed = await seedClient(tx, w.brand.id, 'Ирина');
      const lapsedVisit = await w.visit(lapsed.id, '2030-01-09', w.haircut); // + 0 + 60 = today
      const birthday = await seedClient(tx, w.brand.id, 'Елена', {
        birthDate: new Date('1990-03-13'),
        birthMonthDay: 313, // 3 days ahead
      });
      await w.visit(birthday.id, '2030-03-01', w.haircut);
      const quiet = await seedClient(tx, w.brand.id, 'Ольга');
      await w.visit(quiet.id, '2030-02-20'); // due on 13.03
      await w.sync([repeat.id, lapsed.id, birthday.id, quiet.id]);

      await w.pass();

      const [repeatSend] = await w.sends(repeat.id);
      expect(repeatSend).toMatchObject({
        scenario: MailingScenarioType.REPEAT,
        occasionKey: repeatVisit.id,
        status: MailingSendStatus.QUEUED,
        locationId: w.main.location.id,
        serviceId: w.manicure.id,
        sendAt: NOW,
      });
      const repeatSms = await tx.smsMessage.findUniqueOrThrow({ where: { id: repeatSend.smsMessageId! } });
      expect(repeatSms).toMatchObject({
        kind: SmsMessageKind.MAILING_REPEAT,
        clientId: repeat.id,
        locationId: w.main.location.id,
        phone: repeat.phone,
        bookingId: null,
      });
      expect(repeatSms.text).toBe(`Мария, пора повторить «Маникюр». Записаться: ${repeatSms.text.match(/\S+\/r\/\w{7}$/)![0]}`);
      expect(repeatSms.text).toContain(`/r/${repeatSend.linkCode}`);
      const repeatLink = await tx.mailingLink.findUniqueOrThrow({ where: { code: repeatSend.linkCode! } });
      expect(repeatLink).toMatchObject({
        locationId: w.main.location.id,
        bookingPageId: w.main.page!.id,
        serviceId: w.manicure.id,
        staffId: w.main.staff.id,
        priceRuleId: null,
        utmCampaign: 'repeat',
        expiresAt: new Date(NOW.getTime() + 60 * DAY),
      });

      const [lapsedSend] = await w.sends(lapsed.id);
      expect(lapsedSend).toMatchObject({
        scenario: MailingScenarioType.LAPSED,
        occasionKey: lapsedVisit.id,
        status: MailingSendStatus.QUEUED,
      });
      const lapsedSms = await tx.smsMessage.findUniqueOrThrow({ where: { id: lapsedSend.smsMessageId! } });
      expect(lapsedSms.kind).toBe(SmsMessageKind.MAILING_LAPSED);
      expect(lapsedSms.text).toMatch(new RegExp(`^Ирина, давно вас не видели\\. Будем рады снова: \\S+/r/${lapsedSend.linkCode}$`));
      expect(await tx.mailingLink.findUniqueOrThrow({ where: { code: lapsedSend.linkCode! } })).toMatchObject({
        serviceId: null,
        staffId: null,
        utmCampaign: 'lapsed',
      });

      const [birthdaySend] = await w.sends(birthday.id);
      expect(birthdaySend).toMatchObject({
        scenario: MailingScenarioType.BIRTHDAY,
        occasionKey: '2030',
        status: MailingSendStatus.QUEUED,
      });
      const birthdaySms = await tx.smsMessage.findUniqueOrThrow({ where: { id: birthdaySend.smsMessageId! } });
      expect(birthdaySms.kind).toBe(SmsMessageKind.MAILING_BIRTHDAY);
      expect(birthdaySms.text).toContain(`Елена, ${w.brand.name} поздравляет с днём рождения!`);

      expect(await w.sends(quiet.id)).toEqual([]);
      // One queue job per SMS, at the send moment.
      const smsIds = [repeatSend, lapsedSend, birthdaySend].map((send) => send.smsMessageId);
      expect(h.jobs.map((job) => job.messageId).sort()).toEqual([...smsIds].sort());
      expect(h.jobs.every((job) => job.sendAt.getTime() === NOW.getTime())).toBe(true);

      const passRow = await tx.mailingPass.findUniqueOrThrow({
        where: { locationId_day: { locationId: w.main.location.id, day: TODAY } },
      });
      expect(passRow).toMatchObject({ queued: 3, skipped: 0 });
      const done = await tx.domainEvent.findMany({
        where: { type: 'mailing.scenario-pass-done', locationId: w.main.location.id },
      });
      expect(done).toHaveLength(1);
      expect(done[0].data).toEqual({ locationId: w.main.location.id, date: TODAY, queued: 3, skipped: 0 });
    });
  });

  it('catches up to 3 days back, not before the day the scenario was turned on', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const scenario = await w.scenario(MailingScenarioType.REPEAT);
      const clients = await Promise.all(
        ['2030-02-17', '2030-02-15', '2030-02-14', '2030-02-13'].map(async (day, index) => {
          const client = await seedClient(tx, w.brand.id, `Клиент${index}`);
          await w.visit(client.id, day);
          return client;
        }),
      );
      // Due on 10.03 (today), 08.03 (2 back), 07.03 (3 back), 06.03 (4 back).
      await w.pass();
      const sent = await Promise.all(clients.map((client) => w.sends(client.id)));
      expect(sent.map((rows) => rows.length)).toEqual([1, 1, 1, 0]);

      // Turned on yesterday: the occasions of the days before do not fire.
      await tx.mailingSend.deleteMany({ where: { brandId: w.brand.id } });
      await tx.mailingPass.deleteMany({ where: { locationId: w.main.location.id } });
      await tx.mailingScenario.update({
        where: { id: scenario.id },
        data: { enabledAt: new Date('2030-03-09T05:00:00.000Z') },
      });
      await w.pass();
      const again = await Promise.all(clients.map((client) => w.sends(client.id)));
      expect(again.map((rows) => rows.length)).toEqual([1, 0, 0, 0]);

      // Turned on after the pass day: nothing at all.
      await tx.mailingSend.deleteMany({ where: { brandId: w.brand.id } });
      await tx.mailingPass.deleteMany({ where: { locationId: w.main.location.id } });
      await tx.mailingScenario.update({
        where: { id: scenario.id },
        data: { enabledAt: new Date('2030-03-11T05:00:00.000Z') },
      });
      await w.pass();
      expect(await tx.mailingSend.count({ where: { brandId: w.brand.id } })).toBe(0);
    });
  });

  it('a stored pass and a handled occasion keep one send per occasion', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await w.scenario(MailingScenarioType.REPEAT);
      const client = await seedClient(tx, w.brand.id, 'Мария');
      await w.visit(client.id, '2030-02-17');
      await w.pass();
      expect(await w.sends(client.id)).toHaveLength(1);

      // The same day again: the pass is stored, nothing is looked at.
      await w.pass(new Date(NOW.getTime() + 15 * 60_000));
      expect(await w.sends(client.id)).toHaveLength(1);

      // The next day sees yesterday's occasion again in its window: handled, left alone.
      vi.setSystemTime(new Date(NOW.getTime() + DAY));
      await w.pass(new Date(NOW.getTime() + DAY));
      expect(await w.sends(client.id)).toHaveLength(1);
      expect(await tx.mailingPass.count({ where: { locationId: w.main.location.id } })).toBe(2);
      expect(
        await tx.mailingPass.findMany({ where: { locationId: w.main.location.id }, select: { day: true }, orderBy: { day: 'asc' } }),
      ).toEqual([{ day: TODAY }, { day: '2030-03-11' }]);
      expect(await tx.smsMessage.count({ where: { clientId: client.id } })).toBe(1);
    });
  });

  it('skips with the reason: opted out, banned, future booking, recently messaged', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await w.scenario(MailingScenarioType.REPEAT);
      const optedOut = await seedClient(tx, w.brand.id, 'Отказ', { mailingsOptOutAt: new Date('2030-01-01') });
      const banned = await seedClient(tx, w.brand.id, 'Бан', { bannedAt: new Date('2030-01-01') });
      const booked = await seedClient(tx, w.brand.id, 'Записан');
      const recent = await seedClient(tx, w.brand.id, 'Недавно');
      const past = await seedClient(tx, w.brand.id, 'Давно');
      for (const client of [optedOut, banned, booked, recent, past]) await w.visit(client.id, '2030-02-17');
      await w.visit(booked.id, '2030-03-20', w.haircut, w.main, BookingStatus.CONFIRMED);
      // A one-off mailing went to «Недавно» yesterday and to «Давно» exactly 3 days ago.
      const campaign = await tx.mailingCampaign.create({
        data: { brandId: w.brand.id, authorName: 'Анна', filters: {}, text: 'x', status: 'SENT' },
      });
      for (const [client, at] of [
        [recent, new Date(NOW.getTime() - DAY)],
        [past, new Date(NOW.getTime() - 3 * DAY)],
      ] as const) {
        const sms = await tx.smsMessage.create({
          data: {
            locationId: w.main.location.id,
            clientId: client.id,
            phone: client.phone,
            kind: SmsMessageKind.MAILING_CAMPAIGN,
            text: 'x',
            provider: 'ROCKET_SMS',
            sender: 'Salon',
            sendAt: at,
            status: 'DELIVERED',
            segments: 1,
          },
        });
        await tx.mailingSend.create({
          data: {
            brandId: w.brand.id,
            clientId: client.id,
            campaignId: campaign.id,
            occasionKey: campaign.id,
            locationId: w.main.location.id,
            smsMessageId: sms.id,
            status: MailingSendStatus.QUEUED,
            sendAt: at,
          },
        });
      }

      await w.pass();

      const reasonOf = async (clientId: string) =>
        (await tx.mailingSend.findFirst({ where: { clientId, scenario: MailingScenarioType.REPEAT } }))?.skipReason;
      expect(await reasonOf(optedOut.id)).toBe(MailingSkipReason.OPTED_OUT);
      expect(await reasonOf(banned.id)).toBe(MailingSkipReason.BANNED);
      expect(await reasonOf(booked.id)).toBe(MailingSkipReason.HAS_FUTURE_BOOKING);
      expect(await reasonOf(recent.id)).toBe(MailingSkipReason.RECENTLY_MESSAGED);
      expect(await reasonOf(past.id)).toBeNull();
      const skipped = await tx.mailingSend.findMany({
        where: { brandId: w.brand.id, status: MailingSendStatus.SKIPPED },
      });
      expect(skipped).toHaveLength(4);
      expect(skipped.every((row) => row.smsMessageId === null && row.linkCode === null)).toBe(true);
      expect(await tx.mailingLink.count({ where: { locationId: w.main.location.id } })).toBe(1);
      expect(
        await tx.mailingPass.findUniqueOrThrow({
          where: { locationId_day: { locationId: w.main.location.id, day: TODAY } },
        }),
      ).toMatchObject({ queued: 1, skipped: 4 });
    });
  });

  it('one client in two scenarios on one day: the first goes, the next is «recently messaged»', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await w.scenario(MailingScenarioType.REPEAT);
      await w.scenario(MailingScenarioType.BIRTHDAY);
      const client = await seedClient(tx, w.brand.id, 'Мария', { birthDate: new Date('1990-03-13'), birthMonthDay: 313 });
      await w.visit(client.id, '2030-02-17');
      await w.sync([client.id]);
      await w.pass();
      // Both rows come from one transaction snapshot of `now()`: sort by scenario, not by time.
      const rows = (await w.sends(client.id)).sort((a, b) => a.scenario!.localeCompare(b.scenario!));
      expect(rows.map((row) => [row.scenario, row.status, row.skipReason])).toEqual([
        [MailingScenarioType.BIRTHDAY, MailingSendStatus.QUEUED, null],
        [MailingScenarioType.REPEAT, MailingSendStatus.SKIPPED, MailingSkipReason.RECENTLY_MESSAGED],
      ]);
    });
  });

  it('locations without SMS or a published page skip; a filtered location makes no occasions', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const noSms = await seedLocation(tx, w.brand.id, { name: 'Без SMS', sms: false });
      const noPage = await seedLocation(tx, w.brand.id, { name: 'Без страницы', page: false });
      const filtered = await seedLocation(tx, w.brand.id, { name: 'Не в фильтре' });
      await w.scenario(MailingScenarioType.REPEAT, {
        locationIds: [w.main.location.id, noSms.location.id, noPage.location.id],
      });
      const byLocation = new Map<string, string>();
      for (const location of [w.main, noSms, noPage, filtered]) {
        const service = await seedService(tx, location.location.id, 'Маникюр', 21);
        const client = await seedClient(tx, w.brand.id, location.location.name);
        await w.visit(client.id, '2030-02-17', service, location);
        byLocation.set(location.location.id, client.id);
      }
      await w.pass();
      const outcome = async (locationId: string) =>
        (await w.sends(byLocation.get(locationId)!)).map((row) => [row.status, row.skipReason, row.locationId]);
      expect(await outcome(w.main.location.id)).toEqual([[MailingSendStatus.QUEUED, null, w.main.location.id]]);
      expect(await outcome(noSms.location.id)).toEqual([
        [MailingSendStatus.SKIPPED, MailingSkipReason.NO_SMS_SERVICE, noSms.location.id],
      ]);
      expect(await outcome(noPage.location.id)).toEqual([
        [MailingSendStatus.SKIPPED, MailingSkipReason.NO_BOOKING_PAGE, noPage.location.id],
      ]);
      expect(await outcome(filtered.location.id)).toEqual([]);
      // Every location of the brand stores its pass, the filtered one too.
      expect(await tx.mailingPass.count({ where: { day: TODAY, location: { brandId: w.brand.id } } })).toBe(4);
    });
  });

  it('REPEAT is not sent when the client has been on the service since; LAPSED waits for the last visit', async () => {
    await h.inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await w.scenario(MailingScenarioType.REPEAT);
      await w.scenario(MailingScenarioType.LAPSED);
      const again = await seedClient(tx, w.brand.id, 'Снова');
      await w.visit(again.id, '2030-02-17');
      await w.visit(again.id, '2030-03-05');
      const back = await seedClient(tx, w.brand.id, 'Вернулась');
      await w.visit(back.id, '2030-01-09', w.haircut);
      await w.visit(back.id, '2030-03-01', w.haircut);
      await w.pass();
      expect(await w.sends(again.id)).toEqual([]);
      expect(await w.sends(back.id)).toEqual([]);
    });
  });
});
