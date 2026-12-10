import { LoyaltyAccountType, Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../shared/export/testing/read-export-table.js';
import { LoyaltyAnalyticsDto } from '../../dashboard/dto/loyalty-analytics.dto.js';
import { MetricUnit } from '../../dashboard/enums/metric-unit.enum.js';
import {
  EXPORT_PERIOD,
  exportKpi,
  exportRange,
} from '../../dashboard/testing/analytics-export.fixtures.js';
import { LoyaltyExportFactory } from './loyalty-export.factory.js';

const movement = {
  opening: '100.00',
  sold: '50.00',
  redeemed: '30.00',
  expired: '0.00',
  voided: '0.00',
  closing: '120.00',
};

function report(): LoyaltyAnalyticsDto {
  return {
    period: EXPORT_PERIOD,
    currency: 'BYN',
    movement: { certificates: movement, abonements: movement, total: movement },
    redeemedHere: {
      certificate: { amount: '30.00', paymentsCount: 2 },
      abonement: { value: '45.50', visits: 3 },
    },
    money: { cash: '0.00', card: '0.00', total: '0.00' },
    tiles: {
      sold: exportKpi(100, MetricUnit.CURRENCY, 80, 25),
      soldCount: { certificates: 1, abonements: 1 },
      redeemed: exportKpi(75.5, MetricUnit.CURRENCY, 60, 25.8),
      redeemedCounts: { payments: 2, visits: 3 },
      expired: exportKpi(0, MetricUnit.CURRENCY, 0, null),
      closing: exportKpi(240, MetricUnit.CURRENCY, 200, 20),
    },
    weekly: [
      {
        from: '2026-11-01T21:00:00.000Z',
        to: '2026-11-08T21:00:00.000Z',
        sold: 50,
        redeemed: 30,
        previousSold: 40,
        previousRedeemed: null,
      },
    ],
    certificates: {
      soldCount: 1,
      soldAmount: 50,
      redeemedHere: 30,
      avgNominal: 50,
      popularNominal: { amount: 50, count: 1, of: 1 },
    },
    abonements: {
      soldCount: 1,
      soldAmount: 50,
      visitsHere: 3,
      visitsValue: 45.5,
      popularTemplate: null,
      visitsLeft: 7,
      clientsWithVisitsLeft: 2,
    },
  };
}

const lines = (rows: string[][]) =>
  rows.map((row) => row.join('|').replace(/\|+$/, ''));

describe('LoyaltyExportFactory', () => {
  it('writes the loyalty tab with the accounts that expire soon', async () => {
    const file = new LoyaltyExportFactory().build(
      report(),
      [
        {
          accountId: 'a1',
          type: LoyaltyAccountType.CERTIFICATE,
          clientId: null,
          clientName: null,
          clientPhone: null,
          title: 'AB12-CD34',
          visitsLeft: null,
          balance: new Prisma.Decimal('25.5'),
          validUntil: '2026-12-20',
          remindedAt: null,
          hasPhone: false,
        },
        {
          accountId: 'a2',
          type: LoyaltyAccountType.ABONEMENT,
          clientId: 'c1',
          clientName: 'Анна',
          clientPhone: '+375291112233',
          title: '10 стрижек',
          visitsLeft: 4,
          balance: new Prisma.Decimal(4),
          validUntil: '2026-12-25',
          remindedAt: null,
          hasPhone: true,
        },
      ],
      30,
      exportRange(),
    );
    expect(file.filename).toBe(
      'analitika-sertifikaty-i-abonementy-2026-11-01-2026-11-30.xlsx',
    );
    const text = lines(await readExportTable(file));
    expect(text).not.toContain('Сравнение с');
    expect(text).toContain('Использовано, BYN|75.5|60|25.8');
    expect(text).toContain('Сертификаты|100|50|30|0|0|120');
    expect(text).toContain('Абонемент|45.5|3');
    expect(text).toContain('2026-11-02 - 2026-11-08|50|30|40');
    expect(text).toContain('Чаще всего берут, BYN|50');
    expect(text).toContain('Остались визиты|7');
    expect(text).toContain('Сгорят в ближайшие 30 дней');
    expect(text).toContain('Без клиента||Сертификат|AB12-CD34|25.5||2026-12-20');
    expect(text).toContain('Анна|+375291112233|Абонемент|10 стрижек||4|2026-12-25');
  });
});
