import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType } from '@prisma/client';
import { ReportBlock } from '../../../shared/export/interfaces/report-block.interface.js';
import { reportSheetFile } from '../../../shared/export/report-sheet.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { LoyaltyAnalyticsDto } from '../../dashboard/dto/loyalty-analytics.dto.js';
import { LoyaltyMovementDto } from '../../dashboard/dto/loyalty-movement.dto.js';
import { ResolvedRange } from '../../dashboard/interfaces/resolved-range.interface.js';
import {
  ANALYTICS_EXPORT_SHEET,
  analyticsExportFilename,
  kpiBlock,
  periodBlock,
  periodLabel,
} from '../../dashboard/rules/analytics-export.js';
import { ExpiringAccountRow } from '../interfaces/expiring-account-row.interface.js';

const MOVEMENT_COLUMNS: readonly (readonly [
  keyof LoyaltyMovementDto,
  string,
])[] = [
  ['opening', 'На начало'],
  ['sold', 'Продано'],
  ['redeemed', 'Использовано'],
  ['expired', 'Сгорело'],
  ['voided', 'Аннулировано'],
  ['refunded', 'Возвращено'],
  ['closing', 'На конец'],
];

const ACCOUNT_TYPE_LABELS: Record<LoyaltyAccountType, string> = {
  [LoyaltyAccountType.CERTIFICATE]: 'Сертификат',
  [LoyaltyAccountType.ABONEMENT]: 'Абонемент',
  [LoyaltyAccountType.BONUS]: 'Бонусы',
};

/** The «Сертификаты и абонементы» tab as xlsx, with the accounts that expire soon. */
@Injectable()
export class LoyaltyExportFactory {
  build(
    dto: LoyaltyAnalyticsDto,
    expiring: readonly ExpiringAccountRow[],
    expiringDays: number,
    range: ResolvedRange,
  ): XlsxFile {
    const { tiles, currency, certificates, abonements } = dto;
    const compare = range.compareWithPrevious;
    const movementRow = (label: string, row: LoyaltyMovementDto) => [
      label,
      ...MOVEMENT_COLUMNS.map(([key]) => Number(row[key])),
    ];
    const { certificate, abonement } = dto.redeemedHere;
    const blocks: ReportBlock[] = [
      periodBlock(dto.period, null, range),
      kpiBlock(
        'Показатели',
        [
          ['Продано', tiles.sold],
          ['Использовано', tiles.redeemed],
          ['Сгорело', tiles.expired],
          ['Остаток на конец', tiles.closing],
        ],
        range,
      ),
      {
        title: `Движение за период, ${currency}`,
        header: ['', ...MOVEMENT_COLUMNS.map(([, label]) => label)],
        rows: [
          movementRow('Сертификаты', dto.movement.certificates),
          movementRow('Абонементы', dto.movement.abonements),
          movementRow('Итого', dto.movement.total),
        ],
      },
      {
        title: 'Погашения здесь: оплачено тем, что продали раньше',
        header: ['Чем оплатили', `Сумма, ${currency}`, 'Оплат или визитов'],
        rows: [
          ['Сертификат', Number(certificate.amount), certificate.paymentsCount],
          ['Абонемент', Number(abonement.value), abonement.visits],
        ],
      },
      {
        title: `Продажи и использование по неделям, ${currency}`,
        header: [
          'Неделя',
          'Продано',
          'Использовано',
          ...(compare
            ? ['Продано в прошлом периоде', 'Использовано в прошлом периоде']
            : []),
        ],
        rows: dto.weekly.map((week) => [
          periodLabel(week, range.timezone),
          week.sold,
          week.redeemed,
          ...(compare ? [week.previousSold, week.previousRedeemed] : []),
        ]),
      },
      {
        title: 'Сертификаты',
        header: ['Показатель', 'Значение'],
        rows: [
          ['Продано', certificates.soldCount],
          [`Продано на сумму, ${currency}`, certificates.soldAmount],
          [`Использовано здесь, ${currency}`, certificates.redeemedHere],
          [`Средний номинал, ${currency}`, certificates.avgNominal],
          [
            `Чаще всего берут, ${currency}`,
            certificates.popularNominal?.amount ?? null,
          ],
        ],
      },
      {
        title: 'Абонементы',
        header: ['Показатель', 'Значение'],
        rows: [
          ['Продано', abonements.soldCount],
          [`Продано на сумму, ${currency}`, abonements.soldAmount],
          ['Визитов здесь', abonements.visitsHere],
          [`Визитов здесь на сумму, ${currency}`, abonements.visitsValue],
          ['Чаще всего берут', abonements.popularTemplate?.name ?? null],
          ['Остались визиты', abonements.visitsLeft],
          ['Клиентов с визитами', abonements.clientsWithVisitsLeft],
        ],
      },
      {
        title: `Сгорят в ближайшие ${expiringDays} дней`,
        header: [
          'Клиент',
          'Телефон',
          'Что',
          'Название',
          `Остаток, ${currency}`,
          'Остаток, визитов',
          'Действует до',
        ],
        rows: expiring.map((row) => [
          row.clientName ?? 'Без клиента',
          row.clientPhone,
          ACCOUNT_TYPE_LABELS[row.type],
          row.title,
          row.visitsLeft === null ? row.balance.toNumber() : null,
          row.visitsLeft,
          row.validUntil,
        ]),
      },
    ];
    return reportSheetFile(
      analyticsExportFilename(
        'analitika-sertifikaty-i-abonementy',
        dto.period,
        range.timezone,
      ),
      ANALYTICS_EXPORT_SHEET,
      blocks,
    );
  }
}
