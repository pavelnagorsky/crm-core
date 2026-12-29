import { MailingCampaignStatus, MailingScenarioType, MailingSendStatus } from '@prisma/client';
import { inTransaction } from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { ClientActivityService } from '../src/modules/clients/services/client-activity.service.js';
import { MAILING_NO_FILTERS } from '../src/modules/mailings/rules/mailing-campaign-filters.rules.js';
import { MailingCampaignsService } from '../src/modules/mailings/services/mailing-campaigns.service.js';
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
 * Two runs at once on PostgreSQL, with committed rows (a rolled-back test transaction cannot hold
 * two connections): two scenario passes of one location and two sends of one Idempotency-Key
 * each give one send per occasion. The spec owns one throwaway brand (its name is unique per run)
 * and removes everything it wrote in afterAll, its domain events and audit included. The SMS
 * queue is recorded, not written, so no pg-boss job exists.
 */
const url = process.env.TEST_DATABASE_URL;

const MARK = `mailings e2e concurrency ${Math.random().toString(36).slice(2, 8)}`;
const TODAY = '2030-03-10';
const NOW = minskNoon(TODAY);
const CLIENTS = 12;

describe.skipIf(!url)('mailings run twice at once on PostgreSQL', () => {
  let h: MailingsHarness;
  let brandId: string;
  let userId: string;
  let locationId: string;
  const clientIds: string[] = [];

  beforeAll(async () => {
    h = await bootMailings(url!);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    h.useCommitted();
    await h.db.$transaction(
      async (tx) => {
        const { brand, user } = await seedBrand(tx, MARK);
        brandId = brand.id;
        userId = user.id;
        const main = await seedLocation(tx, brand.id, { name: 'Центр' });
        locationId = main.location.id;
        const manicure = await seedService(tx, main.location.id, 'Маникюр', 21);
        for (let index = 0; index < CLIENTS; index++) {
          const client = await seedClient(tx, brand.id, `Клиент${index}`);
          clientIds.push(client.id);
          await seedBooking(tx, {
            locationId: main.location.id,
            clientId: client.id,
            serviceId: manicure.id,
            serviceTitle: manicure.title,
            staffId: main.staff.id,
            startAt: minskNoon('2030-02-17'),
          });
        }
        await tx.mailingScenario.create({
          data: {
            brandId: brand.id,
            type: MailingScenarioType.REPEAT,
            enabled: true,
            enabledAt: new Date('2030-03-01T09:00:00.000Z'),
          },
        });
        await inTransaction(tx, () =>
          h.get(ClientActivityService).sync(clientIds, NOW),
        );
      },
      { timeout: 60_000 },
    );
  }, 300_000);

  afterAll(async () => {
    vi.useRealTimers();
    if (h) {
      for (const brand of await h.db.brand.findMany({ where: { name: MARK }, select: { id: true } }))
        await cleanup(brand.id);
      await h.db.user.deleteMany({ where: { id: userId } });
      await h.close();
    }
  }, 120_000);

  async function cleanup(id: string): Promise<void> {
    await h.db.$transaction(
      async (tx) => {
        const locations = (await tx.location.findMany({ where: { brandId: id }, select: { id: true } })).map(
          (row) => row.id,
        );
        await tx.domainEvent.deleteMany({ where: { OR: [{ brandId: id }, { locationId: { in: locations } }] } });
        await tx.auditLog.deleteMany({ where: { brandId: id } });
        await tx.mailingSend.deleteMany({ where: { brandId: id } });
        await tx.mailingCampaign.deleteMany({ where: { brandId: id } });
        await tx.mailingScenario.deleteMany({ where: { brandId: id } });
        await tx.mailingLink.deleteMany({ where: { locationId: { in: locations } } });
        await tx.mailingPass.deleteMany({ where: { locationId: { in: locations } } });
        await tx.smsMessage.deleteMany({ where: { locationId: { in: locations } } });
        await tx.booking.deleteMany({ where: { locationId: { in: locations } } });
        await tx.clientActivity.deleteMany({ where: { brandId: id } });
        await tx.client.deleteMany({ where: { brandId: id } });
        await tx.location.deleteMany({ where: { brandId: id } });
        await tx.brand.delete({ where: { id } });
      },
      { timeout: 60_000 },
    );
  }

  it('two passes of one location at once queue one send per occasion and store one pass', async () => {
    const passes = h.get(MailingScenarioPassService);
    await Promise.all([passes.passBrand(brandId, NOW), passes.passBrand(brandId, NOW)]);
    const sends = await h.db.mailingSend.findMany({ where: { brandId, scenario: MailingScenarioType.REPEAT } });
    expect(sends).toHaveLength(CLIENTS);
    expect(new Set(sends.map((send) => send.clientId)).size).toBe(CLIENTS);
    expect(sends.every((send) => send.status === MailingSendStatus.QUEUED)).toBe(true);
    expect(await h.db.smsMessage.count({ where: { locationId } })).toBe(CLIENTS);
    expect(await h.db.mailingPass.count({ where: { locationId } })).toBe(1);
    expect(h.jobs).toHaveLength(CLIENTS);
  });

  it('two sends with one Idempotency-Key at once make one mailing and one message per client', async () => {
    // Three days later: the scenario messages above no longer stop these.
    vi.setSystemTime(new Date(NOW.getTime() + 3 * 86_400_000));
    const campaigns = h.get(MailingCampaignsService);
    const actor = { id: userId, name: 'Анна Владелец', role: AuditActorRole.OWNER };
    const dto = {
      filters: MAILING_NO_FILTERS,
      text: '{clientName}, {salon}: весной скидка 10%. Записаться: {link}',
      promotions: [],
      scheduledAt: null,
    };
    const results = await Promise.allSettled([
      campaigns.create(brandId, 'same-key', dto, actor, userId),
      campaigns.create(brandId, 'same-key', dto, actor, userId),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    const [first, second] = results.map((result) => (result as PromiseFulfilledResult<{ id: string }>).value);
    expect(first.id).toBe(second.id);
    const rows = await h.db.mailingCampaign.findMany({ where: { brandId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe(MailingCampaignStatus.SENT);
    const sends = await h.db.mailingSend.findMany({ where: { campaignId: first.id } });
    expect(sends).toHaveLength(CLIENTS);
    expect(sends.every((send) => send.status === MailingSendStatus.QUEUED)).toBe(true);

    // The cron and a stale-looking sender at once: nobody gets a second message.
    await h.db.mailingCampaign.update({
      where: { id: first.id },
      data: { status: MailingCampaignStatus.SENDING, updatedAt: new Date(Date.now() - 10 * 60_000) },
    });
    await Promise.all([campaigns.sendDue(new Date()), campaigns.sendDue(new Date())]);
    expect(await h.db.mailingSend.count({ where: { campaignId: first.id } })).toBe(CLIENTS);
    const done = await h.db.mailingCampaign.findUniqueOrThrow({ where: { id: first.id } });
    expect(done.status).toBe(MailingCampaignStatus.SENT);
    expect(done.queued).toBe(CLIENTS);
    // The first send and the one resume: the two runs of the cron published it once.
    expect(await h.db.domainEvent.count({ where: { type: 'mailing.campaign-sent', subjectId: first.id } })).toBe(2);
  });
});
