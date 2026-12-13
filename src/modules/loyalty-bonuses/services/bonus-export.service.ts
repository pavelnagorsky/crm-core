import { Injectable } from '@nestjs/common';
import { ExportService } from '../../../shared/export/export.service.js';
import { DEFAULT_LANG, LocaleService } from '../../../shared/i18n/locale.service.js';
import { XlsxColumn } from '../../../shared/xlsx/interfaces/xlsx-column.interface.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { certificateDayLabel } from '../../loyalty-certificates/rules/certificate-notice.rules.js';
import { BonusAccountFilter } from '../interfaces/bonus-account-filter.interface.js';
import { BonusAccountView } from '../interfaces/bonus-account-view.interface.js';
import { BonusReadService } from './bonus-read.service.js';

type BonusAccountExportRow = {
  clientName: string;
  clientPhone: string;
  level: string;
  levelReviewOn: string;
  balance: number;
  burnOn: string;
  spend12m: number;
  nextLevel: string;
  nextLevelRemaining: number | string;
  lastVisitDay: string;
  lastVisitLocation: string;
};

/** The bonus accounts list as a spreadsheet: the same columns, search, filters and sort. */
@Injectable()
export class BonusExportService {
  constructor(
    private readonly reads: BonusReadService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
  ) {}

  file(brandId: string, filter: BonusAccountFilter, lang = DEFAULT_LANG): Promise<XlsxFile> {
    const text = this.locale.get(lang).documents.bonusAccounts;
    const now = new Date();
    const columns: XlsxColumn<BonusAccountExportRow>[] = [
      { header: text.clientName, key: 'clientName', width: 28 },
      { header: text.clientPhone, key: 'clientPhone', width: 18 },
      { header: text.level, key: 'level', width: 16 },
      { header: text.levelReviewOn, key: 'levelReviewOn', width: 14 },
      { header: text.balance, key: 'balance', width: 10 },
      { header: text.burnOn, key: 'burnOn', width: 14 },
      { header: text.spend12m, key: 'spend12m', width: 14 },
      { header: text.nextLevel, key: 'nextLevel', width: 16 },
      { header: text.nextLevelRemaining, key: 'nextLevelRemaining', width: 14 },
      { header: text.lastVisitDay, key: 'lastVisitDay', width: 14 },
      { header: text.lastVisitLocation, key: 'lastVisitLocation', width: 24 },
    ];
    // The burn day and the sum of 12 months are computed: the export reads the list by offset.
    let read = 0;
    return this.exports.table<BonusAccountView, BonusAccountExportRow>({
      basename: 'bonus-accounts',
      sheet: text.sheet,
      columns,
      page: async (_after, take) => {
        const { items } = await this.reads.list(brandId, filter, { skip: read, take }, now);
        read += items.length;
        return items;
      },
      mapRows: (items) => items.map(toRow),
    });
  }
}

function toRow({ row, level, spend12m, nextLevel }: BonusAccountView): BonusAccountExportRow {
  return {
    clientName: `${row.firstName} ${row.lastName}`.trim(),
    clientPhone: row.phone,
    level: level?.name ?? '',
    levelReviewOn: row.levelReviewOn ? certificateDayLabel(row.levelReviewOn) : '',
    balance: row.balance,
    burnOn: row.burnOn ? certificateDayLabel(row.burnOn) : '',
    spend12m: Number(spend12m),
    nextLevel: nextLevel?.name ?? '',
    nextLevelRemaining: nextLevel ? Number(nextLevel.remaining) : '',
    lastVisitDay: row.lastVisitDay ? certificateDayLabel(row.lastVisitDay) : '',
    lastVisitLocation: row.lastVisitLocationName ?? '',
  };
}
