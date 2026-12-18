import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../shared/export/testing/read-export-table.js';
import { EXPORT_PERIOD } from '../../dashboard/testing/analytics-export.fixtures.js';
import { ResourceExportFactory } from './resource-export.factory.js';

const lines = (rows: string[][]) =>
  rows.map((row) => row.join('|').replace(/\|+$/, ''));

describe('ResourceExportFactory', () => {
  it('writes the period and the resources of the screen', async () => {
    const file = new ResourceExportFactory().build({
      period: EXPORT_PERIOD,
      timezone: 'Europe/Minsk',
      currency: 'BYN',
      items: [
        {
          staffId: 'r1',
          name: 'Сауна 1',
          bookedMinutes: 250,
          openMinutes: 600,
          load: 42,
          revenue: new Prisma.Decimal('120.5'),
          visits: 4,
        },
        {
          staffId: 'r2',
          name: 'Пул 3',
          bookedMinutes: 0,
          openMinutes: 600,
          load: 0,
          revenue: new Prisma.Decimal(0),
          visits: 0,
        },
      ],
    });
    expect(file.filename).toBe('analitika-resursov-2026-11-01-2026-11-30.xlsx');
    expect(lines(await readExportTable(file))).toEqual([
      'Отчёт за период',
      'Период|2026-11-01 - 2026-11-30',
      '',
      'Ресурсы',
      'Ресурс|Загрузка, %|Занято, мин|Открыто, мин|Выручка, BYN|Визиты',
      'Сауна 1|42|250|600|120.5|4',
      'Пул 3|0|0|600|0|0',
    ]);
  });

  it('a period without resources has the empty row', async () => {
    const file = new ResourceExportFactory().build({
      period: EXPORT_PERIOD,
      timezone: 'Europe/Minsk',
      currency: 'BYN',
      items: [],
    });
    expect(lines(await readExportTable(file))).toContain('Нет данных');
  });
});
