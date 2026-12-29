import {
  AiAddonPaymentKind,
  BillingPeriod,
  Prisma,
  SubscriptionPaymentMethod,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  fixturePages,
  readExportTable,
} from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { minsk, payment } from '../../testing/subscription.fixtures.js';
import { PaymentsExportService } from './payments-export.service.js';

describe('PaymentsExportService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T22:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes every payment of the list, page by page, with the days of Minsk', async () => {
    const pages = fixturePages([
      payment({
        method: SubscriptionPaymentMethod.ERIP,
        amount: new Prisma.Decimal('29.5'),
        paidAt: new Date('2026-11-30T21:30:00Z'),
        periodStart: minsk('2026-12-01'),
        periodEnd: minsk('2027-01-01'),
        detailsSentAt: minsk('2026-11-29'),
        reference: '123',
        adminNote: 'счёт 5',
      }),
      payment({
        id: 'pay-2',
        number: 13,
        purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
        addonKind: AiAddonPaymentKind.PERIOD,
        addonDialogs: 150,
        billingPeriod: BillingPeriod.YEAR,
        status: SubscriptionPaymentStatus.EXPIRED,
      }),
      payment({
        id: 'pay-3',
        number: 14,
        brandId: 'gone',
        purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
        addonKind: AiAddonPaymentKind.UPGRADE,
        addonDialogs: 500,
        billingPeriod: null,
        status: SubscriptionPaymentStatus.PENDING,
      }),
    ]);
    const exportPage = vi.fn<SubscriptionPaymentService['exportPage']>(
      async (_, __, after, take) =>
        (await pages(after, take)).map((row) => ({
          ...row,
          refunds: [],
          transactions: [],
          periods: [],
          addonPeriods: [],
          documents: [],
        })),
    );
    const findMany = vi.fn(async (_ids: string[]) => [
      { id: 'brand-1', name: 'Локон', legalName: 'ООО «Локон»', taxId: '191' },
    ]);
    const locale = new LocaleService();
    locale.onModuleInit();
    const exports = new ExportService();
    exports.pageSize = 2;
    const service = new PaymentsExportService(
      { exportPage } as never,
      { findMany } as never,
      locale,
      exports,
    );
    const filter = { brandId: 'brand-1' };

    const file = await service.file(filter, {});

    expect(file.filename).toBe('payments-2026-12-27.xlsx');
    const [header, ...rows] = await readExportTable(file);
    expect(header).toHaveLength(18);
    expect(header.slice(0, 8)).toEqual([
      'Номер',
      'Создан',
      'Бизнес',
      'Юридическое название',
      'УНП',
      'За что',
      'Период',
      'Сумма',
    ]);
    expect(rows[0]).toEqual([
      'KL-000012',
      '20.11.2026',
      'Локон',
      'ООО «Локон»',
      '191',
      'Тариф «START»',
      'Месяц',
      '29.5',
      '0',
      'BYN',
      'Оплачен',
      'ЕРИП',
      '01.12.2026',
      '01.12.2026',
      '31.12.2026',
      '29.11.2026',
      '123',
      'счёт 5',
    ]);
    expect(rows.slice(1).map((row) => row[5])).toEqual([
      'ИИ, 150 диалогов в месяц',
      'ИИ, доплата за 500 диалогов в месяц',
    ]);
    expect(exportPage).toHaveBeenCalledWith(filter, {}, null, 2);
    // One query of the businesses for a page.
    expect(findMany).toHaveBeenCalledTimes(2);
  });
});
