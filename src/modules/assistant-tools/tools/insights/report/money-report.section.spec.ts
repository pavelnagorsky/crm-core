import { PaymentTrackingMode, Prisma } from '@prisma/client';
import {
  LOC_1,
  novemberRequest,
  plain,
  testLinks,
} from '../testing/insights-context.js';
import { MoneyReportSection } from './money-report.section.js';

const d = (value: number) => new Prisma.Decimal(value);

function setup(mode: PaymentTrackingMode, since: string) {
  const locations = {
    getPaymentTracking: vi.fn(async () => ({ mode, since: new Date(since) })),
  };
  const revenue = {
    // The whole November, or from 10 November when tracking started then.
    forRange: vi.fn(async ({ from }: { from: Date }) => ({
      total:
        from.toISOString() === '2026-10-31T21:00:00.000Z' ? d(18420) : d(12000),
    })),
  };
  const finance = {
    summary: vi.fn(async () => ({
      money: {
        cash: d(6000),
        card: d(9000),
        total: d(15000),
        refundCash: d(0),
        refundCard: d(120),
      },
      notSpecified: { items: [], count: 14, amount: d(3420) },
    })),
  };
  const section = new MoneyReportSection(
    locations as never,
    revenue as never,
    finance as never,
    testLinks(),
  );
  return { section, finance, revenue };
}

const CHECK = `Проверить: https://klendo.by/app/locations/${LOC_1}/calendar`;

describe('MoneyReportSection', () => {
  it('with tracking on: methods, refunds and «Способ не указан» = revenue minus marked', async () => {
    const { section, finance } = setup(
      PaymentTrackingMode.MANUAL,
      '2026-01-01T00:00:00Z',
    );
    const lines = (await section.read(novemberRequest())).map(plain);
    expect(lines).toEqual([
      'Локон, 1-30 ноября.',
      'Выручка: 18 420,00 BYN. Услуги, товары, сертификаты и абонементы.',
      'Наличные: 6 000,00 BYN.',
      'Карта: 9 000,00 BYN.',
      'Наличные и карта - поступления по дню оплаты.',
      'Возвраты уже вычтены: картой 120,00 BYN.',
      'Способ не указан: 3 420,00 BYN. Выручка минус отмеченные оплаты: отмечать способ необязательно.',
      'Оплата не отмечена у 14 визитов или продаж на 3 420,00 BYN.',
      CHECK,
    ]);
    expect(finance.summary).toHaveBeenCalledWith(
      LOC_1,
      expect.objectContaining({ from: '2026-11-01', to: '2026-11-30' }),
    );
  });

  it('with tracking off: only the revenue', async () => {
    const { section, finance } = setup(
      PaymentTrackingMode.DISABLED,
      '2026-01-01T00:00:00Z',
    );
    const lines = (await section.read(novemberRequest())).map(plain);
    expect(lines).toEqual([
      'Локон, 1-30 ноября.',
      'Выручка: 18 420,00 BYN. Услуги, товары, сертификаты и абонементы.',
      'Оплата по способам не отмечается: отметки оплаты выключены в настройках филиала.',
      CHECK,
    ]);
    expect(finance.summary).not.toHaveBeenCalled();
  });

  it('with tracking turned on inside the period: methods from that day, named', async () => {
    const { section, finance } = setup(
      PaymentTrackingMode.MANUAL,
      '2026-11-10T08:00:00Z',
    );
    const lines = (await section.read(novemberRequest())).map(plain);
    expect(lines).toContain(
      'Отметки оплаты ведутся с 10 ноября: способы считаем с этого дня. Выручка с 10 ноября - 12 000,00 BYN.',
    );
    expect(lines).toContain('Способ не указан: нет, вся выручка отмечена.');
    expect(lines).toContain(
      'Выручка: 18 420,00 BYN. Услуги, товары, сертификаты и абонементы.',
    );
    expect(finance.summary).toHaveBeenCalledWith(
      LOC_1,
      expect.objectContaining({ from: '2026-11-10', to: '2026-11-30' }),
    );
  });

  it('with tracking turned on after the period: no methods yet', async () => {
    const { section } = setup(
      PaymentTrackingMode.MANUAL,
      '2026-12-05T08:00:00Z',
    );
    const lines = (await section.read(novemberRequest())).map(plain);
    expect(lines).toContain(
      'Отметки оплаты ведутся с 5 декабря: в этом периоде их ещё не было.',
    );
  });
});
